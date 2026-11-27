import { parseSourceScriptMetadata, sourceScriptPreload } from "../src/source-script-policy.ts";
import { createHash } from "node:crypto";
import { copyFile, mkdir, readFile, writeFile, rename } from "node:fs/promises";
import { join } from "node:path";

export function parseSourceScript(source, filename) { const metadata = parseSourceScriptMetadata(source, filename); const { identity, ...script } = metadata; return { ...script, id: createHash("sha256").update(identity).digest("hex") }; }

export async function createSourceScripts(profile) {
  const path = join(profile, "source-scripts.json");
  let scripts = [];
  try {
    const saved = JSON.parse(await readFile(path, "utf8"));
    if (!Array.isArray(saved) || saved.length > 32) throw new Error("Invalid script store");
    scripts = saved.map(entry => ({ ...parseSourceScript(entry.source, entry.name), enabled: entry.enabled === true }));
  } catch (error) { if (error.code !== "ENOENT") throw new Error("Cannot read saved site scripts. Keep source-scripts.json for recovery and repair it while Shravanam is closed. / Не удалось прочитать скрипты сайтов. Сохраните source-scripts.json для восстановления и исправьте его при закрытом Shravanam."); }
  async function save(next) {
    await mkdir(profile, { recursive: true, mode: 0o700 });
    try { await copyFile(path, `${path}.previous`); } catch (error) { if (error.code !== "ENOENT") throw error; }
    await writeFile(`${path}.pending`, JSON.stringify(next), { mode: 0o600 });
    await rename(`${path}.pending`, path);
    scripts = next;
  }
  return {
    snapshot: () => scripts.map(({ id, name, matches, enabled }) => ({ id, name, matches, enabled })),
    read(id) { const script = scripts.find(entry => entry.id === id); return script ? { id: script.id, name: script.name, source: script.source } : undefined; },
    async import(files, previousId) {
      const incoming = files.map(({ source, name }) => parseSourceScript(source, name));
      const next = scripts.filter(script => script.id !== previousId);
      for (const script of incoming) {
        const idx = next.findIndex(entry => entry.id === script.id);
        if (idx >= 0) next[idx] = script;
        else next.push(script);
      }
      if (next.length > 32) throw new Error("Cannot save more than 32 site scripts. Combine scripts before importing. / Нельзя сохранить больше 32 скриптов сайтов. Объедините скрипты перед импортом.");
      await save(next);
    },
    async toggle(id, enabled) { await save(scripts.map(script => script.id === id ? { ...script, enabled } : script)); },
    preload() {
      return sourceScriptPreload(scripts);
    },
  };
}
