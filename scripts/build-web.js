import { listedShellWorkerSource } from "@karatala/karatala-ts/offline-shell";
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile, copyFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { compile, compileModule } from "svelte/compiler";
import { startupMarkup } from "@karatala/ui-bootstrap";
import { startupBrand, startupMessages } from "../src/startup-config.ts";
import { webUpdateMetadata } from "./web-update-metadata.ts";

export async function buildWeb(development = false, directory = development ? "tmp/web" : "dist") {
  const outputDirectory = resolve(directory);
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
  const version = process.env.SHRAVANAM_RELEASE_TAG || (process.env.GITHUB_REF_TYPE === "tag" ? process.env.GITHUB_REF_NAME : null) || JSON.parse(await readFile("package.json", "utf8")).version;
  const build = webUpdateMetadata(version);
  await writeFile(resolve(outputDirectory, "app-build.json"), JSON.stringify(development ? { ...build, revision: "", sequence: 0 } : build));
  files.push("app-build.json");
  if (!development) {
    const template = listedShellWorkerSource({ namespace: "shravanam-shell", revision: "__REVISION__", files: [] });
    const revision = createHash("sha256").update(template);
    for (const filename of files.sort()) revision.update(filename).update("\0").update(await readFile(resolve(outputDirectory, filename)));
    await writeFile(resolve(outputDirectory, "service-worker.js"), listedShellWorkerSource({ namespace: "shravanam-shell", revision: revision.digest("hex"), files }));
  }
  // Only the current output belongs to a native bundle, even when old hashed files remain on disk.
  await writeFile(resolve(outputDirectory, "asset-list.json"), JSON.stringify(files));
  return outputDirectory;
}

if (import.meta.main) await buildWeb();
