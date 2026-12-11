import { expect, test } from "bun:test";
import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { siteSessionStore } from "../desktop/site-sessions.js";
import { siteConfigStore } from "../desktop/site-configs.js";

test("site sign-in is copied only for site-session hosts and sent only to them", async () => {
  const profile = await mkdtemp(join(tmpdir(), "shravanam-sessions-"));
  const sessions = await siteSessionStore(profile);
  const asked = [];
  const page = { getCookies: url => { asked.push(url); return [{ name: "_session", value: "abc", domain: ".audioveda.ru", path: "/" }, { name: "bad;name", value: "x" }]; } };
  sessions.capture(page, true);
  await sessions.flush();
  expect(asked.every(url => /audioveda\.(ru|com)/.test(url))).toBe(true);
  expect(sessions.header("https://audioveda.ru/audios/1762")).toBe("_session=abc");
  expect(sessions.header("https://example.org/feed.xml")).toBeNull();
  expect(sessions.header("https://www.youtube.com/watch?v=dQw4w9WgXcQ")).toBeNull();
  expect(JSON.parse(await readFile(join(profile, "site-sessions.json"), "utf8"))["audioveda.ru"][0].name).toBe("_session");
});

test("site configs are checked, replace by id and can be removed", async () => {
  const profile = await mkdtemp(join(tmpdir(), "shravanam-configs-"));
  const store = await siteConfigStore(profile);
  const config = { format: 1, id: "example", name: "Example", hosts: ["example.org"], auth: "none", item: { path: "^/audio/(\\d+)$", title: "jsonld:name" } };
  await store.import(JSON.stringify(config));
  await store.import(JSON.stringify({ ...config, name: "Example 2" }));
  expect(store.snapshot().map(entry => entry.name)).toEqual(["Example 2"]);
  await expect(store.import(JSON.stringify({ ...config, id: "youtube" }))).rejects.toThrow(" / ");
  await store.remove("example");
  expect(store.snapshot()).toEqual([]);
});
