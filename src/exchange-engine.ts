import { decryptChunkedBytes, encryptChunkedBytes } from "@karatala/karatala-ts/encryption";
import { parseSubtitleFileName } from "./data/db/codes";
import { readSettingsCopy, readSharedSettings, settingsCopyText, sharedSettingsText, type Config } from "./data/db/config";
import { deviceNameExample, settingsDevice, settingsName, snapshotDevice, snapshotName, validDeviceName } from "./data/db/exchange";
import type { ExchangeDevice, ExchangeFolder, IncomingFile } from "./exchange-device";
import { createExchangeKey } from "./exchange-key";
import type { ExchangeCommand, ExchangeReply, ExchangeStatus } from "./library-exchange";
import { createMediaCopies, type Access } from "./media-copies";

/** `[fact of the file here, fact of the file in the folder]` after the last exchange. Null means no file. */
type FileRecord = [string | null, string | null];
/** The section [Shared] of config.ini: its text, the time of its last change, and the last copy in the folder after the device name. */
type SharedRecord = { text: string; changed: number; written: string };
type ExchangeRecord = { place: string; device: string; own: string[]; library: string; files: Record<string, FileRecord>; shared: SharedRecord | null };

const snapshotLimit = 128 * 1024 * 1024, fileLimit = 8 * 1024 * 1024, settingsLimit = 4 * 1024 * 1024;
const snapshotContext = "sync/library", folders = ["covers", "subs"] as const, stateName = "sync.json";
const usualShared = sharedSettingsText(readSharedSettings("")!);
const tick = 60_000, closeLimit = 15_000;
const hash = async (bytes: Uint8Array) => Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes as Uint8Array<ArrayBuffer>)), value => value.toString(16).padStart(2, "0")).join("");
const sameBytes = (first: Uint8Array, second: Uint8Array) => first.length === second.length && first.every((value, idx) => value === second[idx]);
const problem = {
  copy: (name: string) => `Cannot read the library of another device from sync/${name}. The file is not copied completely yet or is damaged. Wait until your sync application finishes, then press Sync now. / Не удалось прочитать библиотеку другого устройства из sync/${name}. Файл ещё не скопирован полностью или повреждён. Дождитесь окончания синхронизации папки и нажмите «Обменяться сейчас».`,
  settings: (name: string) => `Cannot read the speed and seek steps of another device from sync/${name}. The file is not copied completely yet or is damaged. Wait until your sync application finishes, then press Sync now. / Не удалось прочитать скорость и шаги перемотки другого устройства из sync/${name}. Файл ещё не скопирован полностью или повреждён. Дождитесь окончания синхронизации папки и нажмите «Обменяться сейчас».`,
  large: (name: string) => `The file ${name} in the library folder is too large and was not read. / Файл ${name} в папке библиотеки слишком большой и не был прочитан.`,
  version: (name: string) => `The library in sync/${name} was made by a newer Shravanam. Install the newest version on this device. / Библиотеку в sync/${name} создала более новая версия Shravanam. Установите на это устройство последнюю версию.`,
  sameName: (device: string) => `Another device also uses the name "${device}". Give each device its own name in Settings, Data, for example "${deviceNameExample}". / Имя «${device}» использует и другое устройство. Дайте каждому устройству своё имя в Настройках, раздел «Данные», например «${deviceNameExample}».`,
  name: (device: string) => `The device name "${device}" cannot be a file name. Use up to 40 letters, digits, spaces, "-", "_" or ".", for example "${deviceNameExample}". / Имя устройства «${device}» не подходит для имени файла. Используйте до 40 букв, цифр, пробелов и знаков "-", "_", ".", например «${deviceNameExample}».`,
  files: (names: string[]) => `Cannot read ${names.length} covers or subtitles from the library folder, for example ${names[0]}. Wait until your sync application finishes, then press Sync now. / Не удалось прочитать обложки или субтитры из папки библиотеки: ${names.length}, например ${names[0]}. Дождитесь окончания синхронизации папки и нажмите «Обменяться сейчас».`,
  server: "The exchange with the WebDAV server did not finish. Check the internet connection and the free space on the server, then press Sync now. / Обмен с сервером WebDAV не завершён. Проверьте интернет и свободное место на сервере, затем нажмите «Обменяться сейчас».",
  failed: "The exchange with the library folder did not finish. Check that the folder is available, that you can write to it and that the disk has free space, then press Sync now. / Обмен с папкой библиотеки не завершён. Проверьте, что папка доступна, в неё можно записывать и на диске есть место, затем нажмите «Обменяться сейчас».",
};

/** A text as a device name, for example the name of the computer. */
export function deviceNameOf(text: string) {
  const name = text.replace(/[^\p{L}\p{N} _.-]+/gu, "-").replace(/^[^\p{L}\p{N}]+/u, "").slice(0, 40).replace(/[ .]+$/, "");
  return validDeviceName(name) ? name : deviceNameExample;
}
/** The code of the recording or list that owns a file. */
const ownerCode = (folder: string, name: string) => folder === "covers" ? /^(.+)\.(?:jpg|png|webp)$/.exec(name)?.[1] : parseSubtitleFileName(name)?.code;

/**
 * Exchange with other devices through the folder that the person chose, on the disk or on a WebDAV server, common for the desktop host and the browser. STORAGE_PLAN.md section 5 owns the format, and `LibraryExchange.java` has the same rules on Android.
 * This device writes only its own `sync/<device>.db` and `sync/<device>.ini` and reads the others; `covers` and `subs` of the folder are common. The settings in `sync/<device>.ini` are plain text and never hold a secret. Everything else is encrypted with the key of the folder, and only file names are visible.
 * All work runs one after another. Changes of other devices wait while a recording plays. `iterations` is for tests.
 */
export async function createExchangeEngine(device: ExchangeDevice, iterations?: number) {
  const key = await createExchangeKey(device, iterations);
  let saved: ExchangeRecord = { place: "", device: "", own: [], library: "", files: {}, shared: null };
  async function readSaved() {
    try { const text = await device.readState(stateName); if (text) saved = { ...saved, ...JSON.parse(new TextDecoder().decode(text)) }; }
    catch (error) { console.warn("Cannot read the state of the exchange; all files are compared again", (error as Error).name); }
  }
  let config: Config["Sync"], name = "";
  async function readConfig() { config = (await device.config()).Sync; name = config.DeviceName || device.usualName(); }
  await readSaved(); await readConfig();
  let status: ExchangeStatus = "off", running = false, closed = false, waitingForPause = false, merged = 0, nextRun = 0, sameName = false;
  let finishedAt: number | null = null, problems: string[] = [], found: string[] = [], attached: Access | null = null, serial: Promise<unknown> = Promise.resolve();
  /** Snapshots that are joined already, and files that could not be read in the last run. */
  const seen = new Map<string, string>(), unread = new Map<string, string>();
  const copies = createMediaCopies(device.media, { access: () => closed ? null : attached, auto: () => config.CopyMedia === "auto" });
  /** The WebDAV address, when no folder is chosen. */
  const server = () => config.Folder ? "" : device.webdav ? config.WebdavUrl : "";
  const failed = () => server() ? problem.server : problem.failed;
  const save = () => device.writeState(stateName, JSON.stringify(saved));
  const encrypt = (bytes: Uint8Array, context: string) => encryptChunkedBytes(key.key!, bytes as Uint8Array<ArrayBuffer>, context);
  const decrypt = (bytes: Uint8Array, context: string) => decryptChunkedBytes(key.key!, bytes as Uint8Array<ArrayBuffer>, context);
  function run<Result>(task: () => Promise<Result>): Promise<Result> {
    const result = serial.then(async () => {
      const work = async () => { await readConfig(); return task(); };
      // Another window could exchange in the meantime, so its state is read again.
      return device.exclusive ? device.exclusive(async () => { await readSaved(); return work(); }) : work();
    });
    serial = result.catch(() => {});
    return result;
  }
  function state(): ExchangeReply { return { status, running, device: name, minutes: config.EveryMin, finishedAt, waitingForPause, merged, problems, media: copies.state(), ...key.state() }; }

  /** Finds the folder and its key. The result is the folder when the exchange can work. */
  async function attach() {
    const folder = await findFolder();
    attached = folder && key.key ? { folder, key: key.key, device: name } : null;
    return folder;
  }
  async function findFolder(): Promise<ExchangeFolder | null> {
    if (!config.Folder && !server()) { status = "off"; return null; }
    const folder = server() ? await device.webdav!.open(server(), config.WebdavUser) : await device.openFolder();
    if (folder === "signed-out") { status = folder; return null; }
    if (!folder) { status = "unavailable"; return null; }
    await key.attach(folder, async opened => {
      const others = [...await folder.list("sync")].filter(([file, { size }]) => snapshotDevice(file) && size <= snapshotLimit);
      if (!others.length) return null;
      if (opened) for (const [file] of others) try { await decryptChunkedBytes(opened, (await folder.read(`sync/${file}`))! as Uint8Array<ArrayBuffer>, snapshotContext); return true; } catch { /* The next one can be complete. */ }
      return false;
    });
    status = key.status;
    if (!key.key) return null;
    const place = `${folder.id}\0${key.id}`;
    if (saved.place !== place) { saved = { place, device: "", own: [], library: "", files: {}, shared: saved.shared && { ...saved.shared, written: "" } }; seen.clear(); unread.clear(); }
    return folder;
  }

  /** Joins the libraries of the other devices. A file with the name of this device that this device did not write is joined too: a new installation gets its library back this way. */
  async function readDevices(folder: ExchangeFolder) {
    const incoming: { device: string; bytes: Uint8Array; file: string; fact: string }[] = [], own = snapshotName(name).toLowerCase();
    let ownUnknown = false;
    for (const [file, { fact, size }] of await folder.list("sync")) {
      const isOwn = file.toLowerCase() === own, from = snapshotDevice(file);
      if (!from || seen.get(file) === fact) continue;
      if (size > snapshotLimit) { found.push(problem.large(`sync/${file}`)); continue; }
      const encrypted = await folder.read(`sync/${file}`);
      if (!encrypted) continue;
      if (isOwn && saved.own.includes(await hash(encrypted))) { seen.set(file, fact); continue; }
      try { incoming.push({ device: from, bytes: await decrypt(encrypted, snapshotContext), file, fact }); }
      catch {
        // The same unreadable file for the second time is not a copy in progress, so this device writes its own file again.
        if (isOwn && unread.get(file) === fact) { unread.delete(file); continue; }
        unread.set(file, fact);
        found.push(problem.copy(file));
      }
      if (isOwn) ownUnknown = true;
    }
    if (ownUnknown && saved.own.length) sameName = true;
    if (!incoming.length) return !ownUnknown;
    const result = await device.join((library, openId) => library.mergeSnapshots(incoming, openId));
    if (!result) { waitingForPause = true; return !ownUnknown; }
    if (result.changed) merged++;
    for (const { device: from, file, fact } of incoming) {
      const failed = result.failed.find(item => item.device === from);
      if (!failed) { if (file.toLowerCase() !== own) seen.set(file, fact); }
      else { found.push(failed.version ? problem.version(file) : problem.copy(file)); if (file.toLowerCase() === own) return false; }
    }
    return true;
  }

  /** Writes the library of this device when it changed. */
  async function publish(folder: ExchangeFolder) {
    const file = snapshotName(name), path = `sync/${file}`, bytes = await device.snapshot(), library = await hash(bytes), present = await folder.stat(path);
    if (saved.library !== library || saved.device !== name || !present || seen.get(file) !== present.fact) {
      const encrypted = await encrypt(bytes, snapshotContext);
      // The hash is saved first. After a crash between the two steps the file is still known as an own one.
      saved.own = [await hash(encrypted), ...saved.own].slice(0, 3);
      await save();
      seen.set(file, (await folder.write(path, encrypted)).fact);
    }
    if (saved.device && saved.device.toLowerCase() !== name.toLowerCase()) {
      const old = `sync/${snapshotName(saved.device)}`, content = await folder.read(old);
      if (content && saved.own.includes(await hash(content))) { await folder.remove(old); await folder.remove(`sync/${settingsName(saved.device)}`); }
    }
    Object.assign(saved, { library, device: name });
    await save();
  }

  /** Keeps the time when the settings of [Shared] changed here, also when the person edited config.ini by hand. Usual values of a new device are older than any choice. */
  async function noteShared() {
    const text = sharedSettingsText((await device.config()).Shared);
    if (saved.shared?.text === text) return;
    saved.shared = { text, changed: saved.shared ? Date.now() : text === usualShared ? 0 : 1, written: saved.shared?.written ?? "" };
    await save();
  }
  /** Makes the speed and seek steps of all devices equal. The later change wins, and each device writes only its own file. */
  async function exchangeSettings(folder: ExchangeFolder) {
    await noteShared();
    const own = settingsName(name), first = saved.shared!, read: { file: string; fact: string }[] = [];
    let { text, changed } = first, blocked = false;
    for (const [file, { fact, size }] of await folder.list("sync")) {
      if (!settingsDevice(file) || seen.get(file) === fact) continue;
      if (size > settingsLimit) { found.push(problem.large(`sync/${file}`)); continue; }
      const isOwn = file.toLowerCase() === own.toLowerCase();
      try {
        const copy = readSettingsCopy(new TextDecoder().decode((await folder.read(`sync/${file}`))!));
        if (!copy) throw new Error("The settings are not correct");
        const next = sharedSettingsText(copy.shared);
        if (copy.changed > changed || copy.changed === changed && next > text) { text = next; changed = copy.changed; }
        read.push({ file, fact });
      } catch {
        // The same unreadable file for the second time is not a copy in progress, so this device writes its own file again.
        if (isOwn && unread.get(file) === fact) { unread.delete(file); continue; }
        unread.set(file, fact); found.push(problem.settings(file));
        if (isOwn) blocked = true;
      }
    }
    if (text !== first.text) {
      const shared = readSharedSettings(text)!;
      if (!await device.join(library => Promise.resolve(library.saveShared(shared)).then(() => ({ changed: true })))) { waitingForPause = true; return; }
      merged++;
    }
    for (const { file, fact } of read) seen.set(file, fact);
    if (changed !== first.changed || text !== first.text) { saved.shared = { ...first, text, changed }; await save(); }
    if (!blocked) await publishSettings(folder);
  }
  async function publishSettings(folder: ExchangeFolder) {
    const shared = saved.shared!, file = settingsName(name), path = `sync/${file}`, copy = settingsCopyText(shared.text, shared.changed), written = `${name}\n${copy}`;
    if (shared.written === written && await folder.stat(path)) return;
    seen.set(file, (await folder.write(path, copy)).fact);
    saved.shared = { ...shared, written };
    await save();
  }

  /** A file of the folder: the time of its last change and its contents. Contents of null mean that the file was removed. */
  async function readShared(folder: ExchangeFolder, id: string) {
    const bytes = await decrypt((await folder.read(id))!, id), time = new DataView(bytes.buffer, bytes.byteOffset).getFloat64(0);
    return { time, data: bytes.length > 8 ? bytes.slice(8) : null };
  }
  async function writeShared(folder: ExchangeFolder, id: string, time: number, data: Uint8Array | null) {
    const bytes = new Uint8Array(8 + (data?.length ?? 0));
    new DataView(bytes.buffer).setFloat64(0, time);
    if (data) bytes.set(data, 8);
    return folder.write(id, await encrypt(bytes, id));
  }

  /** Makes `covers` and `subs` of this device and of the folder equal. The later change of a file wins. */
  async function exchangeFiles(shared: ExchangeFolder) {
    const { live, renamed, deleted } = await device.fileCodes(), bad: string[] = [];
    const incoming: { id: string; folder: typeof folders[number]; name: string; time: number; data: Uint8Array | null; local: string | null; shared: string }[] = [];
    const moves: { folder: typeof folders[number]; name: string; to: string | null }[] = [], records: Record<string, FileRecord> = {};
    for (const folder of folders) {
      const here = await device.files(folder), there = await shared.list(folder);
      for (const file of new Set([...here.keys(), ...there.keys()])) {
        const code = ownerCode(folder, file), next = code && renamed.get(code), id = `${folder}/${file}`;
        if (!code || !next && !deleted.has(code)) continue;
        const target = next ? next + file.slice(code.length) : null;
        if (target && there.has(file) && !there.has(target)) {
          try { const { time, data } = await readShared(shared, id); there.set(target, await writeShared(shared, `${folder}/${target}`, time, data)); }
          catch { bad.push(id); continue; }
        }
        if (there.delete(file)) await shared.remove(id);
        if (here.delete(file)) moves.push({ folder, name: file, to: target });
      }
      const known = Object.keys(saved.files).filter(id => id.startsWith(`${folder}/`)).map(id => id.slice(folder.length + 1));
      for (const file of new Set([...here.keys(), ...there.keys(), ...known])) {
        const id = `${folder}/${file}`, code = ownerCode(folder, file), record = saved.files[id];
        // An unknown file can belong to a recording whose library did not arrive yet.
        if (!code || !live.has(code)) { if (record && (here.has(file) || there.has(file))) records[id] = record; continue; }
        // A file that moves to this name in this run is compared in the next one.
        if (moves.some(move => move.folder === folder && move.to === file)) continue;
        const local = here.get(file), other = there.get(file), localFact = local?.size ? local.fact : null, otherFact = other?.fact ?? null;
        const localChanged = localFact !== (record?.[0] ?? null), otherChanged = otherFact !== (record?.[1] ?? null);
        const upload = async () => { records[id] = [localFact, (await writeShared(shared, id, local?.time ?? Date.now(), local ? await device.file(id) : null)).fact]; };
        if (Math.max(local?.size ?? 0, other?.size ?? 0) > fileLimit) { found.push(problem.large(id)); if (record) records[id] = record; continue; }
        if (!other) { if (localFact) await upload(); continue; }
        if (!otherChanged) { if (localChanged) await upload(); else records[id] = record; continue; }
        let content: Awaited<ReturnType<typeof readShared>>;
        try { content = await readShared(shared, id); unread.delete(id); }
        catch {
          // The same unreadable file for the second time is not a copy in progress.
          if (localFact && unread.get(id) === other.fact) { unread.delete(id); await upload(); continue; }
          unread.set(id, other.fact); bad.push(id);
          if (record) records[id] = record;
          continue;
        }
        const own = localFact ? await device.file(id) : null;
        if (own === null && content.data === null || own && content.data && sameBytes(own, content.data)) { records[id] = [localFact, otherFact]; continue; }
        if (localChanged && local && local.time > content.time) { await upload(); continue; }
        incoming.push({ id, folder, name: file, ...content, local: localFact, shared: other.fact });
        if (record) records[id] = record;
      }
    }
    if (incoming.length || moves.length) {
      const result = await device.join(library => {
        for (const { folder, name: file, to } of moves) library.move(folder, file, to);
        // A file that changed after the comparison waits for the next run.
        const ready = incoming.filter(file => library.fact(file.id) === file.local), decoder = new TextDecoder();
        for (const file of ready) if (file.data === null) library.move(file.folder, file.name, null);
        const written = new Set(library.acceptFiles(ready.flatMap(({ folder, name: file, data, time }): IncomingFile[] => data ? [{ folder, name: file, data: folder === "subs" ? decoder.decode(data) : data, time }] : [])));
        const done = ready.filter(file => file.data === null || written.has(file.id));
        bad.push(...ready.filter(file => !done.includes(file)).map(file => file.id));
        for (const file of done) records[file.id] = [file.data && library.fact(file.id), file.shared];
        return { changed: moves.length + done.length > 0 };
      });
      if (!result) waitingForPause = true;
      else if (result.changed) merged++;
    }
    if (bad.length) found.push(problem.files(bad));
    saved.files = records;
    await save();
  }

  /** One exchange. At the end of the application only the library of this device is written. */
  async function exchange(last = false) {
    found = []; waitingForPause = false; running = true;
    try {
      const folder = await attach();
      nextRun = Date.now() + config.EveryMin * tick;
      if (!folder) return;
      if (!validDeviceName(name)) { found.push(problem.name(name)); return; }
      const own = snapshotName(name);
      if (last) { if (config.EveryMin && ((await folder.stat(`sync/${own}`))?.fact ?? null) === (seen.get(own) ?? null)) { await publish(folder); await noteShared(); await publishSettings(folder); } return; }
      await device.saveLibrary();
      if (await readDevices(folder)) await publish(folder);
      if (sameName) found.push(problem.sameName(name));
      await exchangeFiles(folder);
      await exchangeSettings(folder);
      if (!waitingForPause) await copies.removeDeleted(folder, await device.fileCodes());
      await copies.refresh();
      copies.copyMissing();
      if (!waitingForPause) finishedAt = Date.now();
    } catch (error) { console.error("The exchange with the library folder failed", error); found.push(failed()); }
    finally { running = false; problems = found; }
  }
  const later = () => { void run(() => exchange()).catch(error => console.error("The exchange did not start", error)); };

  await noteShared();
  // Changes that wait for a pause are tried each minute.
  const timer = setInterval(() => {
    if (running || closed) return;
    void run(noteShared).catch(error => console.error("Cannot save the state of the exchange", error));
    if (waitingForPause || config.EveryMin > 0 && Date.now() >= nextRun) later();
  }, tick);
  /** Uses another place for the exchange. The files of the earlier one stay. */
  async function moveTo(place: { Folder: string; WebdavUrl: string; WebdavUser: string }) {
    await device.saveConfig({ Sync: { ...place, ...((place.Folder || place.WebdavUrl) && !config.DeviceName ? { DeviceName: device.usualName() } : {}) } });
    await readConfig(); await attach(); await copies.refresh();
  }
  return {
    state,
    /** The server of config.ini. Undefined: this host cannot use one. */
    webdav: () => device.webdav && { url: server(), user: server() && config.WebdavUser, rememberSupported: device.webdav.rememberSupported },
    /** The first exchange. The player must have its last recording open already. */
    start() { return run(async () => { if (config.EveryMin) await exchange(); else { await attach(); await copies.refresh(); } }); },
    /** An empty text disconnects the folder. The files there stay. */
    async setFolder(folder: string) { copies.cancel(); await run(async () => { await device.webdav?.forget(); await moveTo({ Folder: folder, WebdavUrl: "", WebdavUser: "" }); }); if (status === "open") later(); },
    async request(command: ExchangeCommand): Promise<ExchangeReply> {
      if (command.type === "state") { await readConfig(); return state(); }
      if (command.type === "sync") { await run(() => exchange()); return state(); }
      if (command.type === "cancel-media") { copies.cancel(); return state(); }
      if (command.type === "copy-media") { copies.copy(command.mediaId); return state(); }
      if (command.type === "remove-media") { await run(() => copies.remove(command.name)); return state(); }
      if (command.type === "restore-media") { copies.restore(command.name); return state(); }
      if (command.type === "media" || command.type === "media-mode") {
        await run(async () => { if (command.type === "media-mode") { await device.saveConfig({ Sync: { CopyMedia: command.auto ? "auto" : "manual" } }); await readConfig(); } await copies.refresh(); });
        copies.copyMissing();
        return state();
      }
      if (command.type === "webdav") {
        await run(async () => {
          if (!device.webdav) throw new Error("This host cannot use a WebDAV server");
          const url = await device.webdav.connect({ url: command.url, user: command.user, password: command.password }, command.remember);
          copies.cancel();
          await moveTo({ Folder: "", WebdavUrl: url, WebdavUser: command.user.trim() });
        });
        if (status === "open") later();
        return state();
      }
      let recoveryKey: string | undefined;
      await run(async () => {
        if (command.type === "settings") {
          if (!validDeviceName(command.device)) throw new Error(problem.name(command.device));
          sameName = false;
          await device.saveConfig({ Sync: { DeviceName: command.device, EveryMin: command.minutes } });
          await readConfig();
          return;
        }
        await attach();
        if (command.type === "set-password") recoveryKey = await key.create(command.password, command.remember);
        else if (command.type === "unlock") await key.unlock(command.password, command.remember);
        else if (command.type === "change-password") await key.change(command.current, command.next);
        else if (command.type === "reset-password") await key.reset(command.recoveryKey, command.password);
        else if (command.type === "remember") await key.remember(command.value, command.password);
        await attach();
      }).catch((error: Error) => { if (error.message.includes(" / ")) throw error; throw new Error(failed(), { cause: error }); });
      if (["settings", "set-password", "unlock", "reset-password"].includes(command.type) && status === "open") later();
      return { ...state(), ...(recoveryKey ? { recoveryKey } : {}) };
    },
    /** Writes the last state of the library for the other devices when the person leaves the application. */
    async publishLast() { if (attached && !running) await run(() => exchange(true)); },
    /** Writes the last state too, but does not hold the end of the application for long. */
    async close() {
      closed = true; clearInterval(timer);
      await Promise.race([(async () => { await copies.close(); await device.saveLibrary(); await run(() => exchange(true)); })(), new Promise(resolve => { const limit = setTimeout(resolve, closeLimit) as { unref?(): void } | number; if (typeof limit === "object") limit.unref?.(); })]);
    },
  };
}
