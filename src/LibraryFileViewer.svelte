<script lang="ts">
  import { formatDateTime } from "@karatala/karatala-ts/date-format";
  import UiModalDialog from "@karatala/ui-rachana/UiModalDialog.svelte";
  import UiTextInput from "@karatala/ui-rachana/UiTextInput.svelte";
  import UiButton from "@karatala/ui/UiButton.svelte";
  import BusyButton from "./BusyButton.svelte";
  import ErrorNotice from "./ErrorNotice.svelte";
  import { dateFormat } from "./date-format";
  import { iconPaths } from "./icon-paths";
  import { localization } from "./localization";
  import { findRows, inspectLibraryFile, libraryCounts, libraryRows, LibraryFileError, maxLibraryFileBytes, memoryShortage, type LibraryFileView, type OpenDatabase } from "./data/library-file";

  /** One window that opens a library file from any folder only to look at it. Nothing changes in the current library. */
  let { disabled = false, limit = maxLibraryFileBytes }: { disabled?: boolean; limit?: number } = $props();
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
  let openDatabase: OpenDatabase | undefined;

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
  async function database(): Promise<OpenDatabase> {
    if (openDatabase) return openDatabase;
    const { loadBrowserSqlite } = await import("./data/browser-database");
    const sqlite = await loadBrowserSqlite();
    openDatabase = source => source ? sqlite.openSnapshot(source) : sqlite.open(null);
    return openDatabase;
  }
  async function open(file?: File) {
    if (!file) return;
    busy = true; failure = "";
    try {
      if (file.size > limit) throw new LibraryFileError("size");
      let bytes: Uint8Array;
      try { bytes = new Uint8Array(await file.arrayBuffer()); } catch (error) { throw memoryShortage(error) ? new LibraryFileError("memory", error) : error; }
      let reader: OpenDatabase;
      try { reader = await database(); } catch (error) { console.error("Cannot load the database reader", error); failure = text("Cannot start the reader of library files. Restart the app and open the file again.", "Не удалось запустить чтение файлов библиотеки. Перезапустите приложение и откройте файл снова."); return; }
      const view = await inspectLibraryFile(bytes, reader, limit);
      name = file.name; query = ""; opened = view;
    } catch (error) { failure = problem(error); }
    finally { busy = false; input.value = ""; }
  }
  function close() { opened = null; name = ""; query = ""; }
</script>

<div class="setting-row wide">
  <span>{text("Library file", "Файл библиотеки")}</span>
  <div class="actions">
    <BusyButton busy={busy} label={text("Reading file…", "Чтение файла…")}><UiButton label={text("Open a library file to look at it", "Открыть файл библиотеки для просмотра")} text={text("Open file", "Открыть файл")} path={iconPaths.folderOpen} disabled={disabled || busy} onclick={() => input.click()} /></BusyButton>
  </div>
</div>
<input bind:this={input} type="file" hidden onchange={() => void open(input.files?.[0])} />
{#if failure && !opened}<ErrorNotice message={failure} />{/if}

{#if opened}
<UiModalDialog title={name} layoutKey="library-file-viewer" onclose={close}>
  <p class="muted">{text("Only for viewing. Nothing changes in your library.", "Только просмотр. В вашей библиотеке ничего не меняется.")}</p>
  <dl>
    <dt>{text("Format", "Формат")}</dt><dd>{text(...formats[opened.format])}</dd>
    {#if opened.latest !== null}<dt>{text("Latest change", "Последнее изменение")}</dt><dd>{date(opened.latest)}</dd>{/if}
    {#each counts as [key, count] (key)}<dt>{label(key)}</dt><dd>{count}</dd>{/each}
    {#if opened.removed}<dt>{text("Marks of removed records", "Отметки удалённых записей")}</dt><dd>{opened.removed}</dd>{/if}
  </dl>
  <ErrorNotice message={opened.incomplete ? text("The size of this database does not match its header. Its last changes can be in a file with -wal at the end of the name beside it. Copy both files, then open the database again.", "Размер базы не совпадает с её заголовком. Последние изменения могут быть в файле с -wal в конце имени рядом с ней. Скопируйте оба файла и откройте базу снова.") : ""} />
  <ErrorNotice message={opened.left ? text(`${opened.left} records of this file break a rule and are not shown.`, `Записей файла, которые нарушают правила и не показаны: ${opened.left}.`) : ""} />
  <UiTextInput type="search" bind:value={query} maxlength={300} aria-label={text("Search in the file", "Поиск в файле")} placeholder={text("Search in the file", "Поиск в файле")} />
  <ul>
    {#each found.slice(0, shownRows) as row (row.id)}
      <li><small>{label(row.kind === "text" ? `text:${row.title}` : row.kind)}</small><span class="title">{row.kind === "text" ? row.recording : row.title || row.recording}</span>{#if row.recording && row.kind !== "media" && row.kind !== "text" && row.title}<span class="muted">{row.recording}</span>{/if}{#if row.detail}<span class="muted">{detail(row.kind, row.detail)}</span>{/if}</li>
    {/each}
  </ul>
  {#if found.length > shownRows}<p class="muted">{text(`Shown ${shownRows} of ${found.length}. Search to find the others.`, `Показано ${shownRows} из ${found.length}. Остальные найдите поиском.`)}</p>{/if}
  {#snippet actions()}<UiButton label={text("Close", "Закрыть")} text={text("Close", "Закрыть")} onclick={close} />{/snippet}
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
  ul { display: grid; gap: 4px; margin: 8px 0 0; padding: 0; list-style: none; }
  li { display: grid; gap: 1px; min-width: 0; padding: 6px 8px; border-radius: 8px; background: var(--karatala-color-surface); }
  li span { min-width: 0; overflow-wrap: anywhere; }
  .title { font-size: var(--ui-font-normal); }
</style>
