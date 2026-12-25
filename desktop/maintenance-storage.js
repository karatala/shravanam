import { readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { DataError } from "../src/data/model.ts";
import { createLibraryFiles } from "./library-files.js";

// The playback host serializes writes for this profile. Keep schedules and backup history outside library.json.
// backup.json holds complete copies of the library, so it is a library file and is encrypted with the library. schedule.json is a setting and stays plain.
export function maintenanceStorage(profile, files = createLibraryFiles(profile)) {
  const file = name => {
    if (name !== "backup" && name !== "schedule") throw new DataError("format");
    return join(profile, name + ".json");
  };
  async function read(name) {
    try {
      const path = file(name);
      const stored = JSON.parse(name === "backup" ? await files.read("backup.json") : await readFile(path, "utf8"));
      if (!Number.isSafeInteger(stored.version) || stored.version < 1 || !stored.value) throw new DataError("format");
      return { version: stored.version, data: JSON.stringify(stored.value) };
    } catch (error) { if (error.code === "ENOENT") return { version: 0, data: null }; throw error; }
  }
  return { read, async write(name, version, data) {
    if ((await read(name)).version !== version) throw new DataError("changed");
    const path = file(name);
    const text = JSON.stringify({ version: version + 1, value: JSON.parse(data) });
    if (name === "backup") await files.write("backup.json", text);
    else { await writeFile(path + ".pending", text, { mode: 0o600 }); await rename(path + ".pending", path); }
    return version + 1;
  } };
}
