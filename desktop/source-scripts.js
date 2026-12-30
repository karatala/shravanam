import { parseSourceScriptMetadata, sourceScriptPreload } from "../src/source-script-policy.ts";
import { createHash } from "node:crypto";
import { copyFile, mkdir, readdir, readFile, rename } from "node:fs/promises";
import { join } from "node:path";
import { writeFileAtomic } from "@karatala/karatala-ts/atomic-write";
import { createConfigFile } from "./config-file.js";
import { errorFacts } from "./error-facts.js";

/** @typedef {ReturnType<typeof parseSourceScript> & { file: string }} SavedScript */

/** @param {string} source @param {string} filename */
export function parseSourceScript(source, filename) { const metadata = parseSourceScriptMetadata(source, filename); const { identity, ...script } = metadata; return { ...script, id: createHash("sha256").update(identity).digest("hex") }; }

/** A free file name for a script. A comma is not allowed because config.ini lists the disabled files with commas. @param {string} name @param {Set<string>} used Lowercase names. */
function scriptFile(name, used) {
  const base = name.replace(/\.user\.js$|\.js$/i, "").replace(/[\p{Cc}<>:"/\\|?*,]+/gu, "_").replace(/^[. ]+|[. ]+$/g, "").slice(0, 100) || "script";
  let file = `${base}.user.js`;
  for (let idx = 2; used.has(file.toLowerCase()); idx++) file = `${base}-${idx}.user.js`;
  used.add(file.toLowerCase());
  return file;
}

/** Copies the scripts of the old source-scripts.json into files one time. The folder `scripts` appears only when it is complete; the old file stays. */
async function moveOldScripts(/** @type {string} */ profile, /** @type {string} */ folder, /** @type {ReturnType<typeof createConfigFile>} */ settings) {
  let scripts;
  try {
    const saved = JSON.parse(await readFile(join(profile, "source-scripts.json"), "utf8"));
    if (!Array.isArray(saved) || saved.length > 32) throw new Error("Invalid script store");
    scripts = saved.map(entry => ({ ...parseSourceScript(entry.source, entry.name), enabled: entry.enabled === true }));
  } catch (error) {
    if (errorFacts(error).code === "ENOENT") return;
    throw new Error("Cannot read saved site scripts. Keep source-scripts.json for recovery and repair it while Shravanam is closed. / Не удалось прочитать скрипты сайтов. Сохраните source-scripts.json для восстановления и исправьте его при закрытом Shravanam.");
  }
  const used = new Set(), pending = `${folder}.pending`, disabled = [];
  await mkdir(pending, { recursive: true, mode: 0o700 });
  for (const script of scripts) {
    const file = scriptFile(script.name, used);
    await writeFileAtomic(join(pending, file), script.source);
    if (!script.enabled) disabled.push(file);
  }
  if (disabled.length) await settings.save({ Browser: { DisabledScripts: disabled } });
  await rename(pending, folder);
}

/** Site scripts are plain files `scripts/<name>.user.js`; config.ini names the files that are turned off. @param {string} profile */
export async function createSourceScripts(profile) {
  const folder = join(profile, "scripts"), settings = createConfigFile(profile);
  /** @type {SavedScript[]} */
  let scripts = [];
  const names = async () => (await readdir(folder)).filter(name => /\.user\.js$/i.test(name)).sort();
  let files;
  try { files = await names(); }
  catch (error) {
    if (errorFacts(error).code !== "ENOENT") throw error;
    await moveOldScripts(profile, folder, settings);
    files = await names().catch(failure => { if (failure.code === "ENOENT") return []; throw failure; });
  }
  const disabled = new Set(files.length ? settings.read().Browser.DisabledScripts : []);
  for (const file of files) {
    // The person can edit these files by hand, so one wrong file must not stop the others.
    try { scripts.push({ ...parseSourceScript(await readFile(join(folder, file), "utf8"), file), enabled: !disabled.has(file), file }); }
    catch (error) { console.warn(`Cannot use the site script ${file}. Correct the file in the scripts folder and start Shravanam again.`, error); }
  }
  /** @param {SavedScript[]} next */
  async function save(next) {
    await mkdir(folder, { recursive: true, mode: 0o700 });
    for (const script of next) {
      const path = join(folder, script.file), previous = scripts.find(entry => entry.file === script.file);
      if (previous?.source === script.source) continue;
      if (previous) await copyFile(path, `${path}.previous`);
      await writeFileAtomic(path, script.source);
    }
    for (const script of scripts) if (!next.some(entry => entry.file === script.file)) await rename(join(folder, script.file), join(folder, `${script.file}.previous`));
    const off = next.filter(script => !script.enabled).map(script => script.file);
    if (off.join() !== scripts.filter(script => !script.enabled).map(script => script.file).join()) await settings.save({ Browser: { DisabledScripts: off } });
    scripts = next;
  }
  return {
    snapshot: () => scripts.map(({ id, name, matches, enabled }) => ({ id, name, matches, enabled })),
    /** @param {string} id */
    read(id) { const script = scripts.find(entry => entry.id === id); return script ? { id: script.id, name: script.name, source: script.source } : undefined; },
    /** @param {{ source: string, name: string }[]} files @param {string} [previousId] */
    async import(files, previousId) {
      const incoming = files.map(({ source, name }) => parseSourceScript(source, name));
      const next = scripts.filter(script => script.id !== previousId);
      const used = new Set((await names().catch(() => [])).map(file => file.toLowerCase()));
      for (const script of incoming) {
        const idx = next.findIndex(entry => entry.id === script.id), edited = scripts.find(entry => entry.id === script.id || entry.id === previousId);
        if (idx >= 0) next[idx] = { ...script, file: next[idx].file };
        else next.push({ ...script, file: edited && !next.some(entry => entry.file === edited.file) ? edited.file : scriptFile(script.name, used) });
      }
      if (next.length > 32) throw new Error("Cannot save more than 32 site scripts. Combine scripts before importing. / Нельзя сохранить больше 32 скриптов сайтов. Объедините скрипты перед импортом.");
      await save(next);
    },
    /** @param {string} id @param {boolean} enabled */
    async toggle(id, enabled) { await save(scripts.map(script => script.id === id ? { ...script, enabled } : script)); },
    preload() {
      return sourceScriptPreload(scripts);
    },
  };
}
