<script lang="ts">
  import { formatDateTime } from "@karatala/karatala-ts/date-format";
  import UiModalDialog from "@karatala/ui-rachana/UiModalDialog.svelte";
  import UiTextInput from "@karatala/ui-rachana/UiTextInput.svelte";
  import UiCheckboxButton from "@karatala/ui-rachana/UiCheckboxButton.svelte";
  import UiButton from "@karatala/ui/UiButton.svelte";
  import BusyButton from "./BusyButton.svelte";
  import ErrorNotice from "./ErrorNotice.svelte";
  import { dateFormat } from "./date-format";
  import { iconPaths } from "./icon-paths";
  import { localization } from "./localization";
  import { libraryFileReader, snapshotDatabase } from "./library-file-reader";
  import { checkLibraryCopy, findRows, inspectLibraryFile, libraryCopyName, libraryCounts, librarySnapshot, libraryRows, LibraryFileError, maxLibraryFileBytes, memoryShortage, type LibraryFileView, type OpenDatabase } from "./data/library-file";
  import type { JoinCounts, TableCounts } from "./data/db/join-file";

  /** One window that opens a library file from any folder only to look at it. Nothing changes in the current library. */
  /** `copy` gives the snapshot of the current library; without it the row has no Save copy button. `save` gives a checked copy to the person (Android); without it the page downloads it. */
  /** `join` joins a file in the form of a snapshot into the current library; with `check` it only counts. Without it the window has no Join button. */
  type Join = (file: Uint8Array, options: { revive: boolean; check: boolean }) => Promise<{ changed: boolean; counts: JoinCounts }>;
  let { disabled = false, limit = maxLibraryFileBytes, copy, save, copyFailure = () => "", join, onsaved }: { disabled?: boolean; limit?: number; copy?: () => Promise<Uint8Array>; save?: (bytes: Uint8Array, filename: string) => Promise<boolean>; copyFailure?: (error: unknown) => string; join?: Join; onsaved?: (message: string) => void } = $props();
  const russian = $derived($localization.language === "ru");
  const text = (english: string, translation: string) => russian ? translation : english;
  const date = (value: number) => formatDateTime(value, $dateFormat, russian ? "ru" : "en");
  const shownRows = 200;
  let input: HTMLInputElement;
  let busy = $state(false);
  let failure = $state("");
  let name = $state("");
  let query = $state("");
  let opened = $state.raw<LibraryFileView | null>(null);
  const rows = $derived(opened ? libraryRows(opened.library) : []);
  const found = $derived(findRows(rows, query));
  const counts = $derived(opened ? Object.entries(libraryCounts(opened.library)) : []);
  let busyAction = $state("");
  /** The opened file, kept for a join. */
  let fileBytes: Uint8Array | null = null;
  /** A join that the person sees before it is applied: the numbers come from a check that changed nothing. */
  let plan = $state.raw<{ snapshot: Uint8Array; skipped: number; marksLeft: number; revive: boolean; changed: boolean; counts: JoinCounts } | null>(null);
  const tableKinds: [keyof TableCounts, string, string][] = [["recordings", "Recordings", "Записи"], ["positions", "Positions", "Позиции"], ["listened", "Listened", "Прослушанные"], ["bookmarks", "Bookmarks", "Закладки"], ["notes", "Notes", "Заметки"], ["chapters", "Chapters", "Главы"], ["playlists", "Playlists", "Плейлисты"], ["sources", "Sources", "Источники"]];

  const formats: Record<LibraryFileView["format"], [string, string]> = {
    archive: ["Library archive", "Архив библиотеки"],
    earlier: ["Library of an earlier version (library.json)", "Библиотека прежней версии (library.json)"],
    database: ["Library database (shravanam.db)", "База библиотеки (shravanam.db)"],
    snapshot: ["Copy from a sync folder (sync/*.db)", "Копия из папки обмена (sync/*.db)"],
  };
  const kinds: Record<string, [string, string]> = {
    media: ["Recordings", "Записи"], source: ["Sources", "Источники"], playlist: ["Playlists", "Плейлисты"], progress: ["Positions", "Позиции"],
    bookmark: ["Bookmarks", "Закладки"], note: ["Notes", "Заметки"], chapter: ["Chapters", "Главы"], history: ["Listening history", "История прослушивания"],
    image: ["Covers", "Обложки"], "audio-effects": ["Audio effects", "Звуковые эффекты"], "recording-state": ["Trash and listened marks", "Корзина и отметки"],
    "youtube-materials": ["Downloaded materials", "Загруженные материалы"], "text:description": ["Descriptions", "Описания"], "text:comment": ["Comments", "Комментарии"],
    "text:subtitle": ["Subtitles", "Субтитры"], "text:transcript": ["Transcripts", "Расшифровки"],
  };
  const label = (key: string) => { const value = kinds[key]; return value ? text(value[0], value[1]) : key; };
  const clock = (value: string) => { const seconds = Math.max(0, Math.floor(Number(value))); const hours = Math.floor(seconds / 3600), minutes = Math.floor(seconds / 60) % 60, rest = String(seconds % 60).padStart(2, "0"); return hours ? `${hours}:${String(minutes).padStart(2, "0")}:${rest}` : `${minutes}:${rest}`; };
  const timed = new Set(["progress", "bookmark", "chapter", "note"]);
  const detail = (kind: string, value: string) => kind === "playlist" ? `${value} ${text("recordings", "записей")}` : timed.has(kind) && value !== "" && Number.isFinite(Number(value)) ? clock(value) : value;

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
      onsaved?.(text(`Copy prepared: ${recordings} recordings. Covers and subtitles are not in it.`, `Копия подготовлена: записей ${recordings}. Обложек и субтитров в ней нет.`));
    } catch (error) { failure = copyFailure(error); }
    finally { busy = false; busyAction = ""; }
  }
  async function open(file?: File) {
    if (!file) return;
    busy = true; busyAction = "open"; failure = "";
    try {
      if (file.size > limit) throw new LibraryFileError("size");
      let bytes: Uint8Array;
      try { bytes = new Uint8Array(await file.arrayBuffer()); } catch (error) { throw memoryShortage(error) ? new LibraryFileError("memory", error) : error; }
      let reader: OpenDatabase;
      try { reader = await libraryFileReader(); } catch (error) { failure = readerFailure(error); return; }
      const view = await inspectLibraryFile(bytes, reader, limit);
      name = file.name; query = ""; opened = view; fileBytes = bytes;
    } catch (error) { failure = problem(error); }
    finally { busy = false; busyAction = ""; input.value = ""; }
  }
  function close() { if (busy) return; opened = null; name = ""; query = ""; fileBytes = null; plan = null; failure = ""; }
  /** Converts the file to a snapshot and counts what a join would change. Nothing changes yet. */
  async function prepareJoin(revive = false) {
    if (!join || !fileBytes) return;
    busy = true; busyAction = "check"; failure = "";
    try {
      let snapshot = plan?.snapshot, skipped = plan?.skipped ?? 0, marksLeft = plan?.marksLeft ?? 0;
      if (!snapshot) {
        let reader: OpenDatabase, empty: Awaited<ReturnType<typeof snapshotDatabase>>;
        try { [reader, empty] = await Promise.all([libraryFileReader(), snapshotDatabase()]); } catch (error) { failure = readerFailure(error); return; }
        try { ({ snapshot, skipped, marksLeft } = await librarySnapshot(fileBytes, reader, empty, limit)); } catch (error) { failure = problem(error); return; }
      }
      const result = await join(snapshot, { revive, check: true });
      plan = { snapshot, skipped, marksLeft, revive, changed: result.changed, counts: result.counts };
    } catch (error) { failure = copyFailure(error); }
    finally { busy = false; busyAction = ""; }
  }
  async function applyJoin() {
    if (!join || !plan) return;
    const selected = plan;
    busy = true; busyAction = "join"; failure = "";
    try {
      const { changed, counts } = await join(selected.snapshot, { revive: selected.revive, check: false });
      busy = false; close();
      onsaved?.(changed ? text(`File joined: recordings ${counts.before.recordings} → ${counts.after.recordings}. "Restore pre-change copy" takes the library back.`, `Файл объединён: записей ${counts.before.recordings} → ${counts.after.recordings}. «Восстановить копию до изменений» вернёт прежнюю библиотеку.`) : text("Nothing to join: the library already has all of this file.", "Объединять нечего: в библиотеке уже есть всё из этого файла."));
    } catch (error) { failure = copyFailure(error); }
    finally { busy = false; busyAction = ""; }
  }
</script>

<div class="setting-row wide">
  <span>{text("Library file", "Файл библиотеки")}</span>
  <div class="actions">
    {#if copy}<BusyButton busy={busyAction === "copy"} label={text("Saving copy…", "Сохранение копии…")}><UiButton label={text("Save a checked copy of the library as a file", "Сохранить проверенную копию библиотеки в файл")} text={text("Save copy", "Сохранить копию")} path={iconPaths.download} disabled={disabled || busy} onclick={saveCopy} /></BusyButton>{/if}
    <BusyButton busy={busyAction === "open"} label={text("Reading file…", "Чтение файла…")}><UiButton label={text("Open a library file to look at it", "Открыть файл библиотеки для просмотра")} text={text("Open file", "Открыть файл")} path={iconPaths.folderOpen} disabled={disabled || busy} onclick={() => input.click()} /></BusyButton>
  </div>
</div>
<input bind:this={input} type="file" hidden onchange={() => void open(input.files?.[0])} />
{#if failure && !opened}<ErrorNotice message={failure} />{/if}

{#if opened}
<UiModalDialog title={name} layoutKey="library-file-viewer" onclose={close}>
  <p class="muted">{plan ? text("Nothing changed yet. These are the numbers of the join.", "Пока ничего не изменилось. Это числа объединения.") : text("Only for viewing. Nothing changes in your library.", "Только просмотр. В вашей библиотеке ничего не меняется.")}</p>
  {#if plan}
    <dl class="join">
      <dt></dt><dd class="muted">{text("Now", "Сейчас")}</dd><dd class="muted">{text("After", "После")}</dd>
      {#each tableKinds as [key, english, russianLabel] (key)}<dt>{text(english, russianLabel)}</dt><dd>{plan.counts.before[key]}</dd><dd>{plan.counts.after[key]}</dd>{/each}
    </dl>
    <p>{text("Different in the file and here", "Отличаются в файле и здесь")}: {plan.counts.tally.conflicts}. {text("The later change wins: from the file", "Побеждает более позднее изменение: из файла")} {plan.counts.tally.taken}, {text("kept here", "остаются здешние")} {plan.counts.tally.conflicts - plan.counts.tally.taken}.</p>
    {#if plan.counts.tally.removedByFile}<p>{text("Removed by the file because it removed them after their last change here", "Удаляются, потому что в файле их удалили позже последнего изменения здесь")}: {plan.counts.tally.removedByFile}.</p>{/if}
    {#if plan.counts.tally.removedHere || plan.revive}<UiCheckboxButton compact label={text(`Bring back what was removed here (${plan.counts.tally.removedHere})`, `Вернуть удалённое здесь (${plan.counts.tally.removedHere})`)} checked={plan.revive} disabled={busy} onchange={checked => void prepareJoin(checked)} />{/if}
    {#if plan.marksLeft}<p class="muted">{text(`Marks of removed records that do not name a record and remove nothing: ${plan.marksLeft}. What they removed is not in the file, so it does not come back.`, `Отметок удаления, по которым не понять запись, они ничего не удаляют: ${plan.marksLeft}. Удалённого по ним нет в файле, поэтому оно не вернётся.`)}</p>{/if}
    {#if plan.skipped}<p class="muted">{text(`Records of the file that have no place in the library and are not joined: ${plan.skipped}.`, `Записей файла, для которых нет места в библиотеке, они не объединяются: ${plan.skipped}.`)}</p>{/if}
    <p class="muted">{plan.changed ? text("Before the join the current library is kept as the recovery copy: \"Restore pre-change copy\" takes it back. Covers, subtitles and settings of the file are not joined.", "Перед объединением текущая библиотека сохраняется как копия для восстановления: «Восстановить копию до изменений» вернёт её. Обложки, субтитры и настройки файла не объединяются.") : text("The join changes nothing: the library already has all of this file.", "Объединение ничего не изменит: в библиотеке уже есть всё из этого файла.")}</p>
  {/if}
  <dl>
    <dt>{text("Format", "Формат")}</dt><dd>{text(...formats[opened.format])}</dd>
    {#if opened.latest !== null}<dt>{text("Latest change", "Последнее изменение")}</dt><dd>{date(opened.latest)}</dd>{/if}
    {#each counts as [key, count] (key)}<dt>{label(key)}</dt><dd>{count}</dd>{/each}
    {#if opened.removed}<dt>{text("Marks of removed records", "Отметки удалённых записей")}</dt><dd>{opened.removed}</dd>{/if}
  </dl>
  <ErrorNotice message={opened.incomplete ? text("The size of this database does not match its header. Its last changes can be in a file with -wal at the end of the name beside it. Copy both files, then open the database again.", "Размер базы не совпадает с её заголовком. Последние изменения могут быть в файле с -wal в конце имени рядом с ней. Скопируйте оба файла и откройте базу снова.") : ""} />
  {#if failure}<ErrorNotice message={failure} />{/if}
  <ErrorNotice message={opened.left ? text(`${opened.left} records of this file break a rule and are not shown.`, `Записей файла, которые нарушают правила и не показаны: ${opened.left}.`) : ""} />
  <UiTextInput type="search" bind:value={query} maxlength={300} aria-label={text("Search in the file", "Поиск в файле")} placeholder={text("Search in the file", "Поиск в файле")} />
  <ul>
    {#each found.slice(0, shownRows) as row (row.id)}
      <li><small>{label(row.kind === "text" ? `text:${row.title}` : row.kind)}</small><span class="title">{row.kind === "text" ? row.recording : row.title || row.recording}</span>{#if row.recording && row.kind !== "media" && row.kind !== "text" && row.title}<span class="muted">{row.recording}</span>{/if}{#if row.detail}<span class="muted">{detail(row.kind, row.detail)}</span>{/if}</li>
    {/each}
  </ul>
  {#if found.length > shownRows}<p class="muted">{text(`Shown ${shownRows} of ${found.length}. Search to find the others.`, `Показано ${shownRows} из ${found.length}. Остальные найдите поиском.`)}</p>{/if}
  {#snippet actions()}
    <UiButton label={text("Close", "Закрыть")} text={text("Close", "Закрыть")} disabled={busy} onclick={close} />
    {#if join && !plan}<BusyButton busy={busyAction === "check"} label={text("Counting…", "Подсчёт…")}><UiButton label={text("Count what a join of this file into the library changes", "Посчитать, что изменит объединение этого файла с библиотекой")} text={text("Join into library…", "Объединить с библиотекой…")} path={iconPaths.upload} disabled={disabled || busy} onclick={() => void prepareJoin()} /></BusyButton>{/if}
    {#if plan}<BusyButton busy={busyAction === "join"} label={text("Joining…", "Объединение…")}><UiButton label={text("Join the file into the library", "Объединить файл с библиотекой")} text={text("Join", "Объединить")} tone="primary" disabled={disabled || busy || !plan.changed} onclick={applyJoin} /></BusyButton>{/if}
  {/snippet}
</UiModalDialog>
{/if}

<style>
  .actions { display: flex; align-items: center; justify-content: flex-end; flex-wrap: wrap; gap: 4px 6px; }
  .actions :global(.ui-button) { max-width: 100%; min-height: 26px; height: auto; white-space: normal; }
  p { margin: 4px 0; font-size: var(--ui-font-normal); line-height: 1.45; }
  .muted, small { color: var(--karatala-color-muted); }
  small { font-size: var(--ui-font-small); text-transform: uppercase; }
  /* The end gap keeps the numbers clear of the scroll bar of the window. */
  dl { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, max-content); gap: 2px 12px; margin: 6px 0 10px; padding-inline-end: 12px; font-size: var(--ui-font-normal); }
  dt { min-width: 0; color: var(--karatala-color-muted); overflow-wrap: anywhere; }
  dd { margin: 0; text-align: right; overflow-wrap: anywhere; }
  dl.join { grid-template-columns: minmax(0, 1fr) minmax(0, max-content) minmax(0, max-content); }
  ul { display: grid; gap: 4px; margin: 8px 0 0; padding: 0; list-style: none; }
  li { display: grid; gap: 1px; min-width: 0; padding: 6px 8px; border-radius: 8px; background: var(--karatala-color-surface); }
  li span { min-width: 0; overflow-wrap: anywhere; }
  .title { font-size: var(--ui-font-normal); }
</style>
