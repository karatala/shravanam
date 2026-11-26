<script lang="ts">
  import Icon from "./Icon.svelte";
  import SegmentedControl from "./SegmentedControl.svelte";
  import { tick } from "svelte";
  import type { Library, LibraryRecord, Values } from "./data/model";
  import { primaryRecords, groupedHistory, matchingFilePositions, type LibraryCommand } from "./library";
  import { validSubtitleLanguage, youtubeCommentRecord, type YouTubeComment } from "./youtube-library";
  import { requestLibrary } from "./library-client";
  import { formatTime } from "./playback";
  import { releasePointerFocus } from "@karatala/dom-input";
  import { parseSubtitles, parseTime, TimedTextError, timedTextError } from "./timed-text";

  let { library, currentMediaId, time, duration, loading, oncommand, onseek, onplay, onrefresh, focusedRecordId = null }: {
    library: Library;
    currentMediaId: string | null;
    time: number;
    duration: number;
    loading: boolean;
    oncommand: (command: LibraryCommand) => Promise<unknown>;
    onseek: (time: number) => Promise<unknown> | void;
    onplay: (mediaId: string, playlistId?: string, time?: number) => Promise<unknown> | void;
    onrefresh?: () => Promise<unknown> | void;
    focusedRecordId?: string | null;
  } = $props();
  const russian = document.documentElement.lang === "ru";
  const text = (english: string, translation: string) => russian ? translation : english;
  let busy = $state(false);
  let failure = $state("");
  let view = $state("description");
  let editing = $state(false);
  let textDraft = $state("");
  let textEditId = $state<string | undefined>();
  let textTargetId = $state<string | null>(null);
  let bookmarkDrafts = $state<Record<string, string>>({});
  let commentMediaId = $state<string | null>(null);
  let commentLimit = $state(50);
  let commentPreview = $state<YouTubeComment[]>([]);
  let selectedComments = $state<string[]>([]);
  let commentDrafts = $state<Record<string, string>>({});
  let selectedCues = $state<number[]>([]);
  let noteFragment = $state<Values["note"]["fragment"]>();
  let subtitleView = $state("cues");
  let showNoteVersions = $state(false);
  let chapterEditorOpen = $state(false);
  let noteEditorOpen = $state(false);
  let noteId = $state<string | undefined>();
  let noteTargetId = $state<string | null>(null);
  let noteText = $state("");
  let noteTimed = $state(true);
  let noteTime = $state("");
  let search = $state("");
  let historyQuery = $state("");
  let historyLimit = $state(50);
  let sessionLimits = $state<Record<string, number>>({});
  let chapterId = $state<string | undefined>();
  let chapterTargetId = $state<string | null>(null);
  let chapterTitle = $state("");
  let chapterStart = $state("");
  let chapterEnd = $state("");
  let playlistTitle = $state("");
  let playlistId = $state("");
  let subtitleId = $state("");
  let subtitleEditId = $state("");
  let subtitleSource = $state("");
  let subtitleLanguage = $state("");
  let youtubeLanguage = $state(russian ? "ru" : "en");
  let importNotice = $state<{ mediaId: string; message: string } | null>(null);
  let subtitleTargetId = $state<string | null>(null);
  let cueLimit = $state(100);
  let subtitleInput: HTMLInputElement;
  const records = $derived(primaryRecords(library));
  const media = $derived(records.filter(record => record.kind === "media"));
  const currentSourceId = $derived(media.find(item => item.id === currentMediaId)?.value.sourceId);
  const currentSourceUrl = $derived(records.find((record): record is Extract<LibraryRecord, { kind: "source" }> => record.kind === "source" && record.id === currentSourceId)?.value.url ?? "");
  const youtube = $derived(records.some(record => record.kind === "source" && record.id === currentSourceId && /^https:\/\/www\.youtube\.com\/watch\?v=[\w-]{11}$/.test(record.value.url)));
  const bookmarks = $derived(records.filter(record => record.kind === "bookmark").filter(record => record.value.mediaId === currentMediaId).sort((first, second) => first.value.time - second.value.time));
  const history = $derived(groupedHistory(library, historyQuery));
  const chapters = $derived(records.filter((record): record is Extract<LibraryRecord, { kind: "chapter" }> => record.kind === "chapter" && record.value.mediaId === currentMediaId).sort((first, second) => first.value.start - second.value.start));
  const previousChapter = $derived(chapters.filter(chapter => chapter.value.start < time - 0.5).at(-1));
  const nextChapter = $derived(chapters.find(chapter => chapter.value.start > time + 0.5));
  const notes = $derived(records.filter((record): record is Extract<LibraryRecord, { kind: "note" }> => record.kind === "note" && (search ? record.value.text.toLocaleLowerCase().includes(search.toLocaleLowerCase()) : record.value.targetId === currentMediaId || record.value.targetId === currentSourceId)));
  const alternativeNotes = $derived(library.records.filter((record): record is Extract<LibraryRecord, { kind: "note" }> => record.kind === "note" && !records.includes(record) && notes.some(note => note.id === record.id)));
  const positions = $derived(records.filter((record): record is Extract<LibraryRecord, { kind: "progress" }> => record.kind === "progress" && record.value.mediaId === currentMediaId).sort((first, second) => second.updatedAt - first.updatedAt));
  const matchingPositions = $derived(matchingFilePositions(records, currentMediaId));
  const playlists = $derived(records.filter(record => record.kind === "playlist"));
  const playlist = $derived(playlists.find(record => record.id === playlistId));
  const subtitles = $derived(records.filter((record): record is Extract<LibraryRecord, { kind: "text" }> => record.kind === "text" && (record.value.targetId === currentMediaId || record.value.targetId === currentSourceId) && record.value.role === "subtitle"));
  const subtitle = $derived(subtitles.find(record => record.id === subtitleId) ?? subtitles[0]);
  const description = $derived(records.find((record): record is Extract<LibraryRecord, { kind: "text" }> => record.kind === "text" && record.value.role === "description" && (record.value.targetId === currentMediaId || record.value.targetId === currentSourceId)));
  const savedComments = $derived(records.filter((record): record is Extract<LibraryRecord, { kind: "text" }> => record.kind === "text" && record.value.role === "comment" && (record.value.targetId === currentMediaId || record.value.targetId === currentSourceId)));
  const comments = $derived(commentMediaId === currentMediaId && youtube ? commentPreview.filter(comment => currentMediaId && (comment.url === currentSourceUrl || comment.url.startsWith(`${currentSourceUrl}&lc=`)) && youtubeCommentRecord(currentMediaId, comment, library) !== null) : []);
  let previousSubtitle = "";
  $effect(() => { const id = subtitle?.id ?? ""; if (id !== previousSubtitle) { selectedCues = []; previousSubtitle = id; } });
  let previousFocus = "";
  $effect(() => {
    const key = `${currentMediaId ?? ""}:${focusedRecordId ?? ""}`;
    if (!focusedRecordId) { previousFocus = ""; return; }
    if (key === previousFocus) return;
    const record = records.find(item => item.id === focusedRecordId);
    if (!record) return;
    previousFocus = key;
    if (record.kind === "text") {
      view = record.value.role === "subtitle" || record.value.role === "transcript" ? "subtitles" : record.value.role === "comment" ? "comments" : "description";
      if (record.value.role === "subtitle") subtitleId = record.id;
    } else if (record.kind === "note") view = "notes";
    else if (record.kind === "bookmark") view = "bookmarks";
    else if (record.kind === "chapter") view = "chapters";
    else if (record.kind === "playlist") { view = "playlists"; playlistId = record.id; }
  });
  const mediaName = (mediaId: string) => {
    const record = records.find(item => item.id === mediaId);
    return record?.kind === "media" || record?.kind === "source" ? record.value.title : mediaId;
  };
  function clockValue(seconds: number) {
    const milliseconds = Math.round(seconds * 1000);
    return `${formatTime(milliseconds / 1000)}${milliseconds % 1000 ? `.${String(milliseconds % 1000).padStart(3, "0")}` : ""}`;
  }

  async function action(operation: () => Promise<unknown> | void) {
    if (busy) return;
    busy = true; failure = "";
    try { await operation(); }
    catch (error) { failure = error instanceof Error && error.message.includes(" / ") ? error.message.split(" / ")[russian ? 1 : 0] : timedTextError(error, russian); }
    finally { busy = false; }
  }
  function newNote() {
    editing = true;
    noteEditorOpen = true;
    noteId = undefined; noteTargetId = currentMediaId; noteText = ""; noteTimed = true; noteTime = formatTime(time); noteFragment = undefined;
  }
  async function bookmarkHere() {
    if (!currentMediaId) return;
    await oncommand({ type: "save", kind: "bookmark", value: { mediaId: currentMediaId, time, label: "" } });
    view = "bookmarks";
  }
  async function importYouTube() {
    const mediaId = currentMediaId;
    if (!mediaId) return;
    const language = youtubeLanguage.trim();
    importNotice = null;
    await oncommand({ type: "import-youtube", mediaId, language });
    await tick();
    const chapterCount = records.filter(record => record.kind === "chapter" && record.value.mediaId === mediaId).length;
    const hasSubtitles = records.some(record => record.kind === "text" && record.value.targetId === mediaId && record.value.role === "subtitle" && record.value.language.toLowerCase() === language.toLowerCase());
    importNotice = { mediaId, message: text(`Loaded · ${chapterCount} chapters · ${language} subtitles ${hasSubtitles ? "available" : "unavailable"}`, `Загружено · глав: ${chapterCount} · субтитры (${language}): ${hasSubtitles ? "есть" : "нет"}`) };
  }
  function editNote(record: Extract<LibraryRecord, { kind: "note" }>) {
    editing = true;
    noteEditorOpen = true;
    noteId = record.id; noteTargetId = record.value.targetId; noteText = record.value.text;
    noteTimed = record.value.time !== null; noteTime = clockValue(record.value.time ?? time);
    noteFragment = record.value.fragment;
  }
  async function saveNote() {
    const targetId = noteTargetId ?? currentMediaId;
    if (!targetId || !noteText.trim()) return;
    await oncommand({ type: "save", kind: "note", id: noteId, value: { targetId, text: noteText, time: noteTimed ? parseTime(noteTime || String(time)) : null, ...(noteFragment ? { fragment: noteFragment } : {}) } });
    newNote();
    noteEditorOpen = false;
  }
  async function openNote(record: Extract<LibraryRecord, { kind: "note" }>) {
    const target = media.find(item => item.id === record.value.targetId || item.value.sourceId === record.value.targetId);
    if (!target) { failure = text("Cannot open this note's source yet. Open its video or file first, then select the note again.", "Источник этой заметки пока не открыт. Сначала откройте его ролик или файл, затем выберите заметку снова."); return; }
    await openPosition(target.id, record.value.time);
  }
  async function openPosition(mediaId: string, position: number | null) {
    if (mediaId !== currentMediaId) await onplay(mediaId, undefined, position ?? undefined);
    else if (position !== null) await onseek(position);
  }
  function newChapter() {
    chapterEditorOpen = true;
    chapterId = undefined; chapterTargetId = currentMediaId; chapterTitle = ""; chapterStart = formatTime(time); chapterEnd = formatTime(Math.max(duration, time));
  }
  function editChapter(record: Extract<LibraryRecord, { kind: "chapter" }>) {
    chapterEditorOpen = true;
    chapterId = record.id; chapterTargetId = record.value.mediaId; chapterTitle = record.value.title;
    chapterStart = clockValue(record.value.start); chapterEnd = clockValue(record.value.end);
  }
  async function saveChapter() {
    const mediaId = chapterTargetId ?? currentMediaId;
    if (!mediaId || !chapterTitle.trim()) return;
    const start = parseTime(chapterStart || String(time));
    const end = parseTime(chapterEnd || String(duration));
    if (end < start) throw new TimedTextError("time", `${chapterStart} - ${chapterEnd}`);
    await oncommand({ type: "save", kind: "chapter", id: chapterId, value: { mediaId, title: chapterTitle.trim(), start, end } });
    newChapter();
    chapterEditorOpen = false;
  }
  async function savePlaylist(mediaIds: string[]) {
    if (!playlist) return;
    await oncommand({ type: "save", kind: "playlist", id: playlist.id, value: { ...playlist.value, mediaIds } });
  }
  async function movePlaylistItem(idx: number, offset: number) {
    if (!playlist) return;
    const mediaIds = [...playlist.value.mediaIds];
    const [mediaId] = mediaIds.splice(idx, 1); mediaIds.splice(idx + offset, 0, mediaId);
    await savePlaylist(mediaIds);
  }
  async function importSubtitles(file?: File) {
    if (!file || !currentMediaId) return;
    const targetId = currentMediaId;
    try {
      if (file.size > 1000000) throw new TimedTextError("size");
      const original = await file.text();
      const cues = parseSubtitles(original);
      await oncommand({ type: "save", kind: "text", value: { targetId, role: "subtitle", language: subtitleLanguage, original, edited: null, cues } });
    } finally { subtitleInput.value = ""; }
  }
  function editSubtitle() {
    if (!subtitle) return;
    subtitleEditId = subtitle.id; subtitleTargetId = subtitle.value.targetId;
    subtitleSource = subtitle.value.edited ?? subtitle.value.original; subtitleLanguage = subtitle.value.language;
  }
  async function saveSubtitle() {
    const record = records.find(record => record.id === subtitleEditId && record.kind === "text");
    if (!record || record.kind !== "text" || record.value.targetId !== subtitleTargetId) return;
    const value: Values["text"] = { ...record.value, language: subtitleLanguage, edited: subtitleSource, cues: parseSubtitles(subtitleSource) };
    await oncommand({ type: "save", kind: "text", id: record.id, value });
    subtitleEditId = "";
  }
  function setEditing(value: boolean) {
    editing = value;
    if (!value) return;
    if (view === "description" && !textTargetId) { textEditId = description?.id; textTargetId = description?.value.targetId ?? currentMediaId; textDraft = description?.value.edited ?? description?.value.original ?? ""; }
    if (view === "subtitles" && subtitle && !subtitleEditId) editSubtitle();
  }
  async function saveDescription() {
    if (!textTargetId) return;
    const original = records.find(record => record.id === textEditId);
    const value: Values["text"] = original?.kind === "text" ? { ...original.value, edited: textDraft } : { targetId: textTargetId, role: "description", language: "", original: "", edited: textDraft, cues: [] };
    await oncommand({ type: "save", kind: "text", id: textEditId, value });
    textTargetId = null; editing = false;
  }
  async function loadComments(limit: number) {
    const mediaId = currentMediaId;
    if (!mediaId) return;
    const result = await requestLibrary({ type: "youtube-comments", mediaId, limit });
    commentMediaId = mediaId; commentLimit = limit; commentPreview = result.comments;
    selectedComments = selectedComments.filter(id => commentPreview.some(comment => comment.id === id));
  }
  async function saveComments() {
    const mediaId = commentMediaId;
    if (!mediaId) return;
    for (const comment of commentPreview.filter(item => selectedComments.includes(item.id))) {
      const record = youtubeCommentRecord(mediaId, comment, library);
      if (record?.kind === "text") await oncommand({ type: "save", kind: "text", id: record.id, value: record.value });
    }
    selectedComments = [];
  }
  async function copyText(value: string) {
    try { await navigator.clipboard.writeText(value); }
    catch { throw new Error(text("Select the text and use Copy.", "Выделите текст и используйте «Копировать».")); }
  }
  function commentOnCues() {
    if (!subtitle || !selectedCues.length) return;
    const cues = [...new Set(selectedCues)].sort((first, second) => first - second).map(idx => subtitle.value.cues[idx]).filter(Boolean);
    if (!cues.length) return;
    newNote(); noteTargetId = subtitle.value.targetId; noteTime = clockValue(cues[0].start);
    noteFragment = { textId: subtitle.id, start: cues[0].start, end: cues.at(-1)!.end, quote: cues.map(cue => cue.text).join("\n").slice(0, 50000) };
    view = "notes"; editing = true;
  }
  function selectedCueText() { return subtitle ? [...new Set(selectedCues)].sort((first, second) => first - second).map(idx => subtitle.value.cues[idx]?.text ?? "").filter(Boolean).join("\n") : ""; }
</script>

<section aria-label={text("Library", "Библиотека")}>
  <nav class="view-nav" aria-label={text("Library tools", "Разделы библиотеки")}>
    <button data-icon-action aria-label={text("Description", "Описание")} title={text("Description", "Описание")} type="button" aria-pressed={view === "description"} onclick={() => { view = "description"; setEditing(editing); }} onpointerup={releasePointerFocus}><Icon name="note" /></button>
    <button data-icon-action aria-label={text("+ Bookmark here", "+ Закладка здесь")} title={text("+ Bookmark here", "+ Закладка здесь")} type="button" class="quickmark" disabled={busy || loading || !currentMediaId} onclick={() => action(bookmarkHere)} onpointerup={releasePointerFocus}><Icon name="plus" /><Icon name="bookmark" /></button>
    <button data-icon-action aria-label={text("Bookmarks", "Закладки")} title={text("Bookmarks", "Закладки")} type="button" aria-pressed={view === "bookmarks"} onclick={() => { view = "bookmarks"; void onrefresh?.(); }} onpointerup={releasePointerFocus}><Icon name="bookmark" /> {#if bookmarks.length}<span>{bookmarks.length}</span>{/if}</button>
    <button data-icon-action aria-label={text("History", "История")} title={text("History", "История")} type="button" aria-pressed={view === "history"} onclick={() => { view = "history"; void onrefresh?.(); }} onpointerup={releasePointerFocus}><Icon name="history" /></button>
    <button data-icon-action aria-label={text("Chapters", "Главы")} title={text("Chapters", "Главы")} type="button" aria-pressed={view === "chapters"} onclick={() => { view = "chapters"; }} onpointerup={releasePointerFocus}><Icon name="chapter" /> {#if chapters.length}<span>{chapters.length}</span>{/if}</button>
    <button data-icon-action aria-label={text("Playlists", "Плейлисты")} title={text("Playlists", "Плейлисты")} type="button" aria-pressed={view === "playlists"} onclick={() => { view = "playlists"; }} onpointerup={releasePointerFocus}><Icon name="playlist" /> {#if playlists.length}<span>{playlists.length}</span>{/if}</button>
    <button data-icon-action aria-label={text("Notes", "Заметки")} title={text("Notes", "Заметки")} type="button" aria-pressed={view === "notes"} onclick={() => { view = "notes"; }} onpointerup={releasePointerFocus}><Icon name="note" /> {#if notes.length}<span>{notes.length}</span>{/if}</button>
    <button data-icon-action aria-label={text("Subtitles", "Субтитры")} title={text("Subtitles", "Субтитры")} type="button" aria-pressed={view === "subtitles"} onclick={() => { view = "subtitles"; setEditing(editing); }} onpointerup={releasePointerFocus}><Icon name="subtitles" /> {#if subtitles.length}<span>{subtitles.length}</span>{/if}</button>
    <button data-icon-action aria-label={text("Comments", "Комментарии")} title={text("Comments", "Комментарии")} type="button" aria-pressed={view === "comments"} onclick={() => { view = "comments"; }} onpointerup={releasePointerFocus}><Icon name="history" />{#if savedComments.length}<span>{savedComments.length}</span>{/if}</button>
    <button data-icon-action aria-label={text("Positions", "Позиции")} title={text("Positions", "Позиции")} type="button" aria-pressed={view === "positions"} onclick={() => { view = "positions"; void onrefresh?.(); }} onpointerup={releasePointerFocus}><Icon name="clock" /> {#if positions.length + matchingPositions.length}<span>{positions.length + matchingPositions.length}</span>{/if}</button>
    <div class="edit-mode"><SegmentedControl label={text("Recording mode", "Режим записи")} value={editing} options={[{ value: false, label: text("Read", "Читать") }, { value: true, label: text("Edit", "Править"), icon: "edit" }]} onchange={setEditing} /></div>
  </nav>
  {#if failure}<p class="error" role="alert">{failure}</p>{/if}
  <div class="library-view" hidden={view !== "description"}>
    {#if editing && textTargetId}<form class="editor" onsubmit={event => { event.preventDefault(); void action(saveDescription); }}>
      <textarea aria-label={text("Description", "Описание")} maxlength="1000000" bind:value={textDraft}></textarea>
      <button disabled={busy} data-icon-action aria-label={text("Save description", "Сохранить описание")} title={text("Save description", "Сохранить описание")} onpointerup={releasePointerFocus}><Icon name="save" /></button>
      {#if textTargetId !== currentMediaId && textTargetId !== currentSourceId}<span class="empty">{mediaName(textTargetId)}</span>{/if}
    </form>{:else if description}<article class="recording-text">{description.value.edited ?? description.value.original}</article>{:else if currentMediaId}<p class="empty">{text("No description", "Нет описания")}</p>{/if}
  </div>
  <div class="library-view" hidden={view !== "bookmarks"}>
    <ul class="cards">{#each bookmarks as mark (mark.id)}<li><button class="entry" disabled={busy || loading} onclick={() => action(() => onseek(mark.value.time))} onpointerup={releasePointerFocus}>{formatTime(mark.value.time)}{!editing && mark.value.label ? ` · ${mark.value.label}` : ""}</button>
      {#if editing}<form class="bookmark-editor" onsubmit={event => { event.preventDefault(); void action(() => oncommand({ type: "save", kind: "bookmark", id: mark.id, value: { ...mark.value, label: bookmarkDrafts[mark.id] ?? mark.value.label } })); }}>
        <textarea aria-label={text("Bookmark description", "Описание закладки")} rows="1" maxlength="4096" value={bookmarkDrafts[mark.id] ?? mark.value.label} oninput={event => bookmarkDrafts[mark.id] = event.currentTarget.value}></textarea>
        <button disabled={busy} data-icon-action aria-label={text("Save bookmark", "Сохранить закладку")} title={text("Save bookmark", "Сохранить закладку")} onpointerup={releasePointerFocus}><Icon name="save" /></button>
      </form>{/if}
    </li>{/each}</ul>
    {#if !bookmarks.length}<p class="empty">{text("No bookmarks for this recording yet.", "Для этой записи пока нет закладок.")}</p>{/if}
  </div>
  <div class="library-view" hidden={view !== "history"}>
    <label class="search">{text("Search listening history", "Поиск по истории прослушивания")}<input type="search" bind:value={historyQuery} oninput={() => { historyLimit = 50; }} /></label>
    <div class="history-groups">{#each history.slice(0, historyLimit) as group (group.mediaId)}<details open={group.mediaId === currentMediaId}>
      <summary>{group.title}{#if group.listenedSeconds >= 60}<small> · ~{Math.max(1, Math.round(group.listenedSeconds / 60))} {text("min listened", "мин прослушано")}</small>{/if}</summary>
      <ul class="cards">{#each group.sessions.slice(0, sessionLimits[group.mediaId] ?? 20) as item (item.id)}<li><button class="entry" disabled={busy || loading} onclick={() => action(() => openPosition(item.mediaId, item.from))} onpointerup={releasePointerFocus}>{formatTime(item.from)} - {formatTime(item.to)}<small> · {new Date(item.startedAt).toLocaleDateString(russian ? "ru" : "en")}</small></button></li>{/each}</ul>
      {#if group.sessions.length > (sessionLimits[group.mediaId] ?? 20)}<button onclick={() => sessionLimits[group.mediaId] = (sessionLimits[group.mediaId] ?? 20) + 20} onpointerup={releasePointerFocus}>{text("Show more", "Показать ещё")}</button>{/if}
    </details>{/each}</div>
    {#if history.length > historyLimit}<button onclick={() => { historyLimit += 50; }} onpointerup={releasePointerFocus}>{text("Show more", "Показать ещё")}</button>{/if}
    {#if !history.length}<p class="empty">{historyQuery ? text("No matching recordings.", "Записи не найдены.") : text("Listening history is empty.", "История прослушивания пока пуста.")}</p>{/if}
  </div>
  {#if youtube && ["description", "chapters", "subtitles"].includes(view)}
    <form onsubmit={event => { event.preventDefault(); void action(importYouTube); }}>
      <label>{text("Subtitle language", "Язык субтитров")}<input class="clock" placeholder="ru" maxlength="32" bind:value={youtubeLanguage} /></label>
      <button disabled={busy || loading || !validSubtitleLanguage(youtubeLanguage.trim())} onpointerup={releasePointerFocus}><Icon name="refresh" />{text("Retry materials", "Повторить загрузку")}</button>
    </form>
    {#if importNotice && importNotice.mediaId === currentMediaId}<p role="status">{importNotice.message}</p>{/if}
  {/if}
  <div class="library-view" hidden={view !== "positions"}>
    <ul>{#each positions as position (position.id)}<li><button class="entry" disabled={busy || loading} onclick={() => action(() => onseek(position.value.position))} onpointerup={releasePointerFocus}>{formatTime(position.value.position)} · {new Date(position.updatedAt).toLocaleString(russian ? "ru" : "en")}{position.value.completed ? text(" · completed", " · завершено") : ""}</button></li>{/each}</ul>
    {#if matchingPositions.length}
      <p>{text("Matching file copies", "Копии того же файла")}</p>
      <ul>{#each matchingPositions as position (position.id)}<li><button class="entry" disabled={busy || loading} onclick={() => action(() => onseek(position.value.position))} onpointerup={releasePointerFocus}>{formatTime(position.value.position)} · {new Date(position.updatedAt).toLocaleString(russian ? "ru" : "en")}{position.value.completed ? text(" · completed", " · завершено") : ""}</button></li>{/each}</ul>
    {/if}
    {#if !positions.length && !matchingPositions.length}<p class="empty">{text("No saved positions for this item yet.", "Для этого файла пока нет сохранённых позиций.")}</p>{/if}
  </div>
  <div class="library-view" hidden={view !== "chapters"}>
    <div class="actions">
      <button data-icon-action aria-label={text("Previous chapter", "Предыдущая глава")} title={text("Previous chapter", "Предыдущая глава")} disabled={busy || loading || !previousChapter} onclick={() => action(() => onseek(previousChapter!.value.start))} onpointerup={releasePointerFocus}><Icon name="back" /></button>
      <button data-icon-action aria-label={text("Next chapter", "Следующая глава")} title={text("Next chapter", "Следующая глава")} disabled={busy || loading || !nextChapter} onclick={() => action(() => onseek(nextChapter!.value.start))} onpointerup={releasePointerFocus}><Icon name="forward" /></button>
      <button data-icon-action aria-label={text("New chapter here", "Новая глава здесь")} title={text("New chapter here", "Новая глава здесь")} disabled={busy || !currentMediaId} onclick={newChapter} onpointerup={releasePointerFocus}><Icon name="plus" /></button>
    </div>
    {#if currentMediaId && chapterEditorOpen}
      <form onsubmit={event => { event.preventDefault(); void action(saveChapter); }}>
        <label class="wide">{text("Title", "Название")}<input required maxlength="4096" bind:value={chapterTitle} oninput={() => { chapterTargetId ??= currentMediaId; }} /></label>
        <label>{text("Start", "Начало")}<input class="clock" required placeholder={formatTime(time)} bind:value={chapterStart} /></label>
        <label>{text("End", "Конец")}<input class="clock" required placeholder={formatTime(duration)} bind:value={chapterEnd} /></label>
        <button disabled={busy || !chapterTitle.trim()} data-icon-action aria-label={chapterId ? text("Save chapter", "Сохранить главу") : text("Add chapter", "Добавить главу")} title={chapterId ? text("Save chapter", "Сохранить главу") : text("Add chapter", "Добавить главу")} onpointerup={releasePointerFocus}><Icon name="save" /></button>
        <button data-icon-action aria-label={text("Cancel", "Отмена")} title={text("Cancel", "Отмена")} type="button" disabled={busy} onclick={() => { chapterEditorOpen = false; }} onpointerup={releasePointerFocus}><Icon name="close" /></button>
      </form>
      {#if chapterTargetId && chapterTargetId !== currentMediaId}<p>{text("Editing a chapter for", "Глава для")} {mediaName(chapterTargetId)}</p>{/if}
    {/if}
    <ol>{#each chapters as chapter (chapter.id)}<li class:current={time >= chapter.value.start && time < chapter.value.end}>
      <button class="entry" disabled={busy || loading} onclick={() => action(() => onseek(chapter.value.start))} onpointerup={releasePointerFocus}>{formatTime(chapter.value.start)} · {chapter.value.title}</button>
      <button data-icon-action aria-label={text("Edit", "Изменить")} title={text("Edit", "Изменить")} disabled={busy} onclick={() => editChapter(chapter)} onpointerup={releasePointerFocus}><Icon name="edit" /></button>
    </li>{/each}</ol>
  </div>

  <div class="library-view" hidden={view !== "playlists"}>
    <form onsubmit={event => { event.preventDefault(); void action(async () => { await oncommand({ type: "save", kind: "playlist", value: { title: playlistTitle.trim(), mediaIds: currentMediaId ? [currentMediaId] : [] } }); playlistTitle = ""; }); }}>
      <label class="wide">{text("New playlist", "Новый плейлист")}<input required maxlength="4096" bind:value={playlistTitle} /></label>
      <button data-icon-action aria-label={text("Create", "Создать")} title={text("Create", "Создать")} disabled={busy || !playlistTitle.trim()} onpointerup={releasePointerFocus}><Icon name="plus" /></button>
    </form>
    {#if playlists.length}
      <div class="actions"><select aria-label={text("Playlist", "Плейлист")} bind:value={playlistId}><option value="">{text("Select a playlist", "Выберите плейлист")}</option>{#each playlists as item (item.id)}<option value={item.id}>{item.value.title}</option>{/each}</select>
        <button data-icon-action aria-label={text("Add current item", "Добавить текущий файл")} title={text("Add current item", "Добавить текущий файл")} disabled={busy || !playlist || !currentMediaId || playlist.value.mediaIds.includes(currentMediaId)} onclick={() => action(() => savePlaylist([...playlist!.value.mediaIds, currentMediaId!]))} onpointerup={releasePointerFocus}><Icon name="plus" /></button>
      </div>
    {/if}
    {#if playlist}<ol>{#each playlist.value.mediaIds as mediaId, idx}<li>
      <button class="entry" disabled={busy || loading} onclick={() => action(() => onplay(mediaId, playlist!.id))} onpointerup={releasePointerFocus}>{mediaName(mediaId)}</button>
      <button aria-label={text("Move up", "Выше")} disabled={busy || idx === 0} onclick={() => action(() => movePlaylistItem(idx, -1))} title={text("Move up", "Выше")} data-icon-action onpointerup={releasePointerFocus}><Icon name="arrowUp" /></button>
      <button aria-label={text("Move down", "Ниже")} disabled={busy || idx === playlist.value.mediaIds.length - 1} onclick={() => action(() => movePlaylistItem(idx, 1))} title={text("Move down", "Ниже")} data-icon-action onpointerup={releasePointerFocus}><Icon name="arrowDown" /></button>
      <button data-icon-action aria-label={text("Remove from playlist", "Убрать из плейлиста")} title={text("Remove from playlist", "Убрать из плейлиста")} disabled={busy} onclick={() => action(() => savePlaylist(playlist!.value.mediaIds.filter((itemMediaId, itemIdx) => itemIdx !== idx)))} onpointerup={releasePointerFocus}><Icon name="delete" /></button>
    </li>{/each}</ol>{/if}
  </div>

  <div class="library-view" hidden={view !== "notes"}>
    <label class="search">{text("Search all notes", "Поиск по всем заметкам")}<input type="search" bind:value={search} /></label>
    <button data-icon-action aria-label={text("New note here", "Новая заметка здесь")} title={text("New note here", "Новая заметка здесь")} disabled={busy || !currentMediaId} onclick={newNote} onpointerup={releasePointerFocus}><Icon name="plus" /></button>
    {#if noteEditorOpen && (currentMediaId || noteTargetId)}<form class="editor" onsubmit={event => { event.preventDefault(); void action(saveNote); }}>
      {#if noteFragment}<blockquote>{noteFragment.quote}</blockquote>{/if}
      <label>{text("Note", "Заметка")}<textarea required maxlength="1000000" bind:value={noteText} oninput={() => { noteTargetId ??= currentMediaId; }}></textarea></label>
      <div class="actions"><label><input type="checkbox" bind:checked={noteTimed} />{text("At time", "На позиции")}</label>
        {#if noteTimed}<input class="clock" aria-label={text("Note time", "Время заметки")} placeholder={formatTime(time)} bind:value={noteTime} />{/if}
        <button disabled={busy || !noteText.trim()} data-icon-action aria-label={noteId ? text("Save note", "Сохранить заметку") : text("Add note", "Добавить заметку")} title={noteId ? text("Save note", "Сохранить заметку") : text("Add note", "Добавить заметку")} onpointerup={releasePointerFocus}><Icon name="save" /></button>
        <button data-icon-action aria-label={text("Cancel", "Отмена")} title={text("Cancel", "Отмена")} type="button" disabled={busy} onclick={() => { noteEditorOpen = false; }} onpointerup={releasePointerFocus}><Icon name="close" /></button>
      </div>
      {#if noteTargetId && noteTargetId !== currentMediaId}<p>{text("Editing a note for", "Заметка для")} {mediaName(noteTargetId)}</p>{/if}
    </form>{/if}
    <ul>{#each notes as note (note.id)}<li>
      <button class="entry note" disabled={busy || loading} onclick={() => action(() => openNote(note))} onpointerup={releasePointerFocus}>{#if search}{mediaName(note.value.targetId)} · {/if}{note.value.time !== null ? `${formatTime(note.value.time)} · ` : ""}{note.value.text}{#if note.value.fragment}<blockquote>{note.value.fragment.quote}</blockquote>{/if}</button>
      <button data-icon-action aria-label={text("Edit", "Изменить")} title={text("Edit", "Изменить")} disabled={busy} onclick={() => editNote(note)} onpointerup={releasePointerFocus}><Icon name="edit" /></button>
    </li>{/each}</ul>
    {#if alternativeNotes.length}<button type="button" class="secondary" aria-pressed={showNoteVersions} onclick={() => { showNoteVersions = !showNoteVersions; }} onpointerup={releasePointerFocus}>{text("Other note versions", "Другие версии заметок")} · {alternativeNotes.length}</button><div hidden={!showNoteVersions}>
      <p>{text("All versions stay in the data archive. Edit and save a version to make it current.", "Все версии сохраняются в архиве данных. Измените и сохраните нужную версию, чтобы сделать её текущей.")}</p>
      <ul>{#each alternativeNotes as note}<li><span class="note">{new Date(note.updatedAt).toLocaleString(russian ? "ru" : "en")} · {note.value.text}</span><button disabled={busy} onclick={() => editNote(note)} onpointerup={releasePointerFocus}>{text("Edit this version", "Изменить эту версию")}</button></li>{/each}</ul>
    </div>{/if}
  </div>

  <div class="library-view" hidden={view !== "subtitles"}>
    <div class="actions"><label>{text("Language", "Язык")}<input maxlength="128" placeholder="ru" bind:value={subtitleLanguage} /></label>
      <button data-icon-action aria-label={text("Import SRT / VTT", "Импорт SRT / VTT")} title={text("Import SRT / VTT", "Импорт SRT / VTT")} disabled={busy || !currentMediaId} onclick={() => subtitleInput.click()} onpointerup={releasePointerFocus}><Icon name="upload" /></button>
      <input hidden type="file" accept=".srt,.vtt,text/vtt,application/x-subrip" bind:this={subtitleInput} onchange={() => void action(() => importSubtitles(subtitleInput.files?.[0]))} />
    </div>
    {#if subtitle}
      <div class="actions"><select aria-label={text("Subtitle track", "Дорожка субтитров")} value={subtitle.id} onchange={event => { subtitleId = event.currentTarget.value; cueLimit = 100; }}>
        {#each subtitles as item, idx (item.id)}<option value={item.id}>{item.value.language || text("Track", "Дорожка")} {idx + 1}{item.value.edited !== null ? text(" (edited)", " (изменена)") : ""}</option>{/each}
      </select><button data-icon-action aria-label={text("Edit subtitles", "Изменить субтитры")} title={text("Edit subtitles", "Изменить субтитры")} disabled={busy} onclick={() => { editing = true; editSubtitle(); }} onpointerup={releasePointerFocus}><Icon name="edit" /></button>
      <button data-icon-action aria-label={text("Copy selected lines", "Копировать выбранные строки")} title={text("Copy selected lines", "Копировать выбранные строки")} disabled={!selectedCues.length} onclick={() => action(() => copyText(selectedCueText()))} onpointerup={releasePointerFocus}><Icon name="copy" /></button>
      <button aria-label={text("Comment on selected lines", "Заметка к выбранным строкам")} disabled={!selectedCues.length} onclick={commentOnCues} onpointerup={releasePointerFocus}><Icon name="note" />{text("Comment", "Заметка")}{#if selectedCues.length}<small>{selectedCues.length}</small>{/if}</button></div>
      <nav class="view-nav secondary-nav" aria-label={text("Subtitle view", "Вид субтитров")}><button type="button" aria-pressed={subtitleView === "cues"} onclick={() => { subtitleView = "cues"; }} onpointerup={releasePointerFocus}>{text("Lines", "Строки")}</button><button type="button" aria-pressed={subtitleView === "original"} onclick={() => { subtitleView = "original"; }} onpointerup={releasePointerFocus}>{text("Original text", "Исходный текст")}</button></nav>
      <div hidden={subtitleView !== "cues"}><ul class="cues">{#each subtitle.value.cues.slice(0, cueLimit) as cue, idx}<li class:current={time >= cue.start && time < cue.end}>
        <input type="checkbox" aria-label={text(`Select line ${idx + 1}`, `Выбрать строку ${idx + 1}`)} checked={selectedCues.includes(idx)} onchange={event => selectedCues = event.currentTarget.checked ? [...selectedCues, idx] : selectedCues.filter(value => value !== idx)} />
        <button class="cue-time" disabled={busy || loading} onclick={() => action(() => onseek(cue.start))} onpointerup={releasePointerFocus}>{formatTime(cue.start)}</button><span class="cue-text">{cue.text}</span>
      </li>{/each}</ul>{#if cueLimit < subtitle.value.cues.length}<button onclick={() => { cueLimit += 100; }} onpointerup={releasePointerFocus}>{text("Show 100 more", "Ещё 100 строк")}</button>{/if}</div>
      <div hidden={subtitleView !== "original"}><pre>{subtitle.value.original}</pre></div>
    {/if}
    {#if editing && subtitleEditId}<form class="editor" onsubmit={event => { event.preventDefault(); void action(saveSubtitle); }}>
      <label>{text("SRT / VTT", "SRT / VTT")}<textarea class="subtitle-editor" required maxlength="1000000" spellcheck="false" bind:value={subtitleSource}></textarea></label>
      <div class="actions"><button data-icon-action aria-label={text("Save subtitles", "Сохранить субтитры")} title={text("Save subtitles", "Сохранить субтитры")} disabled={busy} onpointerup={releasePointerFocus}><Icon name="save" /></button><button data-icon-action aria-label={text("Cancel", "Отмена")} title={text("Cancel", "Отмена")} type="button" disabled={busy} onclick={() => { subtitleEditId = ""; }} onpointerup={releasePointerFocus}><Icon name="close" /></button></div>
    </form>{/if}
  </div>
  <div class="library-view" hidden={view !== "comments"}>
    {#if youtube}<div class="actions"><button disabled={busy || loading} onclick={() => action(() => loadComments(50))} onpointerup={releasePointerFocus}><Icon name="download" />{text("Comments", "Комментарии")}</button>
      {#if commentMediaId === currentMediaId && commentLimit < 200}<button disabled={busy} onclick={() => action(() => loadComments(commentLimit === 50 ? 100 : 200))} onpointerup={releasePointerFocus}>{text("More", "Ещё")}</button>{/if}
      <button disabled={busy || !selectedComments.length} onclick={() => action(saveComments)} onpointerup={releasePointerFocus}><Icon name="save" />{text("Save selected", "Сохранить выбранные")}{#if selectedComments.length}<small>{selectedComments.length}</small>{/if}</button>
    </div>{/if}
    <div class="comment-cards">{#each comments as comment (comment.id)}<article>
      <div class="actions"><label><input type="checkbox" checked={selectedComments.includes(comment.id)} onchange={event => selectedComments = event.currentTarget.checked ? [...selectedComments, comment.id] : selectedComments.filter(id => id !== comment.id)} />{comment.author || text("Comment", "Комментарий")}</label>
        <button data-icon-action aria-label={text("Copy comment", "Копировать комментарий")} title={text("Copy comment", "Копировать комментарий")} onclick={() => action(() => copyText(comment.text))} onpointerup={releasePointerFocus}><Icon name="copy" /></button>
        <button data-icon-action aria-label={text("Copy comment link", "Копировать ссылку комментария")} title={text("Copy comment link", "Копировать ссылку комментария")} onclick={() => action(() => copyText(comment.url))} onpointerup={releasePointerFocus}><Icon name="link" /></button>
      </div><p class="recording-text">{comment.text}</p>
    </article>{/each}
    {#each savedComments as comment (comment.id)}<article>
      {#if editing}<form class="editor" onsubmit={event => { event.preventDefault(); void action(() => oncommand({ type: "save", kind: "text", id: comment.id, value: { ...comment.value, edited: commentDrafts[comment.id] ?? comment.value.edited ?? comment.value.original } })); }}>
        <textarea aria-label={text("Saved comment", "Сохранённый комментарий")} maxlength="1000000" value={commentDrafts[comment.id] ?? comment.value.edited ?? comment.value.original} oninput={event => commentDrafts[comment.id] = event.currentTarget.value}></textarea>
        <button data-icon-action aria-label={text("Save comment", "Сохранить комментарий")} title={text("Save comment", "Сохранить комментарий")} disabled={busy} onpointerup={releasePointerFocus}><Icon name="save" /></button>
      </form>{:else}<p class="recording-text">{comment.value.edited ?? comment.value.original}</p>{/if}
      <button data-icon-action aria-label={text("Copy saved comment", "Копировать сохранённый комментарий")} title={text("Copy saved comment", "Копировать сохранённый комментарий")} onclick={() => action(() => copyText(comment.value.edited ?? comment.value.original))} onpointerup={releasePointerFocus}><Icon name="copy" /></button><small>{text("Saved", "Сохранён")}</small>
    </article>{/each}</div>
    {#if !comments.length && !savedComments.length}<p class="empty">{text("No comments loaded", "Комментарии не загружены")}</p>{/if}
  </div>
  {#if !currentMediaId}<p>{text("Open a recording", "Откройте запись")}</p>{/if}
</section>

<style>
  button[data-icon-action] { display: inline-flex; align-items: center; justify-content: center; gap: 3px; min-width: 28px; height: 28px; padding: 3px; flex: 0 0 auto; }
  section { min-width: 0; }
  .view-nav { display: flex; flex-wrap: wrap; gap: 4px; margin-bottom: 6px; }
  .edit-mode { margin-left: auto; }
  .view-nav button { color: var(--ui-text-muted, #aaa); background: transparent; }
  .view-nav .quickmark { color: var(--ui-text-bright, #eee); background: var(--ui-control-surface, #242424); }
  .view-nav button[aria-pressed="true"] { color: var(--ui-accent, #fec965); background: var(--ui-subtle-surface, #2c271d); }
  .view-nav span { margin-left: 4px; color: #777; font-variant-numeric: tabular-nums; }
  .secondary-nav { margin: 10px 0 6px; }
  form, .actions { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 8px; margin-top: 8px; }
  button { min-height: 28px; padding: 4px 7px; border-radius: 4px; background: var(--ui-control-surface, #242424); font-size: 12px; }
  button:disabled { opacity: 0.5; cursor: default; }
  button:hover:where([data-ui-hover="true"] *):not(:disabled) { background: var(--ui-control-hover, #383838); }
  button:focus-visible, input:focus-visible, select:focus-visible, textarea:focus-visible { outline: 2px solid #fec965; outline-offset: 2px; }
  input:not([type="checkbox"]), select, textarea { box-sizing: border-box; min-height: 28px; padding: 5px 7px; background: var(--ui-control-surface, #242424); color: var(--ui-text-bright, #eee); border: none; border-radius: 4px; font-size: 12px; }
  label { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; font-size: 12px; color: var(--ui-text-muted, #aaa); }
  .wide { flex: 1; min-width: 180px; }
  .wide input { flex: 1; min-width: 0; }
  .clock { width: 84px; }
  p, li { font-size: 12px; line-height: 1.45; color: var(--ui-text, #bbb); }
  p { margin: 8px 0; }
  ul, ol { padding: 0; margin: 8px 0 0; list-style: none; }
  li { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; margin-top: 4px; overflow-wrap: anywhere; }
  .entry { text-align: start; flex: 1; min-width: 120px; }
  .current .entry { background: #40331c; color: var(--ui-accent, #fec965); }
  .editor { display: block; }
  .editor > label { display: block; }
  textarea { display: block; width: 100%; min-height: 72px; margin-top: 6px; resize: vertical; }
  .subtitle-editor { min-height: 160px; font-family: monospace; }
  .note, .recording-text, blockquote, pre { white-space: pre-wrap; overflow-wrap: anywhere; }
  .recording-text { font-size: 13px; line-height: 1.55; }
  .cards { display: grid; gap: 4px; }
  .cards li, .comment-cards article { padding: 6px 8px; border-radius: 4px; background: var(--ui-subtle-surface); }
  .bookmark-editor { flex: 1; margin: 0; }
  .bookmark-editor textarea { flex: 1; min-width: 130px; min-height: 28px; margin: 0; }
  .history-groups details { margin-top: 6px; }
  summary { padding: 6px 0; cursor: pointer; font-size: 12px; }
  small { color: var(--ui-text-muted); font-size: 10px; font-weight: normal; }
  .comment-cards { display: grid; gap: 6px; margin-top: 6px; }
  .comment-cards .actions { margin-top: 0; }
  .comment-cards article > small { margin-left: 6px; }
  blockquote { margin: 6px 0; padding: 6px 8px; border-radius: 4px; background: var(--ui-control-surface); font-size: 12px; }
  .search { margin: 8px 0; }
  .search input { flex: 1; min-width: 150px; }
  .cues { max-height: min(60vh, 620px); overflow: auto; }
  .cues .current { background: var(--ui-selected-surface); color: var(--ui-accent); }
  .cue-time { flex: 0 0 auto; font-size: 10px; color: var(--ui-text-muted); background: transparent; }
  .cue-text { flex: 1; min-width: 120px; white-space: pre-wrap; }
  pre { max-height: 220px; overflow: auto; font-size: 12px; }
  .error { color: #ffb3a7; }
  .empty { color: #888; }
  .secondary { margin-top: 8px; }
</style>
