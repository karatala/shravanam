import { createHash } from "node:crypto";
import { mkdir, readdir, readFile, realpath, stat, unlink, utimes } from "node:fs/promises";
import { renameSync, statSync } from "node:fs";
import { hostname } from "node:os";
import { join } from "node:path";
import { writeFileAtomic } from "@karatala/karatala-ts/atomic-write";
import { decryptChunkedBytes, encryptChunkedBytes } from "@karatala/karatala-ts/encryption";
import { parseSubtitleFileName } from "../src/data/db/codes.ts";
import { readSettingsCopy, readSharedSettings, settingsCopyText, sharedSettingsText } from "../src/data/db/config.ts";
import { deviceNameExample, settingsDevice, settingsName, snapshotDevice, snapshotName, validDeviceName } from "../src/data/db/exchange.ts";
import { DatabaseVersionError } from "../src/data/db/schema.ts";
import { unsupportedDeviceSecrets } from "../src/device-secret.ts";
import { stateFolder } from "./library-tables.js";
import { createMediaCopies } from "./media-copies.js";
import { createSyncKey } from "./sync-key.js";

/** @typedef {import("../src/data/db/convert.ts").ConvertedFile} ConvertedFile */
/** @typedef {import("../src/library-exchange.ts").ExchangeCommand} ExchangeCommand */
/** @typedef {import("../src/library-exchange.ts").ExchangeReply} ExchangeReply */
/** `[fact of the file here, fact of the file in the folder]` after the last exchange. A fact is size and time; null means no file. @typedef {[string | null, string | null]} FileRecord */
/** The section [Shared] of config.ini: its text, the time of its last change, and the last copy in the folder after the device name. @typedef {{ text: string, changed: number, written: string }} SharedRecord */
/** @typedef {{ place: string, device: string, own: string[], library: string, files: Record<string, FileRecord>, shared: SharedRecord | null }} ExchangeRecord */

const snapshotLimit = 128 * 1024 * 1024, fileLimit = 8 * 1024 * 1024;
const snapshotContext = "sync/library", folders = /** @type {const} */ (["covers", "subs"]);
const settingsLimit = 4 * 1024 * 1024, usualShared = sharedSettingsText(/** @type {import("../src/data/db/config.ts").Config["Shared"]} */ (readSharedSettings("")));
const tick = 60_000, closeLimit = 15_000;
const hash = bytes => createHash("sha256").update(bytes).digest("hex");
const missing = error => { if (error.code !== "ENOENT") throw error; return null; };
const problem = {
  copy: name => `Cannot read the library of another device from sync/${name}. The file is not copied completely yet or is damaged. Wait until your sync application finishes, then press Sync now. / Не удалось прочитать библиотеку другого устройства из sync/${name}. Файл ещё не скопирован полностью или повреждён. Дождитесь окончания синхронизации папки и нажмите «Обменяться сейчас».`,
  settings: name => `Cannot read the speed and seek steps of another device from sync/${name}. The file is not copied completely yet or is damaged. Wait until your sync application finishes, then press Sync now. / Не удалось прочитать скорость и шаги перемотки другого устройства из sync/${name}. Файл ещё не скопирован полностью или повреждён. Дождитесь окончания синхронизации папки и нажмите «Обменяться сейчас».`,
  large: name => `The file ${name} in the library folder is too large and was not read. / Файл ${name} в папке библиотеки слишком большой и не был прочитан.`,
  version: name => `The library in sync/${name} was made by a newer Shravanam. Install the newest version on this device. / Библиотеку в sync/${name} создала более новая версия Shravanam. Установите на это устройство последнюю версию.`,
  sameName: device => `Another device also uses the name "${device}". Give each device its own name in Settings, Data, for example "${deviceNameExample}". / Имя «${device}» использует и другое устройство. Дайте каждому устройству своё имя в Настройках, раздел «Данные», например «${deviceNameExample}».`,
  name: device => `The device name "${device}" cannot be a file name. Use up to 40 letters, digits, spaces, "-", "_" or ".", for example "${deviceNameExample}". / Имя устройства «${device}» не подходит для имени файла. Используйте до 40 букв, цифр, пробелов и знаков "-", "_", ".", например «${deviceNameExample}».`,
  files: names => `Cannot read ${names.length} covers or subtitles from the library folder, for example ${names[0]}. Wait until your sync application finishes, then press Sync now. / Не удалось прочитать обложки или субтитры из папки библиотеки: ${names.length}, например ${names[0]}. Дождитесь окончания синхронизации папки и нажмите «Обменяться сейчас».`,
  failed: "The exchange with the library folder did not finish. Check that the folder is available, that you can write to it and that the disk has free space, then press Sync now. / Обмен с папкой библиотеки не завершён. Проверьте, что папка доступна, в неё можно записывать и на диске есть место, затем нажмите «Обменяться сейчас».",
};

/** The name of the computer as a device name. */
function usualDevice() {
  const name = hostname().replace(/[^\p{L}\p{N} _.-]+/gu, "-").replace(/^[^\p{L}\p{N}]+/u, "").slice(0, 40).replace(/[ .]+$/, "");
  return validDeviceName(name) ? name : deviceNameExample;
}
/** The code of the recording or list that owns a file. */
const ownerCode = (folder, name) => folder === "covers" ? /^(.+)\.(?:jpg|png|webp)$/.exec(name)?.[1] : parseSubtitleFileName(name)?.code;
const factOf = info => `${info.size}:${Math.trunc(info.mtimeMs)}`;
/** Files of a folder with their facts. @param {string} path @returns {Promise<Map<string, { fact: string, size: number, time: number }>>} */
async function listFiles(path) {
  const found = new Map();
  for (const entry of await readdir(path, { withFileTypes: true }).catch(missing) ?? []) {
    const info = entry.isFile() && await stat(join(path, entry.name)).catch(missing);
    if (info) found.set(entry.name, { fact: factOf(info), size: info.size, time: Math.trunc(info.mtimeMs) });
  }
  return found;
}

/**
 * Exchange with other devices through the folder that the person chose. STORAGE_PLAN.md section 5 owns the format.
 * This device writes only its own `sync/<device>.db` and `sync/<device>.ini` and reads the others; `covers` and `subs` of the folder are common. The settings in `sync/<device>.ini` are plain text and never hold a secret. Everything else is encrypted with the key of the folder, and only file names are visible.
 * All work runs one after another. Changes of other devices wait while a recording plays.
 * @param {string} profile
 * @param {{ tables: import("./library-tables.js").OpenTables, media: Pick<Awaited<ReturnType<typeof import("./media.js").createMediaPlayer>>, "joinDevices" | "saveLibrary" | "attachCopy">, secrets?: import("../src/device-secret.ts").DeviceSecretStore, iterations?: number }} options
 */
export async function createLibraryExchange(profile, { tables, media, secrets = unsupportedDeviceSecrets, iterations }) {
  const statePath = join(profile, stateFolder, "sync.json"), key = await createSyncKey(join(profile, stateFolder), { secrets, iterations });
  /** @type {ExchangeRecord} */
  let saved = { place: "", device: "", own: [], library: "", files: {}, shared: null };
  try { saved = { ...saved, ...JSON.parse(await readFile(statePath, "utf8")) }; } catch (error) { if (error.code !== "ENOENT") console.warn("Cannot read the state of the exchange; all files are compared again", error.name); }
  /** @type {import("../src/library-exchange.ts").ExchangeStatus} */
  let status = "off";
  let running = false, closed = false, waitingForPause = false, merged = 0, nextRun = 0, sameName = false;
  /** @type {number | null} */
  let finishedAt = null;
  /** @type {string[]} */
  let problems = [], found = [];
  /** Snapshots that are joined already, and files that could not be read in the last run. @type {Map<string, string>} */
  const seen = new Map(), unread = new Map();
  /** @type {import("./media-copies.js").Access | null} */
  let attached = null;
  /** @type {Promise<unknown>} */
  let serial = Promise.resolve();
  const copies = createMediaCopies(profile, { tables, attach: media.attachCopy, access: () => closed ? null : attached });
  const settings = () => { const { Folder, DeviceName, EveryMin } = tables.config.read().Sync; return { folder: Folder, device: DeviceName || usualDevice(), minutes: EveryMin }; };
  const save = () => writeFileAtomic(statePath, JSON.stringify(saved));
  const encrypt = (bytes, context) => encryptChunkedBytes(/** @type {CryptoKey} */ (key.key), bytes, context);
  const decrypt = (bytes, context) => decryptChunkedBytes(/** @type {CryptoKey} */ (key.key), bytes, context);
  /**
   * @template Result
   * @param {() => Promise<Result>} task
   * @returns {Promise<Result>}
   */
  function run(task) { const result = serial.then(task); serial = result.catch(() => {}); return result; }
  /** @returns {ExchangeReply} */
  function state() { const { device, minutes } = settings(); return { status, running, device, minutes, finishedAt, waitingForPause, merged, problems, media: copies.state(), ...key.state() }; }

  /** Finds the folder and its key. @returns {Promise<string | null>} The folder when the exchange can work. */
  async function attach() {
    const { folder, device } = settings(), root = await findFolder(folder);
    attached = root && key.key ? { root, key: key.key, device } : null;
    return root;
  }
  /** @param {string} folder @returns {Promise<string | null>} */
  async function findFolder(folder) {
    if (!folder) { status = "off"; return null; }
    let root;
    try { root = await realpath(folder); if (!(await stat(root)).isDirectory()) throw new Error("Not a folder"); }
    catch { status = "unavailable"; return null; }
    const directory = join(root, "sync");
    await key.attach(directory, async opened => {
      const others = [...await listFiles(directory)].filter(([name, { size }]) => snapshotDevice(name) && size <= snapshotLimit);
      if (!others.length) return null;
      if (opened) for (const [name] of others) try { await decryptChunkedBytes(opened, new Uint8Array(await readFile(join(directory, name))), snapshotContext); return true; } catch { /* The next one can be complete. */ }
      return false;
    });
    status = key.status;
    if (!key.key) return null;
    const place = `${root}\0${key.id}`;
    if (saved.place !== place) { saved = { place, device: "", own: [], library: "", files: {}, shared: saved.shared && { ...saved.shared, written: "" } }; seen.clear(); unread.clear(); }
    return root;
  }

  /** Joins the libraries of the other devices. A file with the name of this device that this device did not write is joined too: a new installation gets its library back this way. */
  async function readDevices(directory, device) {
    const incoming = [], own = snapshotName(device).toLowerCase();
    let ownUnknown = false;
    for (const [name, { fact, size }] of await listFiles(directory)) {
      const isOwn = name.toLowerCase() === own, from = snapshotDevice(name);
      if (!from || seen.get(name) === fact) continue;
      if (size > snapshotLimit) { found.push(problem.large(`sync/${name}`)); continue; }
      const encrypted = new Uint8Array(await readFile(join(directory, name)));
      if (isOwn && saved.own.includes(hash(encrypted))) { seen.set(name, fact); continue; }
      try { incoming.push({ device: from, bytes: await decrypt(encrypted, snapshotContext), name, fact }); }
      catch {
        // The same unreadable file for the second time is not a copy in progress, so this device writes its own file again.
        if (isOwn && unread.get(name) === fact) { unread.delete(name); continue; }
        unread.set(name, fact);
        found.push(problem.copy(name));
      }
      if (isOwn) ownUnknown = true;
    }
    if (ownUnknown && saved.own.length) sameName = true;
    if (!incoming.length) return !ownUnknown;
    const result = await media.joinDevices((library, openId) => library.mergeSnapshots(incoming, openId));
    if (!result) { waitingForPause = true; return !ownUnknown; }
    if (result.changed) merged++;
    for (const { device: from, name, fact } of incoming) {
      const error = result.failed.find(item => item.device === from)?.error;
      if (!error) { if (name.toLowerCase() !== own) seen.set(name, fact); }
      else { console.warn("Cannot join the library of another device", error.name); found.push(error instanceof DatabaseVersionError ? problem.version(name) : problem.copy(name)); if (name.toLowerCase() === own) return false; }
    }
    return true;
  }

  /** Writes the library of this device when it changed. */
  async function publish(directory, device) {
    const name = snapshotName(device), path = join(directory, name), bytes = tables.snapshot(), library = hash(bytes), info = await stat(path).catch(missing);
    if (saved.library !== library || saved.device !== device || !info || seen.get(name) !== factOf(info)) {
      const encrypted = await encrypt(bytes, snapshotContext);
      // The hash is saved first. After a crash between the two steps the file is still known as an own one.
      saved.own = [hash(encrypted), ...saved.own].slice(0, 3);
      await save();
      await mkdir(directory, { recursive: true });
      await writeFileAtomic(path, encrypted);
      seen.set(name, factOf(await stat(path)));
    }
    if (saved.device && saved.device.toLowerCase() !== device.toLowerCase()) {
      const old = join(directory, snapshotName(saved.device)), content = await readFile(old).catch(missing);
      if (content && saved.own.includes(hash(content))) { await unlink(old); await unlink(join(directory, settingsName(saved.device))).catch(missing); }
    }
    Object.assign(saved, { library, device });
    await save();
  }

  /** Keeps the time when the settings of [Shared] changed here, also when the person edited config.ini by hand. Usual values of a new device are older than any choice. */
  async function noteShared() {
    const text = sharedSettingsText(tables.config.read().Shared);
    if (saved.shared?.text === text) return;
    saved.shared = { text, changed: saved.shared ? Date.now() : text === usualShared ? 0 : 1, written: saved.shared?.written ?? "" };
    await save();
  }
  /** Makes the speed and seek steps of all devices equal. The later change wins, and each device writes only its own file. */
  async function exchangeSettings(root, device) {
    await noteShared();
    const own = settingsName(device), first = /** @type {SharedRecord} */ (saved.shared);
    /** @type {{ name: string, fact: string }[]} */
    const read = [];
    let { text, changed } = first, blocked = false;
    for (const [name, { fact, size }] of await listFiles(join(root, "sync"))) {
      if (!settingsDevice(name) || seen.get(name) === fact) continue;
      if (size > settingsLimit) { found.push(problem.large(`sync/${name}`)); continue; }
      const isOwn = name.toLowerCase() === own.toLowerCase();
      try {
        const copy = readSettingsCopy(await readFile(join(root, "sync", name), "utf8"));
        if (!copy) throw new Error("The settings are not correct");
        const next = sharedSettingsText(copy.shared);
        if (copy.changed > changed || copy.changed === changed && next > text) { text = next; changed = copy.changed; }
        read.push({ name, fact });
      } catch {
        // The same unreadable file for the second time is not a copy in progress, so this device writes its own file again.
        if (isOwn && unread.get(name) === fact) { unread.delete(name); continue; }
        unread.set(name, fact); found.push(problem.settings(name));
        if (isOwn) blocked = true;
      }
    }
    if (text !== first.text) {
      const shared = /** @type {import("../src/data/db/config.ts").Config["Shared"]} */ (readSharedSettings(text));
      if (!await media.joinDevices(async library => { await library.config.save({ Shared: shared }); return { changed: true }; })) { waitingForPause = true; return; }
      merged++;
    }
    for (const { name, fact } of read) seen.set(name, fact);
    if (changed !== first.changed || text !== first.text) { saved.shared = { ...first, text, changed }; await save(); }
    if (!blocked) await publishSettings(root, device);
  }
  async function publishSettings(root, device) {
    const shared = /** @type {SharedRecord} */ (saved.shared), name = settingsName(device), path = join(root, "sync", name), copy = settingsCopyText(shared.text, shared.changed), written = `${device}\n${copy}`;
    if (shared.written === written && await stat(path).catch(missing)) return;
    await writeFileAtomic(path, copy);
    seen.set(name, factOf(await stat(path)));
    saved.shared = { ...shared, written };
    await save();
  }

  /** A file of the folder: the time of its last change and its contents. Contents of null mean that the file was removed. */
  async function readShared(root, id) {
    const bytes = await decrypt(new Uint8Array(await readFile(join(root, id))), id), time = new DataView(bytes.buffer, bytes.byteOffset).getFloat64(0);
    return { time, data: bytes.length > 8 ? bytes.slice(8) : null };
  }
  /** @returns {Promise<string>} The new fact. */
  async function writeShared(root, id, time, data) {
    const bytes = new Uint8Array(8 + (data?.length ?? 0));
    new DataView(bytes.buffer).setFloat64(0, time);
    if (data) bytes.set(data, 8);
    await writeFileAtomic(join(root, id), await encrypt(bytes, id));
    return factOf(await stat(join(root, id)));
  }

  /** Makes `covers` and `subs` of this device and of the folder equal. The later change of a file wins. */
  async function exchangeFiles(root) {
    const { live, renamed, deleted } = tables.fileCodes(), bad = [];
    /** Files for this device. @type {{ id: string, folder: "covers" | "subs", name: string, time: number, data: Uint8Array | null, local: string | null, shared: string }[]} */
    const incoming = [];
    /** @type {{ from: string, to: string | null }[]} */
    const moves = [];
    /** @type {Record<string, FileRecord>} */
    const records = {};
    for (const folder of folders) {
      await mkdir(join(root, folder), { recursive: true });
      const here = await listFiles(join(profile, folder)), there = await listFiles(join(root, folder));
      for (const name of new Set([...here.keys(), ...there.keys()])) {
        const code = ownerCode(folder, name), next = code && renamed.get(code), id = `${folder}/${name}`;
        if (!code || !next && !deleted.has(code)) continue;
        const target = next ? next + name.slice(code.length) : null;
        if (target && there.has(name) && !there.has(target)) {
          try { const { time, data } = await readShared(root, id); await writeShared(root, `${folder}/${target}`, time, data); const info = await stat(join(root, folder, target)); there.set(target, { fact: factOf(info), size: info.size, time: info.mtimeMs }); }
          catch { bad.push(id); continue; }
        }
        if (there.delete(name)) await unlink(join(root, id)).catch(missing);
        if (here.delete(name)) moves.push({ from: id, to: target && `${folder}/${target}` });
      }
      const known = Object.keys(saved.files).filter(id => id.startsWith(`${folder}/`)).map(id => id.slice(folder.length + 1));
      for (const name of new Set([...here.keys(), ...there.keys(), ...known])) {
        const id = `${folder}/${name}`, code = ownerCode(folder, name), record = saved.files[id];
        // An unknown file can belong to a recording whose library did not arrive yet.
        if (!code || !live.has(code)) { if (record && (here.has(name) || there.has(name))) records[id] = record; continue; }
        // A file that moves to this name in this run is compared in the next one.
        if (moves.some(move => move.to === id)) continue;
        const local = here.get(name), shared = there.get(name), localFact = local?.size ? local.fact : null, sharedFact = shared?.fact ?? null;
        const localChanged = localFact !== (record?.[0] ?? null), sharedChanged = sharedFact !== (record?.[1] ?? null);
        const upload = async () => { const data = local ? new Uint8Array(await readFile(join(profile, id))) : null; records[id] = [localFact, await writeShared(root, id, local?.time ?? Date.now(), data)]; };
        if (Math.max(local?.size ?? 0, shared?.size ?? 0) > fileLimit) { found.push(problem.large(id)); if (record) records[id] = record; continue; }
        if (!shared) { if (localFact) await upload(); continue; }
        if (!sharedChanged) { if (localChanged) await upload(); else records[id] = record; continue; }
        let content;
        try { content = await readShared(root, id); unread.delete(id); }
        catch {
          // The same unreadable file for the second time is not a copy in progress.
          if (localFact && unread.get(id) === shared.fact) { unread.delete(id); await upload(); continue; }
          unread.set(id, shared.fact); bad.push(id);
          if (record) records[id] = record;
          continue;
        }
        const own = localFact ? new Uint8Array(await readFile(join(profile, id))) : null;
        if (own === null && content.data === null || own && content.data && Buffer.compare(own, content.data) === 0) { records[id] = [localFact, sharedFact]; continue; }
        if (localChanged && local && local.time > content.time) { await upload(); continue; }
        incoming.push({ id, folder, name, ...content, local: localFact, shared: shared.fact });
        if (record) records[id] = record;
      }
    }
    if (incoming.length || moves.length) {
      const result = await media.joinDevices(library => {
        const present = file => { try { return factOf(statSync(join(profile, file.id))); } catch { return null; } };
        for (const { from, to } of moves) {
          const [folder, name] = /** @type {["covers" | "subs", string]} */ (from.split("/")), path = join(profile, from);
          if (to && !statSync(join(profile, to), { throwIfNoEntry: false })) renameSync(path, join(profile, to)); else library.removeFiles([{ folder, name }]);
        }
        // A file that changed after the comparison waits for the next run.
        const ready = incoming.filter(file => present(file) === file.local), decoder = new TextDecoder();
        library.removeFiles(ready.filter(file => file.data === null));
        const written = new Set(library.acceptFiles(ready.flatMap(({ folder, name, data }) => data ? [{ folder, name, data: folder === "subs" ? decoder.decode(data) : data }] : [])).map(file => `${file.folder}/${file.name}`));
        const done = ready.filter(file => file.data === null || written.has(file.id));
        bad.push(...ready.filter(file => !done.includes(file)).map(file => file.id));
        return { changed: moves.length + done.length > 0, done };
      });
      if (!result) waitingForPause = true;
      else {
        if (result.changed) merged++;
        for (const file of result.done) {
          if (!file.data) { records[file.id] = [null, file.shared]; continue; }
          await utimes(join(profile, file.id), file.time / 1000, file.time / 1000);
          records[file.id] = [factOf(await stat(join(profile, file.id))), file.shared];
        }
      }
    }
    if (bad.length) found.push(problem.files(bad));
    saved.files = records;
    await save();
  }

  /** One exchange. At the end of the application only the library of this device is written. */
  async function exchange(last = false) {
    found = []; waitingForPause = false; running = true;
    try {
      const root = await attach(), { device, minutes } = settings();
      nextRun = Date.now() + minutes * tick;
      if (!root) return;
      if (!validDeviceName(device)) { found.push(problem.name(device)); return; }
      const directory = join(root, "sync");
      if (last) { if (minutes && (await stat(join(directory, snapshotName(device))).then(factOf, missing)) === (seen.get(snapshotName(device)) ?? null)) { await publish(directory, device); await noteShared(); await publishSettings(root, device); } return; }
      await media.saveLibrary();
      if (await readDevices(directory, device)) await publish(directory, device);
      if (sameName) found.push(problem.sameName(device));
      await exchangeFiles(root);
      await exchangeSettings(root, device);
      await copies.refresh();
      copies.copyMissing();
      if (!waitingForPause) finishedAt = Date.now();
    } catch (error) { console.error("The exchange with the library folder failed", error); found.push(problem.failed); }
    finally { running = false; problems = found; }
  }

  await noteShared();
  // Changes that wait for a pause are tried each minute.
  const timer = setInterval(() => { if (!running && !closed) void run(noteShared).catch(error => console.error("Cannot save the state of the exchange", error)); if (!running && !closed && (waitingForPause || settings().minutes > 0 && Date.now() >= nextRun)) void run(() => exchange()); }, tick);
  return {
    state,
    folder: () => settings().folder,
    /** The first exchange. The player must have its last recording open already. */
    start() { return run(async () => { if (settings().minutes) await exchange(); else { await attach(); await copies.refresh(); } }); },
    /** @param {string} folder An empty text disconnects the folder. The files there stay. */
    async setFolder(folder) { copies.cancel(); await run(async () => { await tables.config.save({ Sync: { Folder: folder, ...(folder && !tables.config.read().Sync.DeviceName ? { DeviceName: usualDevice() } : {}) } }); await attach(); await copies.refresh(); }); if (status === "open") void run(() => exchange()); },
    /** @param {ExchangeCommand} command @returns {Promise<ExchangeReply>} */
    async request(command) {
      if (command.type === "state") return state();
      if (command.type === "sync") { await run(() => exchange()); return state(); }
      if (command.type === "cancel-media") { copies.cancel(); return state(); }
      if (command.type === "copy-media") { copies.copy(command.mediaId); return state(); }
      if (command.type === "restore-media") { copies.restore(command.name); return state(); }
      if (command.type === "media" || command.type === "media-mode") {
        await run(async () => { if (command.type === "media-mode") await tables.config.save({ Sync: { CopyMedia: command.auto ? "auto" : "manual" } }); await copies.refresh(); });
        copies.copyMissing();
        return state();
      }
      let recoveryKey;
      await run(async () => {
        if (command.type === "settings") {
          if (!validDeviceName(command.device)) throw new Error(problem.name(command.device));
          sameName = false;
          await tables.config.save({ Sync: { DeviceName: command.device, EveryMin: command.minutes } });
          return;
        }
        await attach();
        if (command.type === "set-password") recoveryKey = await key.create(command.password, command.remember);
        else if (command.type === "unlock") await key.unlock(command.password, command.remember);
        else if (command.type === "change-password") await key.change(command.current, command.next);
        else if (command.type === "reset-password") await key.reset(command.recoveryKey, command.password);
        else if (command.type === "remember") await key.remember(command.value, command.password);
        await attach();
      }).catch(error => { if (error.message.includes(" / ")) throw error; throw new Error(problem.failed, { cause: error }); });
      if (["settings", "set-password", "unlock", "reset-password"].includes(command.type) && status === "open") void run(() => exchange());
      return { ...state(), ...(recoveryKey ? { recoveryKey } : {}) };
    },
    /** Writes the last state of the library for the other devices, but does not hold the end of the application for long. */
    async close() {
      closed = true; clearInterval(timer);
      await Promise.race([(async () => { await copies.close(); await media.saveLibrary(); await run(() => exchange(true)); })(), new Promise(resolve => setTimeout(resolve, closeLimit).unref?.())]);
    },
  };
}
