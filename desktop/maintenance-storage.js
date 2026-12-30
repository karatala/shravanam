import { DataError } from "../src/data/model.ts";
import { backupCounts, backupDays, backupMinutes } from "../src/data/library-maintenance.ts";
import { errorFacts } from "./error-facts.js";

/**
 * Storage of the local backup copies (backup.json) and of their schedule (config.ini, section [Backup]). The playback host serializes writes for this profile.
 * A value that the person typed in config.ini becomes the nearest value that Settings can show.
 * @param {ReturnType<typeof import("./library-files.js").createLibraryFiles>} files @param {ReturnType<typeof import("./config-file.js").createConfigFile>} config
 */
export function maintenanceStorage(files, config) {
  const nearest = (/** @type {number[]} */ values, /** @type {number} */ wanted) => values.reduce((/** @type {number} */ best, /** @type {number} */ value) => Math.abs(value - wanted) < Math.abs(best - wanted) ? value : best);
  async function read(/** @type {"backup" | "schedule"} */ name) {
    if (name === "schedule") { const { EveryMin, Keep, MaxAgeDays } = config.read().Backup; return { version: 1, data: JSON.stringify({ backup: nearest(backupMinutes, EveryMin), count: nearest(backupCounts, Keep), days: nearest(backupDays, MaxAgeDays) }) }; }
    if (name !== "backup") throw new DataError("format");
    try {
      const stored = JSON.parse(await files.read("backup.json"));
      if (!Number.isSafeInteger(stored.version) || stored.version < 1 || !stored.value) throw new DataError("format");
      return { version: stored.version, data: JSON.stringify(stored.value) };
    } catch (error) { if (errorFacts(error).code === "ENOENT") return { version: 0, data: null }; throw error; }
  }
  return { read, async write(/** @type {"backup" | "schedule"} */ name, /** @type {number} */ version, /** @type {string} */ data) {
    if ((await read(name)).version !== version) throw new DataError("changed");
    if (name === "schedule") { const { backup, count, days } = JSON.parse(data); await config.save({ Backup: { EveryMin: backup, Keep: count, MaxAgeDays: days } }); return version; }
    await files.write("backup.json", JSON.stringify({ version: version + 1, value: JSON.parse(data) }));
    return version + 1;
  } };
}
