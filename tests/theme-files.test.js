import { expect, test } from "bun:test";
import { mkdir, mkdtemp, readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { createThemeFiles } from "../desktop/theme-files.js";

test("each own theme is one ini file in the profile", async () => {
  await mkdir(resolve("tmp"), { recursive: true });
  const profile = await mkdtemp(join(resolve("tmp"), "theme-files-"));
  const request = createThemeFiles(profile);
  const text = "[Theme]\nBase=shravanam\n\n[Colors]\naccent=#112233\n";
  expect(await request({ type: "list" })).toEqual([]);
  expect(await request({ type: "write", name: "Моя тема", text })).toEqual([{ name: "Моя тема", text }]);
  expect(await readFile(join(profile, "themes", "Моя тема.ini"), "utf8")).toBe(text);
  await expect(request({ type: "write", name: "../outside", text })).rejects.toThrow();
  await expect(request({ type: "write", name: 5, text })).rejects.toThrow("Reload the page");
  expect(await request({ type: "remove", name: "Моя тема" })).toEqual([]);
});
