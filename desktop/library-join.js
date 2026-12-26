import { DataError } from "../src/data/model.ts";

/**
 * A copy of the library and the join of a library file that the person opened. The page makes a database from any library file and checks a copy before it saves it.
 * A check only counts. An applied join or replacement waits for the pause of the player, never starts playback and keeps the library before it as the recovery copy.
 * @param {{ type: "copy" } | ({ type: "join-file", file: string } & import("../src/data/db/join-file.ts").JoinFileOptions)} request
 * @param {{ library: { snapshot(): import("../src/data/model.ts").Library, exchangeTables: <Result extends { changed: boolean }>(action: (tables: import("./library-tables.js").OpenTables) => Result | Promise<Result>) => Promise<Result> }, tables: import("./library-tables.js").OpenTables, saveSettings: () => Promise<boolean>, pauseForDataChange: () => Promise<void>, joinDevices: <Result extends { changed: boolean }>(action: (tables: import("./library-tables.js").OpenTables, openId?: string) => Result | Promise<Result>) => Promise<Result | null> }} host
 */
export async function libraryFileRequest(request, host) {
  if (!await host.saveSettings()) throw new DataError("storage");
  // Only the tables that go to other devices, without local paths.
  if (request.type === "copy") return { copy: Buffer.from(host.tables.snapshot()).toString("base64") };
  const bytes = Buffer.from(request.file, "base64"), options = { revive: request.revive, check: request.check, ...(request.replace ? { replace: request.replace } : {}) };
  if (request.check) { const { differs, counts } = await host.library.exchangeTables(tables => tables.joinFile(bytes, options, undefined, null)); return { changed: differs, counts }; }
  await host.pauseForDataChange();
  const previous = { createdAt: Date.now(), library: host.library.snapshot() };
  const result = await host.joinDevices((tables, openId) => tables.joinFile(bytes, options, openId, previous));
  if (!result) throw new DataError("changed");
  return { changed: result.changed, counts: result.counts };
}
