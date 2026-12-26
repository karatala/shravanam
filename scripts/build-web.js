import { listedShellWorkerSource } from "@karatala/karatala-ts/offline-shell";
import { createHash } from "node:crypto";
import { mkdir, readdir, readFile, unlink, writeFile, copyFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { compile, compileModule } from "svelte/compiler";
import { startupMarkup } from "@karatala/ui-bootstrap";
import { startupBrand, startupMessages } from "../src/startup-config.ts";
import { sourceFingerprint } from "../vendor/shared/tools/android/source-fingerprint.ts";
import { installedPackages } from "./installed-packages.js";

export async function buildWeb(development = false, directory = development ? "tmp/web" : "dist") {
  const outputDirectory = resolve(directory);
  const previousFiles = await Bun.file(resolve(outputDirectory, "asset-list.json")).json().catch(() => []);
  const worker = await Bun.build({ entrypoints: ["src/editor-worker.ts"], outdir: outputDirectory, target: "browser", format: "esm", minify: !development, naming: "editor-worker.js" });
  if (!worker.success) throw new AggregateError(worker.logs, "Cannot prepare the text editor worker. Fix the source errors above and retry.");
  const result = await Bun.build({
    entrypoints: ["src/main.ts"],
    outdir: outputDirectory,
    target: "browser",
    conditions: ["browser"],
    format: "esm",
    splitting: true,
    minify: !development,
    sourcemap: development ? "linked" : "none",
    naming: "[name]-[hash].[ext]",
    define: { "process.env.NODE_ENV": JSON.stringify(development ? "development" : "production") },
    plugins: [{ name: "svelte", setup(builder) {
      builder.onLoad({ filter: /\.svelte$/ }, async ({ path }) => {
        const source = await readFile(path, "utf8");
        const compiled = compile(source, { filename: path, generate: "client", css: "injected", dev: development });
        for (const warning of compiled.warnings) console.warn(`${path}: ${warning.message}`);
        const sourceMap = development ? `\n//# sourceMappingURL=data:application/json;base64,${Buffer.from(compiled.js.map.toString()).toString("base64")}` : "";
        return { contents: compiled.js.code + sourceMap, loader: "js" };
      });
      // Rune modules (.svelte.ts) from the shared UI package, for example the notification stack that the shared tooltip uses.
      builder.onLoad({ filter: /\.svelte\.ts$/ }, async ({ path }) => {
        const source = new Bun.Transpiler({ loader: "ts" }).transformSync(await readFile(path, "utf8"));
        return { contents: compileModule(source, { filename: path, generate: "client", dev: development }).js.code, loader: "js" };
      });
    } }],
  });
  if (!result.success) throw new AggregateError(result.logs, "Cannot build Shravanam. Fix the source errors above and run the command again.");
  const files = [...result.outputs, ...worker.outputs].filter(output => development || !output.path.endsWith(".map")).map(output => output.path.slice(outputDirectory.length + 1).replaceAll("\\", "/"));
  await mkdir(resolve(outputDirectory, "licenses"), { recursive: true });
  for (const name of ["LICENSE", "ThirdPartyNotices.txt"]) {
    const filename = `licenses/monaco-editor-${name === "LICENSE" ? "LICENSE.txt" : name}`;
    await writeFile(resolve(outputDirectory, filename), await readFile(new URL(`../../${name}`, import.meta.resolve("monaco-editor"))));
    files.push(filename);
  }
  const sanitizeLicense = "licenses/dompurify-LICENSE.txt";
  await writeFile(resolve(outputDirectory, sanitizeLicense), await readFile(new URL("../LICENSE", import.meta.resolve("dompurify"))));
  files.push(sanitizeLicense);
  const databaseNotice = "licenses/sqlite-wasm-NOTICE.txt";
  await writeFile(resolve(outputDirectory, databaseNotice), "@sqlite.org/sqlite-wasm\n\nSQLite is in the public domain: https://www.sqlite.org/copyright.html\nThe JavaScript wrapper has the Apache License 2.0. Its text is in dompurify-LICENSE.txt.\n");
  files.push(databaseNotice);
  for await (const filename of new Bun.Glob("**/*").scan({ cwd: "public", onlyFiles: true })) {
    if (filename === "AGENTS.md") continue;
    const destination = resolve(outputDirectory, filename);
    await mkdir(dirname(destination), { recursive: true });
    await copyFile(resolve("public", filename), destination);
    files.push(filename.replaceAll("\\", "/"));
  }
  const entry = result.outputs.find(output => output.kind === "entry-point");
  if (!entry) throw new Error("Cannot find the application entry. Check src/main.ts and run the command again.");
  const styles = result.outputs.filter(output => output.path.endsWith(".css")).map(output => `<link rel="stylesheet" href="./${output.path.slice(outputDirectory.length + 1).replaceAll("\\", "/")}">`).join("");
  const startupResult = await Bun.build({ entrypoints: ["src/startup.ts"], target: "browser", conditions: ["browser"], format: "iife", minify: true });
  if (!startupResult.success) throw new AggregateError(startupResult.logs, "Cannot prepare the startup screen. Fix the source errors above and run the command again.");
  const startupScript = (await startupResult.outputs[0].text()).replaceAll("</script", "<\\/script");
  const startupStyles = await readFile(new URL(import.meta.resolve("@karatala/ui-bootstrap/styles.css")), "utf8");
  const startupHtml = startupMarkup({ ...startupBrand, labels: startupMessages.en.labels });
  const html = (await readFile("index.html", "utf8")).replace("<!-- APP_STYLES -->", () => styles).replace("<!-- STARTUP_STYLES -->", () => `<style>${startupStyles}</style>`).replace("<!-- STARTUP_UI -->", () => startupHtml).replace("/* STARTUP_SCRIPT */", () => startupScript).replace("__APP_ENTRY__", `./${entry.path.slice(outputDirectory.length + 1).replaceAll("\\", "/")}`).replace("__OFFLINE_ENABLED__", JSON.stringify(!development));
  await writeFile(resolve(outputDirectory, "index.html"), html);
  files.push("index.html");
  if (!development) {
    const template = listedShellWorkerSource({ namespace: "shravanam-shell", revision: "__REVISION__", files: [] });
    const revision = createHash("sha256").update(template);
    for (const filename of files.sort()) revision.update(filename).update("\0").update(await readFile(resolve(outputDirectory, filename)));
    await writeFile(resolve(outputDirectory, "service-worker.js"), listedShellWorkerSource({ namespace: "shravanam-shell", revision: revision.digest("hex"), files }));
  }
  // Only the current output belongs to a native bundle, even when old hashed files remain on disk.
  await writeFile(resolve(outputDirectory, "asset-list.json"), JSON.stringify(files));
  if (!development) await removeOldFiles(outputDirectory, new Set([...files, ...previousFiles]));
  return outputDirectory;
}

/** Removes files of older builds, because Capacitor copies the complete folder into the application. An open page can still load the files of the previous build. Only names with a hash from Bun are removed, so other files stay. */
async function removeOldFiles(directory, kept) {
  for (const filename of await readdir(directory)) {
    if (kept.has(filename) || !/^.+-[0-9a-hjkmnp-tv-z]{8}\.(?:js|css|ttf|wasm)$/.test(filename)) continue;
    // A file that another program uses goes away with a later build.
    await unlink(resolve(directory, filename)).catch(error => console.warn(`Cannot remove the old file ${filename} (${error.code}). The next build tries again.`));
  }
}

// Another command or a person can change dist/. The hash of the current output finds this. Old files that are not in the asset list do not count.
async function outputHash() {
  const hash = createHash("sha256");
  try {
    const assetList = await readFile("dist/asset-list.json", "utf8");
    hash.update(assetList);
    for (const filename of [...JSON.parse(assetList), "service-worker.js"]) hash.update(`\0${filename}\0`).update(await readFile(resolve("dist", filename)));
  } catch { return null; }
  return hash.digest("hex");
}

/** Desktop, Android and iOS contain the same web files. Builds them once in dist/ and uses them again while the sources and the installed packages stay the same. */
async function buildWebOnce(rebuild) {
  const recordPath = resolve("tmp/web-build.json");
  const inputs = async () => ({ sources: sourceFingerprint(process.cwd()), packages: await installedPackages(process.cwd()) });
  const current = await inputs();
  const saved = await Bun.file(recordPath).json().catch(() => null);
  if (!rebuild && current.sources && saved?.output && saved.sources === current.sources && saved.packages === current.packages && saved.output === await outputHash()) {
    console.log("The sources did not change. The last web build in dist is used again. Use --rebuild to build it again.");
    return;
  }
  await buildWeb();
  // Sources that changed during the build can be missing from dist/, so do not record it.
  if (current.sources && Bun.deepEquals(await inputs(), current)) await Bun.write(recordPath, JSON.stringify({ ...current, output: await outputHash() }));
}

if (import.meta.main) {
  const options = Bun.argv.slice(2);
  if (options.some(option => option !== "--rebuild")) throw new Error(`Cannot use web build options '${options.join(" ")}'. Use bun run build, or bun run build --rebuild to build again when the sources did not change.`);
  await buildWebOnce(options.includes("--rebuild"));
}
