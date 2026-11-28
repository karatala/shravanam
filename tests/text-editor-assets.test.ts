import { expect, test } from "bun:test";
import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { resolve, join } from "node:path";
import { buildWeb } from "../scripts/build-web.js";

test("the current interface includes its local editor worker, styles, font and notices", async () => {
  await mkdir("tmp", { recursive: true });
  const directory = await mkdtemp(join(resolve("tmp"), "editor-assets-"));
  await writeFile(join(directory, "old-editor.js"), "stale output");
  await buildWeb(true, directory);
  const files: string[] = JSON.parse(await readFile(join(directory, "asset-list.json"), "utf8"));
  expect(files).toContain("editor-worker.js");
  expect(files).toContain("licenses/monaco-editor-LICENSE.txt");
  expect(files).toContain("licenses/monaco-editor-ThirdPartyNotices.txt");
  expect(files).not.toContain("old-editor.js");
  for (const filename of files) expect(await Bun.file(join(directory, filename)).exists()).toBe(true);
  const styles = (await Promise.all(files.filter(filename => filename.endsWith(".css")).map(filename => readFile(join(directory, filename), "utf8")))).join("\n");
  expect(styles).toContain(".monaco-editor");
  const fonts = [...styles.matchAll(/url\(["']?(\.\/[^)"']+\.ttf)["']?\)/g)].map(match => match[1].slice(2));
  expect(fonts.length).toBeGreaterThan(0);
  for (const font of fonts) expect(files).toContain(font);
  expect((await readFile(join(directory, "editor-worker.js"), "utf8")).length).toBeGreaterThan(1000);
}, 30000);
