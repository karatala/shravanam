import { readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { DataError } from "../src/data/model.ts";

// The playback host serializes writes for this profile. Keep schedules and backup history outside library.json.
export function maintenanceStorage(profile) {
  const file = name => {
    if (name !== "backup" && name !== "schedule") throw new DataError("format");
    return join(profile, name + ".json");
  };
  async function read(name) {
    try {
      const stored = JSON.parse(await readFile(file(name), "utf8"));
      if (!Number.isSafeInteger(stored.version) || stored.version < 1 || !stored.value) throw new DataError("format");
      return { version: stored.version, data: JSON.stringify(stored.value) };
    } catch (error) { if (error.code === "ENOENT") return { version: 0, data: null }; throw error; }
  }
  return { read, async write(name, version, data) {
    if ((await read(name)).version !== version) throw new DataError("changed");
    const path = file(name);
    await writeFile(path + ".pending", JSON.stringify({ version: version + 1, value: JSON.parse(data) }), { mode: 0o600 });
    await rename(path + ".pending", path);
    return version + 1;
  } };
}
