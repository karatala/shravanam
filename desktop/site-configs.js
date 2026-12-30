import { copyFile, mkdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { writeFileAtomic } from "@karatala/karatala-ts/atomic-write";
import { checkSiteConfig, maxSiteConfigBytes, siteConfigErrorText } from "../src/sites/config.ts";
import { useSiteConfigs } from "../src/sites/index.ts";
import { errorFacts } from "./error-facts.js";

/** Private user site configs in site-configs.json. Shared TypeScript validates each one; nothing here runs site code. */
export const maxSiteConfigs = 32, maxSiteConfigStoreBytes = 256 * 1024;
/** @typedef {{ source: string, config: import("../src/sites/config.ts").SiteConfig }} SiteEntry */
/** @type {Map<string, ReturnType<typeof open>>} */
const stores = new Map();

async function open(/** @type {string} */ profile) {
  const path = join(profile, "site-configs.json");
  let /** @type {SiteEntry[]} */ entries = [];
  try {
    const saved = JSON.parse(await readFile(path, "utf8"));
    if (!Array.isArray(saved) || saved.length > maxSiteConfigs) throw new Error("Invalid site config store");
    entries = saved.map(source => { if (typeof source !== "string") throw new Error("Invalid site config"); return { source, config: checkSiteConfig(source) }; });
  } catch (error) { if (errorFacts(error).code !== "ENOENT") { console.error("Cannot read site configs; built-in sites still work", errorFacts(error).message); entries = []; } }
  useSiteConfigs(entries.map(entry => entry.config));
  let queue = Promise.resolve();
  function save(/** @type {SiteEntry[]} */ next) {
    const run = queue.then(async () => {
      const text = JSON.stringify(next.map((/** @type {SiteEntry} */ entry) => entry.source));
      if (Buffer.byteLength(text) > maxSiteConfigStoreBytes) throw new Error("Site configs exceed 256 KiB. Remove a config before importing another. / Конфиги сайтов превышают 256 КиБ. Удалите конфиг перед импортом нового.");
      await mkdir(profile, { recursive: true, mode: 0o700 });
      try { await copyFile(path, `${path}.previous`); } catch (error) { if (errorFacts(error).code !== "ENOENT") throw error; }
      await writeFileAtomic(path, text);
      entries = next;
      useSiteConfigs(entries.map((/** @type {SiteEntry} */ entry) => entry.config));
    });
    queue = run.catch(() => {});
    return run;
  }
  return {
    snapshot: () => entries.map(({ source, config }) => ({ id: config.id, name: config.name, hosts: config.hosts, source })),
    async import(/** @type {unknown} */ source) {
      if (typeof source !== "string" || Buffer.byteLength(source) > maxSiteConfigBytes) throw new Error(`${siteConfigErrorText(null, false)} / ${siteConfigErrorText(null, true)}`);
      let config;
      try { config = checkSiteConfig(source); } catch (error) { throw new Error(`${siteConfigErrorText(error, false)} / ${siteConfigErrorText(error, true)}`); }
      const next = entries.filter(entry => entry.config.id !== config.id);
      next.push({ source, config });
      if (next.length > maxSiteConfigs) throw new Error("Cannot keep more than 32 site configs. Remove one first. / Нельзя хранить больше 32 конфигов сайтов. Сначала удалите один.");
      await save(next);
    },
    async remove(/** @type {string} */ id) { await save(entries.filter(entry => entry.config.id !== id)); },
  };
}
/** One store per profile, shared by the playback host and the source browser. */
export function siteConfigStore(/** @type {string} */ profile) {
  if (!stores.has(profile)) stores.set(profile, open(profile));
  return /** @type {ReturnType<typeof open>} */ (stores.get(profile));
}
