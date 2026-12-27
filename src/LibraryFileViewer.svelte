<script lang="ts">
  import { formatDateTime } from "@karatala/karatala-ts/date-format";
  import UiModalDialog from "@karatala/ui-rachana/UiModalDialog.svelte";
  import UiTextInput from "@karatala/ui-rachana/UiTextInput.svelte";
  import UiCheckboxButton from "@karatala/ui-rachana/UiCheckboxButton.svelte";
  import UiSelect from "@karatala/ui-rachana/UiSelect.svelte";
  import UiButton from "@karatala/ui/UiButton.svelte";
  import BusyButton from "./BusyButton.svelte";
  import ErrorNotice from "./ErrorNotice.svelte";
  import { dateFormat } from "./date-format";
  import { iconPaths } from "./icon-paths";
  import { localization } from "./localization";
  import { libraryFileReader, snapshotDatabase } from "./library-file-reader";
  import { checkLibraryCopy, findRows, libraryCopyName, libraryCounts, librarySnapshot, libraryRows, LibraryFileError, maxLibraryFileBytes, memoryShortage, snapshotCounts, type LibraryFileRow, type LibraryFileView, type OpenDatabase } from "./data/library-file";
  import SegmentedControl from "./SegmentedControl.svelte";
  import { validSettings, type PlaybackSettings } from "./data/model";
  import type { JoinCounts, JoinFileOptions, TableCounts } from "./data/db/join-file";

  /** One window that opens a library file from any folder to look at it. Nothing changes in the current library until the person confirms a merge. */
  /** `copy` gives the snapshot of the current library; without it the row has no Save copy button. `save` gives a checked copy to the person (Android); without it the page downloads it. */
  /** `join` merges a file in the form of a snapshot into the current library, or with `replace` makes the library equal to it; with `check` it only counts. Without it the window has no Merge and Restore buttons. `undo` opens the host's restore of the copy made before the change. */
  type Join = (file: Uint8Array, options: JoinFileOptions) => Promise<{ changed: boolean; counts: JoinCounts }>;
  let { disabled = false, limit = maxLibraryFileBytes, copy, save, copyFailure = () => "", join, undo, onsaved }: { disabled?: boolean; limit?: number; copy?: () => Promise<Uint8Array>; save?: (bytes: Uint8Array, filename: string) => Promise<boolean>; copyFailure?: (error: unknown) => string; join?: Join; undo?: () => void; onsaved?: (message: string) => void } = $props();
  const russian = $derived($localization.language === "ru");
  const text = (english: string, translation: string) => russian ? translation : english;
  const date = (value: number) => formatDateTime(value, $dateFormat, russian ? "ru" : "en");
  const shownRows = 200;
  let input: HTMLInputElement;
  let busy = $state(false);
  let failure = $state("");
  let name = $state("");
  let query = $state("");
  let shownKind = $state("media");
  let details = $state(false);
  let opened = $state.raw<LibraryFileView | null>(null);
  let restoreAfterOpen = $state(false);
  /** The file as a snapshot, with the numbers of the join rules. A merge uses the same snapshot. */
  let prepared = $state.raw<{ snapshot: Uint8Array; skipped: number; marksLeft: number; counts: TableCounts } | null>(null);
  const rows = $derived(opened ? libraryRows(opened.library) : []);
  const found = $derived(findRows(rows.filter(row => shownKind === "all" ? row.kind !== "progress" && row.kind !== "source" : row.kind === shownKind), query));
  let busyAction = $state("");
  /** The counting started from Restore, so its button shows the spinner. */
  let restoring = $state(false);
  /** A merge or a restore that the person sees before it is applied: the numbers come from a check that changed nothing. `everywhere` and `settings` belong to a restore. */
  let plan = $state.raw<{ revive: boolean; changed: boolean; counts: JoinCounts; replace?: { everywhere: boolean; settings: boolean } } | null>(null);
  /** The numbers of an applied merge or restore. */
  let done = $state.raw<{ counts: JoinCounts; replace?: { everywhere: boolean } } | null>(null);
  /** The playback settings of an archive or an earlier library.json. A database has no settings. */
  const fileSettings = $derived.by((): PlaybackSettings | null => {
    if (!opened || (opened.format !== "archive" && opened.format !== "earlier")) return null;
    const value = opened.library.records.find(record => record.kind === "settings")?.value;
    return validSettings(value) ? value : null;
  });

  /** Count words: English singular and plural, Russian forms for 1, 2 and 5, and the Russian name in a list. */
  type Words = [string, string, string, string, string, string];
  const tableWords: [keyof TableCounts, Words][] = [
    ["recordings", ["recording", "recordings", "запись", "записи", "записей", "Записи"]], ["positions", ["position", "positions", "позиция", "позиции", "позиций", "Позиции"]],
    ["listened", ["listened mark", "listened marks", "отметка «прослушано»", "отметки «прослушано»", "отметок «прослушано»", "Отметки «прослушано»"]], ["bookmarks", ["bookmark", "bookmarks", "закладка", "закладки", "закладок", "Закладки"]],
    ["segments", ["A-B segment", "A-B segments", "отрезок A-B", "отрезка A-B", "отрезков A-B", "Отрезки A-B"]], ["notes", ["note", "notes", "заметка", "заметки", "заметок", "Заметки"]], ["chapters", ["chapter", "chapters", "глава", "главы", "глав", "Главы"]],
    ["playlists", ["playlist", "playlists", "плейлист", "плейлиста", "плейлистов", "Плейлисты"]], ["sources", ["channel or playlist subscription", "channel and playlist subscriptions", "подписка на канал или плейлист", "подписки на каналы и плейлисты", "подписок на каналы и плейлисты", "Подписки на каналы и плейлисты"]],
  ];
  const words = (key: keyof TableCounts) => tableWords.find(([kind]) => kind === key)![1];
  function counted(count: number, forms: Words) {
    if (!russian) return `${count} ${count === 1 ? forms[0] : forms[1]}`;
    const tens = count % 100, ones = count % 10;
    return `${count} ${tens >= 11 && tens <= 14 ? forms[4] : ones === 1 ? forms[2] : ones >= 2 && ones <= 4 ? forms[3] : forms[4]}`;
  }
  /** The name of a table number in a list. */
  const caption = (forms: Words) => russian ? forms[5] : forms[1][0].toLocaleUpperCase() + forms[1].slice(1);
  /** The main numbers of the file in one line. */
  const mainKinds: (keyof TableCounts)[] = ["recordings", "bookmarks", "playlists", "positions"];
  const formats: Record<LibraryFileView["format"], [string, string]> = {
    archive: ["Library archive", "Архив библиотеки"],
    earlier: ["Earlier library", "Прежняя библиотека"],
    database: ["Library database", "База библиотеки"],
    snapshot: ["Copy from a sync folder", "Копия из папки обмена"],
  };
  /** Kinds that the main numbers and the table numbers do not show, in the details. */
  const otherKinds: Record<string, [string, string]> = {
    history: ["Listening history entries", "Записи истории прослушивания"], image: ["Covers", "Обложки"], "audio-effects": ["Sound settings of recordings", "Настройки звука записей"],
    "recording-state": ["Trash and listened marks set by hand", "Корзина и отметки, поставленные вручную"], "youtube-materials": ["Materials loaded from YouTube", "Материалы, загруженные с YouTube"],
    "text:description": ["Descriptions", "Описания"], "text:comment": ["Comments", "Комментарии"], "text:subtitle": ["Subtitles", "Субтитры"], "text:transcript": ["Transcripts", "Расшифровки"],
  };
  const others = $derived(opened ? Object.entries(libraryCounts(opened.library)).filter(([key]) => otherKinds[key]) : []);
  /** The list choices: the kinds that the file has, recordings first. Web addresses and positions are a part of the recordings, so they have no choice. */
  const listKinds: [string, string, string][] = [["media", "Recordings", "Записи"], ["bookmark", "Bookmarks", "Закладки"], ["segment", "A-B segments", "Отрезки A-B"], ["note", "Notes", "Заметки"], ["chapter", "Chapters", "Главы"], ["playlist", "Playlists", "Плейлисты"], ["text", "Texts", "Тексты"]];
  const presentKinds = $derived(listKinds.filter(([kind]) => rows.some(row => row.kind === kind)));
  const textRoles: Record<string, [string, string]> = { description: ["Description", "Описание"], comment: ["Comment", "Комментарий"], subtitle: ["Subtitles", "Субтитры"], transcript: ["Transcript", "Расшифровка"] };
  const clock = (value: number) => { const seconds = Math.max(0, Math.floor(value)); const hours = Math.floor(seconds / 3600), minutes = Math.floor(seconds / 60) % 60, rest = String(seconds % 60).padStart(2, "0"); return hours ? `${hours}:${String(minutes).padStart(2, "0")}:${rest}` : `${minutes}:${rest}`; };
  const timed = new Set(["bookmark", "segment", "chapter", "note"]);
  /** The first and the second line of a row. */
  function rowLines(row: LibraryFileRow): [string, string] {
    const time = timed.has(row.kind) && row.detail !== "" && Number.isFinite(Number(row.detail)) ? clock(Number(row.detail)) : "";
    if (row.kind === "media") return [row.title, [row.detail, row.position ? text(`stopped at ${clock(row.position)}`, `остановлено на ${clock(row.position)}`) : ""].filter(Boolean).join(" · ")];
    if (row.kind === "playlist") return [row.title, counted(Number(row.detail), words("recordings"))];
    if (row.kind === "text") { const role = textRoles[row.title]; return [row.recording || text("Without a recording", "Без записи"), [role ? text(...role) : row.title, row.detail].filter(Boolean).join(" · ")]; }
    return [row.title || row.recording, [row.title ? row.recording : "", time].filter(Boolean).join(" · ")];
  }

  /** What a merge adds, updates and removes, in words. */
  function changes(counts: JoinCounts, past: boolean) {
    const added = tableWords.filter(([key]) => counts.after[key] > counts.before[key]).map(([key, forms]) => counted(counts.after[key] - counts.before[key], forms));
    const lines: string[] = [];
    if (added.length) lines.push(`${past ? text("Added", "Добавлено") : text("Adds", "Добавится")}: ${added.join(", ")}.`);
    if (counts.tally.taken) lines.push(past ? text(`Updated from the file, where they changed later: ${counts.tally.taken}.`, `Обновлено из файла, где они изменены позже: ${counts.tally.taken}.`) : text(`Updates from the file, where they changed later: ${counts.tally.taken}.`, `Обновится из файла, где они изменены позже: ${counts.tally.taken}.`));
    const kept = counts.tally.conflicts - counts.tally.taken;
    if (kept) lines.push(text(`Your newer changes stay: ${kept}.`, `Ваши более новые изменения останутся: ${kept}.`));
    const removed = counts.tally.removedByFile;
    lines.push(removed ? (past ? text(`Removed, because the file removed them later: ${removed}.`, `Удалено, потому что в файле их удалили позже: ${removed}.`) : text(`Removes, because the file removed them later: ${removed}.`, `Удалится, потому что в файле их удалили позже: ${removed}.`)) : past ? text("Nothing was removed.", "Ничего не удалено.") : text("Nothing is removed.", "Ничего не удалится."));
    return lines;
  }
  /** What a restore from the file leaves and removes, in words. */
  function restoreLines(counts: JoinCounts, past: boolean) {
    const kept = mainKinds.map(key => counted(counts.after[key], words(key))).join(", ");
    const removed = tableWords.filter(([key]) => counts.before[key] > counts.after[key]).map(([key, forms]) => counted(counts.before[key] - counts.after[key], forms));
    return [
      `${past ? text("The library now has", "Теперь в библиотеке") : text("The library will have", "В библиотеке останется")}: ${kept}.`,
      removed.length ? `${past ? text("Removed", "Удалено") : text("Removes what the file does not have", "Удалится то, чего нет в файле")}: ${removed.join(", ")}.` : past ? text("Nothing was removed.", "Ничего не удалено.") : text("Nothing is removed.", "Ничего не удалится."),
    ];
  }

  function problem(error: unknown) {
    console.error("Cannot open the library file", error);
    const reason = error instanceof LibraryFileError ? error.problem : "";
    const mib = Math.round(limit / 1048576);
    if (reason === "size") return text(`The file is larger than ${mib} MiB, the limit on this device. Choose a smaller library file, for example shravanam-data-2026-12-20.json, or open this one on a computer.`, `Файл больше ${mib} МиБ, предела на этом устройстве. Выберите файл библиотеки поменьше, например shravanam-data-2026-12-20.json, или откройте этот на компьютере.`);
    if (reason === "memory") return text("The device does not have enough free memory to open this file. Close other apps and try again, or open the file on a computer.", "Не хватает свободной памяти, чтобы открыть этот файл. Закройте другие приложения и повторите, или откройте файл на компьютере.");
    if (reason === "unknown") return text("This file is not a Shravanam library. Choose an archive (.json), library.json of an earlier version, shravanam.db or a file from the sync folder, for example sync/phone.db.", "Это не файл библиотеки Shravanam. Выберите архив (.json), library.json прежней версии, shravanam.db или файл из папки обмена, например sync/phone.db.");
    if (reason === "damaged") return text("The file is damaged or was changed. Choose another copy of the library.", "Файл повреждён или изменён. Выберите другую копию библиотеки.");
    if (reason === "newer") return text("A newer version of Shravanam made this file. Update the app and open the file again.", "Этот файл сделан более новой версией Shravanam. Обновите приложение и откройте файл снова.");
    if (reason === "encrypted") return text("This file is encrypted with the folder password. This window cannot open encrypted files yet. Choose a plain copy, for example an exported archive.", "Файл зашифрован паролем папки. Это окно пока не открывает зашифрованные файлы. Выберите обычную копию, например экспортированный архив.");
    return text("Cannot read the file. Choose it again. If this happens again, copy the report with the Copy button.", "Не удалось прочитать файл. Выберите его снова. Если ошибка повторится, скопируйте отчёт кнопкой «Копировать».");
  }
  const readerFailure = (error: unknown) => { console.error("Cannot load the database reader", error); return text("Cannot start the reader of library files. Restart the app and try again.", "Не удалось запустить чтение файлов библиотеки. Перезапустите приложение и повторите."); };
  /** Makes a copy, checks that it opens with all its records and only then gives it to the person as a file. */
  async function saveCopy() {
    if (!copy) return;
    busy = true; busyAction = "copy"; failure = "";
    try {
      const bytes = await copy();
      let reader: OpenDatabase;
      try { reader = await libraryFileReader(); } catch (error) { failure = readerFailure(error); return; }
      let view: LibraryFileView;
      try { view = await checkLibraryCopy(bytes, reader); } catch (error) { console.error("The library copy did not pass its check", error); failure = text("The copy did not pass its check, so it was not saved. Try again. If this happens again, copy the report with the Copy button.", "Копия не прошла проверку, поэтому не сохранена. Повторите. Если ошибка повторится, скопируйте отчёт кнопкой «Копировать»."); return; }
      if (save) { if (!await save(bytes, libraryCopyName(Date.now()))) return; }
      else {
        const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: "application/vnd.sqlite3" }));
        const link = document.createElement("a");
        link.href = url; link.download = libraryCopyName(Date.now());
        document.body.append(link); link.click(); link.remove();
        setTimeout(() => URL.revokeObjectURL(url), 60000);
      }
      const recordings = libraryCounts(view.library).media ?? 0;
      onsaved?.(text(`Copy saved: ${counted(recordings, words("recordings"))}. Covers and subtitles are not in it.`, `Копия сохранена: ${counted(recordings, words("recordings"))}. Обложек и субтитров в ней нет.`));
    } catch (error) { failure = copyFailure(error); }
    finally { busy = false; busyAction = ""; }
  }
  /** Reads the file and makes its snapshot at once, so the numbers here are the numbers of a merge. */
  async function open(file?: File) {
    if (!file) return;
    busy = true; busyAction = "open"; failure = "";
    try {
      if (file.size > limit) throw new LibraryFileError("size");
      let bytes: Uint8Array;
      try { bytes = new Uint8Array(await file.arrayBuffer()); } catch (error) { throw memoryShortage(error) ? new LibraryFileError("memory", error) : error; }
      let reader: OpenDatabase, empty: Awaited<ReturnType<typeof snapshotDatabase>>;
      try { [reader, empty] = await Promise.all([libraryFileReader(), snapshotDatabase()]); } catch (error) { failure = readerFailure(error); return; }
      const { snapshot, view, skipped, marksLeft } = await librarySnapshot(bytes, reader, empty, limit);
      const counts = snapshotCounts(snapshot, reader);
      name = file.name; query = ""; details = false; shownKind = "media"; plan = null; done = null;
      prepared = { snapshot, skipped, marksLeft, counts }; opened = view;
    } catch (error) { failure = problem(error); }
    finally { busy = false; busyAction = ""; input.value = ""; }
    // The Restore button of the settings row opens the file at its restore step.
    if (restoreAfterOpen && opened) await prepareRestore();
    restoreAfterOpen = false;
  }
  function close() { if (busy) return; opened = null; prepared = null; name = ""; query = ""; plan = null; done = null; failure = ""; }
  /** Counts what a merge changes. Nothing changes yet. */
  async function prepareJoin(revive = false) {
    if (!join || !prepared) return;
    busy = true; busyAction = "check"; failure = "";
    try { const result = await join(prepared.snapshot, { revive, check: true }); plan = { revive, changed: result.changed, counts: result.counts }; details = false; }
    catch (error) { failure = copyFailure(error); }
    finally { busy = false; busyAction = ""; }
  }
  /** Counts what a restore from the file changes. Nothing changes yet. The choice of devices and settings stays when the person goes back to it. */
  async function prepareRestore(choice = { everywhere: false, settings: false }) {
    if (!join || !prepared) return;
    busy = true; busyAction = "check"; failure = "";
    try { const result = await join(prepared.snapshot, { revive: false, check: true, replace: { everywhere: choice.everywhere, settings: null } }); plan = { revive: false, changed: true, counts: result.counts, replace: choice }; details = false; }
    catch (error) { failure = copyFailure(error); }
    finally { busy = false; busyAction = ""; }
  }
  const options = (selected: NonNullable<typeof plan>, check: boolean): JoinFileOptions => selected.replace ? { revive: false, check, replace: { everywhere: selected.replace.everywhere, settings: selected.replace.settings ? fileSettings : null } } : { revive: selected.revive, check };
  async function applyJoin() {
    if (!join || !plan || !prepared) return;
    const selected = plan;
    busy = true; busyAction = "join"; failure = "";
    try {
      const { changed, counts } = await join(prepared.snapshot, options(selected, false));
      busy = false;
      if (!changed) { close(); onsaved?.(text("Nothing to merge: the library already has all of this file.", "Объединять нечего: в библиотеке уже есть всё из этого файла.")); return; }
      plan = null; done = { counts, ...(selected.replace ? { replace: { everywhere: selected.replace.everywhere } } : {}) }; details = false;
      if (!selected.replace) onsaved?.(text("File merged into the library.", "Файл объединён с библиотекой."));
      else onsaved?.(selected.replace.everywhere ? text("Library restored from the file. Other devices get it at the next exchange.", "Библиотека восстановлена из файла. Другие устройства получат её при следующем обмене.") : text("Library restored from the file on this device. If a sync folder is chosen, the exchange is on pause until you resume it in Settings, Library and sync.", "Библиотека восстановлена из файла на этом устройстве. Если выбрана папка обмена, обмен на паузе, пока вы не возобновите его в Настройках, «Библиотека и обмен»."));
    } catch (error) { failure = copyFailure(error); }
    finally { busy = false; busyAction = ""; }
  }
  const detailsLabel = $derived(details ? text("Hide details", "Скрыть подробности") : text("Show details", "Показать подробности"));
</script>

<div class="file-actions" role="group" aria-label={text("Library file", "Файл библиотеки")}>
    {#if copy}<BusyButton busy={busyAction === "copy"} label={text("Saving copy…", "Сохранение копии…")}><UiButton size="medium" label={text("Save a checked copy of the library as a file", "Сохранить проверенную копию библиотеки в файл")} text={text("Save", "Сохранить")} path={iconPaths.download} disabled={disabled || busy} onclick={saveCopy} /></BusyButton>{/if}
    <BusyButton busy={busyAction === "open" && !restoreAfterOpen} label={text("Reading file…", "Чтение файла…")}><UiButton size="medium" label={text("Open a library file to look at it or merge it", "Открыть файл библиотеки, чтобы посмотреть или объединить")} text={text("Open", "Открыть")} path={iconPaths.folderOpen} disabled={disabled || busy} onclick={() => { restoreAfterOpen = false; input.click(); }} /></BusyButton>
    {#if join}<BusyButton busy={busyAction === "open" && restoreAfterOpen} label={text("Reading file…", "Чтение файла…")}><UiButton size="medium" label={text("Restore from file: choose a library file and make the library the same, with a copy of the current one first", "Восстановить из файла: выбрать файл библиотеки и сделать библиотеку такой же, сначала сохранив копию текущей")} text={text("Restore…", "Восстановить…")} path={iconPaths.restore} disabled={disabled || busy} onclick={() => { restoreAfterOpen = true; input.click(); }} /></BusyButton>{/if}
</div>
<input bind:this={input} type="file" hidden onchange={() => void open(input.files?.[0])} />
{#if failure && !opened}<ErrorNotice message={failure} />{/if}

{#if opened && prepared}
<UiModalDialog title={done ? (done.replace ? text("Restored", "Восстановлено") : text("Merged", "Объединено")) : plan ? (plan.replace ? text("Restore from file", "Восстановление из файла") : text("Merge", "Объединение")) : text(...formats[opened.format])} layoutKey="library-file-sheet" portraitHeight={0.85} onclose={close}>
  <div class="viewer">
    {#if done?.replace}
      <ul class="lines">{#each restoreLines(done.counts, true) as line (line)}<li>{line}</li>{/each}</ul>
      <p class="muted">{done.replace.everywhere ? text("Other devices get the same library at the next exchange.", "Другие устройства получат такую же библиотеку при следующем обмене.") : text("If a sync folder is chosen, the exchange with it is on pause. Resume it in Settings, Library and sync.", "Если выбрана папка обмена, обмен с ней на паузе. Возобновите его в Настройках, «Библиотека и обмен».")}</p>
      <p class="muted">{text("The library before the restore is kept as a copy.", "Библиотека до восстановления сохранена как копия.")}</p>
    {:else if done}
      <ul class="lines">{#each changes(done.counts, true) as line (line)}<li>{line}</li>{/each}</ul>
      <p class="muted">{text("The library before the merge is kept as a copy. Covers, subtitles and settings of the file were not merged.", "Библиотека до объединения сохранена как копия. Обложки, субтитры и настройки файла не объединялись.")}</p>
    {:else if plan?.replace}
      {@const choice = plan.replace}
      <ul class="lines">{#each restoreLines(plan.counts, false) as line (line)}<li>{line}</li>{/each}</ul>
      <SegmentedControl label={text("Where to restore", "Где восстановить")} value={choice.everywhere} disabled={busy} options={[{ value: false, label: text("Only on this device", "Только на этом устройстве") }, { value: true, label: text("On all devices", "На всех устройствах") }]} onchange={value => { if (value !== choice.everywhere) void prepareRestore({ ...choice, everywhere: value }); }} />
      <p class="muted">{choice.everywhere ? text("Other devices get the same library at the next exchange: what the file does not have is removed there too.", "Другие устройства получат такую же библиотеку при следующем обмене: то, чего нет в файле, удалится и там.") : text("The exchange with the sync folder goes on pause, so other devices do not bring old records back. Resume it later in Settings, Library and sync.", "Обмен с папкой обмена встанет на паузу, чтобы другие устройства не вернули старые записи. Возобновить его можно в Настройках, «Библиотека и обмен».")}</p>
      <UiCheckboxButton compact label={fileSettings ? text("Take settings from the file too: speed and seek steps", "Взять и настройки из файла: скорость и шаги перемотки") : text("Take settings from the file too (this file has no settings)", "Взять и настройки из файла (в этом файле настроек нет)")} checked={choice.settings && !!fileSettings} disabled={busy || !fileSettings} onchange={checked => { plan = { ...plan!, replace: { ...choice, settings: checked } }; }} />
      <p class="muted">{text("Before the restore the current library is saved as a copy, so you can return to it.", "Перед восстановлением текущая библиотека сохранится как копия, и к ней можно будет вернуться.")}</p>
    {:else if plan}
      {#if plan.changed}<ul class="lines">{#each changes(plan.counts, false) as line (line)}<li>{line}</li>{/each}</ul>
      {:else}<p>{text("Your library already has everything from this file. Nothing changes.", "В библиотеке уже есть всё из этого файла. Ничего не изменится.")}</p>{/if}
      {#if plan.counts.tally.removedHere || plan.revive}<UiCheckboxButton compact label={text(`Bring back what was removed here (${plan.counts.tally.removedHere})`, `Вернуть удалённое здесь (${plan.counts.tally.removedHere})`)} checked={plan.revive} disabled={busy} onchange={checked => void prepareJoin(checked)} />{/if}
      {#if plan.changed}<p class="muted">{text("Before the merge the current library is saved as a copy, so you can undo the merge.", "Перед объединением текущая библиотека сохранится как копия, и объединение можно будет отменить.")}</p>{/if}
      <div class="toggle"><UiButton size="medium" label={detailsLabel} text={text("Details", "Подробнее")} path={details ? iconPaths.collapse : iconPaths.expand} onclick={() => { details = !details; }} /></div>
      {#if details}
        <div class="table" role="table" aria-label={text("Numbers before and after the merge", "Числа до и после объединения")}>
          <div class="row head" role="row"><span role="columnheader"></span><span role="columnheader">{text("Now", "Сейчас")}</span><span role="columnheader">{text("After", "После")}</span></div>
          {#each tableWords.filter(([key]) => plan!.counts.before[key] !== plan!.counts.after[key]) as [key, forms] (key)}<div class="row" role="row"><span role="cell">{caption(forms)}</span><span role="cell">{plan.counts.before[key]}</span><span role="cell">{plan.counts.after[key]}</span></div>{/each}
        </div>
        {#if plan.counts.tally.conflicts}<p class="muted">{text(`Records that differ in the file and here: ${plan.counts.tally.conflicts}. For each one the later change wins.`, `Записей, которые отличаются в файле и здесь: ${plan.counts.tally.conflicts}. В каждой побеждает более позднее изменение.`)}</p>{/if}
        {#if prepared.marksLeft}<p class="muted">{text(`Marks of removed records that do not say which record they removed: ${prepared.marksLeft}. They remove nothing.`, `Отметок удаления, по которым не понять, что удалено: ${prepared.marksLeft}. Они ничего не удаляют.`)}</p>{/if}
        {#if prepared.skipped}<p class="muted">{text(`Records of the file that the library has no place for: ${prepared.skipped}. They are not merged.`, `Записей файла, для которых в библиотеке нет места: ${prepared.skipped}. Они не объединяются.`)}</p>{/if}
        <p class="muted">{text("Covers, subtitles and settings of the file are not merged.", "Обложки, субтитры и настройки файла не объединяются.")}</p>
      {/if}
    {:else}
      <p class="muted file">{opened.latest !== null ? `${text("Changed", "Изменён")} ${date(opened.latest)} · ` : ""}{name}</p>
      {#if rows.length}<div class="numbers">{#each mainKinds as key (key)}<span>{counted(prepared.counts[key], words(key))}</span>{/each}<UiButton size="medium" label={detailsLabel} path={details ? iconPaths.collapse : iconPaths.expand} active={details} onclick={() => { details = !details; }} /></div>{/if}
      {#if details && rows.length}
        <dl>
          {#each tableWords.filter(([key]) => !mainKinds.includes(key)) as [key, forms] (key)}<div><dt>{caption(forms)}</dt><dd>{prepared.counts[key]}</dd></div>{/each}
          {#each others as [key, count] (key)}<div><dt>{text(...otherKinds[key])}</dt><dd>{count}</dd></div>{/each}
          {#if opened.removed}<div><dt>{text("Records removed earlier", "Записей, удалённых раньше")}</dt><dd>{opened.removed}</dd></div>{/if}
        </dl>
      {/if}
      <ErrorNotice message={opened.incomplete ? text("The size of this database does not match its header. Its last changes can be in a file with -wal at the end of the name beside it. Copy both files, then open the database again.", "Размер базы не совпадает с её заголовком. Последние изменения могут быть в файле с -wal в конце имени рядом с ней. Скопируйте оба файла и откройте базу снова.") : ""} />
      <ErrorNotice message={opened.left ? text(`${opened.left} records of this file break a rule and are not shown.`, `Записей файла, которые нарушают правила и не показаны: ${opened.left}.`) : ""} />
      {#if rows.length}
        <div class="search">
          <UiTextInput type="search" bind:value={query} maxlength={300} aria-label={text("Search in the file", "Поиск в файле")} placeholder={text("Search in the file", "Поиск в файле")} />
          <UiSelect label={text("What to show", "Что показать")} value={shownKind} onchange={event => { shownKind = event.currentTarget.value; }}>
            {#each presentKinds as [kind, english, translation] (kind)}<option value={kind}>{text(english, translation)}</option>{/each}
            <option value="all">{text("All", "Все")}</option>
          </UiSelect>
        </div>
        <ul class="rows" data-dialog-scroll>
          {#each found.slice(0, shownRows) as row (row.id)}{@const [first, second] = rowLines(row)}<li><span class="title">{first}</span>{#if second}<span class="muted">{second}</span>{/if}</li>{/each}
          {#if !found.length}<li class="empty muted">{text("Nothing found.", "Ничего не найдено.")}</li>{/if}
          {#if found.length > shownRows}<li class="empty muted">{text(`Shown ${shownRows} of ${found.length}. Search to find the others.`, `Показано ${shownRows} из ${found.length}. Остальные найдите поиском.`)}</li>{/if}
        </ul>
      {:else}<p class="muted">{text("The file has no records.", "В файле нет записей.")}</p>{/if}
    {/if}
    {#if failure}<ErrorNotice message={failure} />{/if}
  </div>
  {#snippet actions()}
    {#if done}
      <!-- One button returns to the copy made before the change. -->
      {#if undo}<UiButton size="medium" label={text("Return the library from before this change", "Вернуть библиотеку, какой она была до этого изменения")} text={done.replace ? text("Undo restore", "Отменить восстановление") : text("Undo merge", "Отменить объединение")} path={iconPaths.undo} disabled={busy} onclick={() => { const restore = undo; close(); restore?.(); }} />{/if}
    {:else if plan}
      <UiButton size="medium" label={text("Back to the file", "Назад к файлу")} text={text("Back", "Назад")} disabled={busy} onclick={() => { plan = null; details = false; }} />
      {#if plan.replace}<BusyButton busy={busyAction === "join"} label={text("Restoring…", "Восстановление…")}><UiButton size="medium" label={text("Make the library the same as the file", "Сделать библиотеку такой же, как файл")} text={text("Restore", "Восстановить")} tone="primary" path={iconPaths.restore} disabled={disabled || busy} onclick={applyJoin} /></BusyButton>
      {:else}<BusyButton busy={busyAction === "join"} label={text("Merging…", "Объединение…")}><UiButton size="medium" label={text("Merge the file into the library", "Объединить файл с библиотекой")} text={text("Merge", "Объединить")} tone="primary" path={iconPaths.merge} disabled={disabled || busy || !plan.changed} onclick={applyJoin} /></BusyButton>{/if}
    {:else if join && rows.length}
      <BusyButton busy={busyAction === "check" && restoring} label={text("Counting…", "Подсчёт…")}><UiButton size="medium" label={text("Make the library the same as this file, with a copy of the current one first", "Сделать библиотеку такой же, как этот файл, сначала сохранив копию текущей")} text={text("Restore…", "Восстановить…")} path={iconPaths.restore} disabled={disabled || busy} onclick={() => { restoring = true; void prepareRestore(); }} /></BusyButton>
      <BusyButton busy={busyAction === "check" && !restoring} label={text("Counting…", "Подсчёт…")}><UiButton size="medium" label={text("See what a merge of this file into the library changes", "Посмотреть, что изменит объединение этого файла с библиотекой")} text={text("Merge…", "Объединить…")} tone="primary" path={iconPaths.merge} disabled={disabled || busy} onclick={() => { restoring = false; void prepareJoin(); }} /></BusyButton>
    {/if}
  {/snippet}
</UiModalDialog>
{/if}

<style>
  .file-actions { display: flex; align-items: center; flex-wrap: wrap; gap: var(--app-space-1) var(--app-space-2); padding-block: var(--app-space-1); }
  .file-actions :global(.ui-button) { max-width: 100%; min-height: 26px; height: auto; white-space: normal; }
  .viewer { display: flex; flex-direction: column; gap: var(--app-space-2); min-width: 0; max-height: 100%; min-height: 0; font-size: var(--ui-font-normal); }
  p { margin: 0; line-height: 1.45; }
  .muted { color: var(--karatala-color-muted); }
  .file { font-size: var(--ui-font-small); overflow-wrap: anywhere; }
  .numbers { display: flex; flex-wrap: wrap; align-items: center; gap: var(--app-space-half) var(--app-space-3); font-weight: 600; line-height: 1.35; }
  .numbers :global(.ui-button) { height: auto; min-height: var(--karatala-control-small); font-weight: normal; }
  .lines { display: grid; gap: var(--app-space-1); margin: 0; padding: 0; list-style: none; line-height: 1.45; }
  .toggle { display: flex; }
  .toggle :global(.ui-button) { height: auto; min-height: var(--karatala-control-small); }
  dl { display: grid; gap: var(--app-space-half); margin: 0; }
  dl div { display: flex; justify-content: space-between; gap: var(--app-space-3); }
  dt { min-width: 0; color: var(--karatala-color-muted); }
  dd { margin: 0; flex: none; }
  .table { display: grid; gap: var(--app-space-half); }
  .table .row { display: grid; grid-template-columns: minmax(0, 1fr) 4.5em 4.5em; gap: var(--app-space-2); }
  .table .row span:not(:first-child) { text-align: right; }
  .table .head { color: var(--karatala-color-muted); }
  /* The search stays at the top while the window content scrolls. */
  .search { display: grid; grid-template-columns: minmax(0, 1fr) minmax(7em, max-content); gap: var(--app-space-2); align-items: center; }
  .rows { display: grid; align-content: start; gap: var(--app-space-1); min-height: 0; margin: 0; padding: 0; overflow: auto; list-style: none; }
  .rows li { display: grid; gap: 1px; min-width: 0; padding: var(--app-space-1) var(--app-space-2); border-radius: var(--app-radius-control); background: var(--karatala-color-surface); }
  .rows li span { min-width: 0; overflow-wrap: anywhere; }
  .rows .empty { background: none; }
  .rows .muted { font-size: var(--ui-font-small); }
</style>
