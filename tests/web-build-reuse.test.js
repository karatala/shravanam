import { expect, test } from "bun:test";
import { copyFile, mkdir, mkdtemp, readdir, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";

// A small application in its own repository. The packages come from node_modules of the project, because the fixture is inside it.
async function fixture() {
  await mkdir("tmp", { recursive: true });
  const directory = await mkdtemp(join(resolve("tmp"), "web-build-"));
  await Promise.all(["scripts", "src", "public", "vendor/shared/tools/android"].map(name => mkdir(join(directory, name), { recursive: true })));
  for (const filename of ["scripts/build-web.js", "scripts/installed-packages.js", "src/startup-config.ts", "vendor/shared/tools/android/source-fingerprint.ts"]) await copyFile(filename, join(directory, filename));
  await writeFile(join(directory, "src/main.ts"), 'console.log("first");');
  await writeFile(join(directory, "src/editor-worker.ts"), "self.onmessage = null;");
  await writeFile(join(directory, "src/startup.ts"), "export {};");
  await writeFile(join(directory, "public/manifest.webmanifest"), "{}");
  await writeFile(join(directory, "index.html"), '<script type="module" src="__APP_ENTRY__"></script>');
  await writeFile(join(directory, ".gitignore"), "dist/\ntmp/\nnode_modules/\n");
  for (const command of [["init", "--quiet"], ["add", "."], ["-c", "user.name=test", "-c", "user.email=test@example.com", "commit", "--quiet", "-m", "fixture"]]) if (Bun.spawnSync(["git", ...command], { cwd: directory }).exitCode !== 0) throw new Error("Cannot prepare the fixture repository");
  return directory;
}

async function build(directory, ...options) {
  const child = Bun.spawn([process.execPath, "scripts/build-web.js", ...options], { cwd: directory, stdout: "pipe", stderr: "pipe" });
  const [code, stdout, stderr] = await Promise.all([child.exited, new Response(child.stdout).text(), new Response(child.stderr).text()]);
  return { code, stderr, reused: stdout.includes("The last web build in dist is used again") };
}

test("the web files are built again only after a change or with --rebuild", async () => {
  const directory = await fixture();
  expect(await build(directory)).toEqual({ code: 0, stderr: "", reused: false });
  expect((await build(directory)).reused).toBe(true);
  expect((await build(directory, "--rebuild")).reused).toBe(false);
  const changes = [
    () => writeFile(join(directory, "src/main.ts"), 'console.log("second");'),
    () => writeFile(join(directory, "public/new.txt"), "new"),
    () => writeFile(join(directory, "dist/index.html"), "another output"),
    async () => { await mkdir(join(directory, "node_modules/sample"), { recursive: true }); await writeFile(join(directory, "node_modules/sample/package.json"), "{}"); },
  ];
  for (const change of changes) {
    await change();
    expect(await build(directory)).toEqual({ code: 0, stderr: "", reused: false });
    expect((await build(directory)).reused).toBe(true);
  }
}, 60000);

test("a build removes only the files of older builds, and a failed build removes nothing", async () => {
  const directory = await fixture();
  const dist = join(directory, "dist");
  const listed = () => Bun.file(join(dist, "asset-list.json")).json();
  const change = text => writeFile(join(directory, "src/main.ts"), `console.log("${text}");`);
  await build(directory);
  const first = await listed();
  const foreign = ["notes.txt", "my-document.js", "chunk-0123abcd.json"];
  for (const filename of [...foreign, "chunk-0123abcd.js", "main-0123abcd.css"]) await writeFile(join(dist, filename), "file");
  await writeFile(join(dist, "icons-0123abcd.js"), "file");

  await writeFile(join(directory, "src/main.ts"), "const = broken;");
  const before = await readdir(dist);
  expect((await build(directory)).code).not.toBe(0);
  expect(await readdir(dist)).toEqual(expect.arrayContaining(before));
  expect(await listed()).toEqual(first);

  await change("second");
  expect((await build(directory)).code).toBe(0);
  const second = await listed();
  // The previous build stays for pages that are open.
  expect((await readdir(dist)).sort()).toEqual([...new Set([...first, ...second].map(filename => filename.split("/")[0])), "asset-list.json", "service-worker.js", ...foreign].sort());

  await change("third");
  expect((await build(directory)).code).toBe(0);
  const third = await listed(), present = await readdir(dist), firstEntry = first.find(filename => /^main-.*\.js$/.test(filename));
  expect(present).not.toContain(firstEntry);
  expect(present).toEqual(expect.arrayContaining([...second.concat(third).filter(filename => !filename.includes("/")), ...foreign]));
  expect((await build(directory)).reused).toBe(true);
}, 60000);

test("an unknown option names the accepted form", async () => {
  const result = await build(await fixture(), "--fast");
  expect(result.code).not.toBe(0);
  expect(result.stderr).toContain("Cannot use web build options '--fast'");
});
