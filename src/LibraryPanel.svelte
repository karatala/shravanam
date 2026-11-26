<script lang="ts">
  import { DraftHistory } from "./draft-history";
  import EditorTimeline from "./EditorTimeline.svelte";
  import { editorPoints, type EditorPoint } from "./editor-timeline";
  import RecordingCover from "./RecordingCover.svelte";
  import { recordingCover } from "./recording-cover";

  import { iconPaths } from "./icon-paths";
  import UiCheckboxButton from "@karatala/ui-rachana/UiCheckboxButton.svelte";
  import UiTextArea from "@karatala/ui-rachana/UiTextArea.svelte";
  import UiButton from "@karatala/ui-rachana/UiButton.svelte";
  import UiSelect from "@karatala/ui-rachana/UiSelect.svelte";
  import UiTextInput from "@karatala/ui-rachana/UiTextInput.svelte";
  import UiSegmentedButton from "@karatala/ui-rachana/UiSegmentedButton.svelte";
  import UiSegmentedGroup from "@karatala/ui-rachana/UiSegmentedGroup.svelte";
  import SegmentedControl from "./SegmentedControl.svelte";
  import { tick, untrack } from "svelte";
  import { MAX_IMAGE_BYTES, validImageDataUrl, type Library, type LibraryRecord, type Values } from "./data/model";
  import { primaryRecords, groupedHistory, matchingFilePositions, type LibraryCommand } from "./library";
  import { validSubtitleLanguage, youtubeCommentRecord, type YouTubeComment } from "./youtube-library";
  import { requestLibrary } from "./library-client";
  import { formatTime } from "./playback";
  import { parseSubtitles, parseTime, TimedTextError, timedTextError } from "./timed-text";
  import { languageOptions, preferredSubtitleTracks, primarySubtitleLanguage, subtitleLanguageLabel, subtitlePreferences } from "./subtitle-preferences";

  let { library, currentMediaId, time, duration, loading, oncommand, onseek, onplay, onrefresh, focusedRecordId = null, mode = $bindable("read"), active = true }: {
    active?: boolean;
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
    mode?: "read" | "edit";
  } = $props();
  const russian = document.documentElement.lang === "ru";
  const text = (english: string, translation: string) => russian ? translation : english;
  const editorFormId = $props.id();
  const histories = new Map<string, DraftHistory>();
  let historyVersion = $state(0);
  let busy = $state(false);
  let failure = $state("");
  let view = $state("description");
  const editing = $derived(mode === "edit");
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
  let subtitleLanguage = $state(primarySubtitleLanguage($subtitlePreferences));
  let youtubeLanguage = $state(primarySubtitleLanguage($subtitlePreferences));
  let allSubtitleLanguages = $state(false);
  let titleDrafts = $state<Record<string, string>>({});
  let coverInput = $state<HTMLInputElement>();
  let descriptionDrafts: Record<string, { id?: string; targetId: string; text: string }> = {};
  let subtitleDrafts: Record<string, { targetId: string; text: string; language: string }> = {};
  let descriptionOwner: string | null = null;
  let importNotice = $state<{ mediaId: string; message: string } | null>(null);
  let subtitleTargetId = $state<string | null>(null);
  let cueLimit = $state(100);
  let subtitleInput: HTMLInputElement;
  const records = $derived(primaryRecords(library));
  const media = $derived(records.filter(record => record.kind === "media"));
  const currentMedia = $derived(media.find(item => item.id === currentMediaId));
  const cover = $derived(records.find(record => record.kind === "image" && record.value.targetId === currentMediaId && record.value.role === "cover"));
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
  const subtitleTracks = $derived(preferredSubtitleTracks(subtitles, $subtitlePreferences.preferred, allSubtitleLanguages, subtitleId));
  const subtitle = $derived(subtitles.find(record => record.id === subtitleId) ?? subtitleTracks[0]);
  const subtitleLanguages = $derived(languageOptions($subtitlePreferences.preferred, subtitles.map(item => item.value.language), russian));
  const description = $derived(records.find((record): record is Extract<LibraryRecord, { kind: "text" }> => record.kind === "text" && record.value.role === "description" && (record.value.targetId === currentMediaId || record.value.targetId === currentSourceId)));
  const savedComments = $derived(records.filter((record): record is Extract<LibraryRecord, { kind: "text" }> => record.kind === "text" && record.value.role === "comment" && (record.value.targetId === currentMediaId || record.value.targetId === currentSourceId)));
  const comments = $derived(commentMediaId === currentMediaId && youtube ? commentPreview.filter(comment => currentMediaId && (comment.url === currentSourceUrl || comment.url.startsWith(`${currentSourceUrl}&lc=`)) && youtubeCommentRecord(currentMediaId, comment, library) !== null) : []);
  const views = $derived([
    { value: "metadata", label: text("Details", "Сведения"), icon: "dashboard" as const },
    { value: "description", label: text("Description", "Описание"), icon: "description" as const },
    { value: "subtitles", label: text("Subtitles", "Субтитры"), icon: "subtitles" as const },
    { value: "bookmarks", label: text("Bookmarks", "Закладки"), icon: "bookmark" as const },
    { value: "notes", label: text("Notes", "Заметки"), icon: "note" as const },
    { value: "chapters", label: text("Chapters", "Главы"), icon: "chapter" as const },
    { value: "comments", label: text("Comments", "Комментарии"), icon: "comment" as const },
    { value: "history", label: text("History", "История"), icon: "history" as const },
    { value: "playlists", label: text("Playlists", "Плейлисты"), icon: "playlist" as const },
    { value: "positions", label: text("Positions", "Позиции"), icon: "clock" as const },
  ]);
  let previousSubtitle = "";
  $effect(() => { const id = subtitle?.id ?? ""; if (id !== previousSubtitle) { selectedCues = []; previousSubtitle = id; } });
  $effect(() => { currentMediaId; youtubeLanguage = primarySubtitleLanguage($subtitlePreferences); allSubtitleLanguages = false; });
  $effect(() => {
    const target = currentMediaId;
    const activeView = view;
    const editingNow = mode === "edit";
    const track = subtitle?.id;
    const currentDescription = description;
    untrack(() => {
      if (editingNow && activeView === "description" && target) prepareDescription(target, currentDescription);
      if (editingNow && activeView === "subtitles" && track && subtitleEditId !== track) editSubtitle();
    });
  });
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
    mode = "edit";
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
    mode = "edit";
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
      await oncommand({ type: "save", kind: "text", value: { targetId, role: "subtitle", language: youtubeLanguage, original, edited: null, cues } });
    } finally { subtitleInput.value = ""; }
  }
  function editSubtitle() {
    if (!subtitle) return;
    if (subtitleEditId && subtitleTargetId) subtitleDrafts[subtitleEditId] = { targetId: subtitleTargetId, text: subtitleSource, language: subtitleLanguage };
    const draft = subtitleDrafts[subtitle.id];
    subtitleEditId = subtitle.id; subtitleTargetId = subtitle.value.targetId;
    subtitleSource = draft?.text ?? subtitle.value.edited ?? subtitle.value.original; subtitleLanguage = draft?.language ?? subtitle.value.language;
  }

  const draftKey = $derived(editing && currentMediaId ? view === "description" && textTargetId ? currentMediaId + ":description" : view === "subtitles" && subtitleEditId ? currentMediaId + ":" + subtitleEditId : "" : "");
  const canUndo = $derived.by(() => { historyVersion; return !!histories.get(draftKey)?.canUndo; });
  const canRedo = $derived.by(() => { historyVersion; return !!histories.get(draftKey)?.canRedo; });
  const points = $derived(editorPoints(library, currentMediaId, subtitle?.id));
  const timelineDuration = $derived(duration || positions.find(position => position.value.duration > 0)?.value.duration || 0);
  function updateDraft(value: string) {
    if (!draftKey) return;
    let history = histories.get(draftKey);
    if (!history) {
      history = new DraftHistory(view === "description" ? textDraft : subtitleSource);
      histories.set(draftKey, history);
      if (histories.size > 12) histories.delete(histories.keys().next().value!);
    }
    history.record(value); historyVersion++;
    if (view === "description") textDraft = value; else subtitleSource = value;
  }
  function moveHistory(redo: boolean) {
    const history = histories.get(draftKey);
    if (!history || busy) return;
    const value = redo ? history.redo() : history.undo(); historyVersion++;
    if (view === "description") textDraft = value; else subtitleSource = value;
  }
  function cancelDraft() {
    histories.delete(draftKey); historyVersion++;
    if (view === "description") {
      if (currentMediaId) delete descriptionDrafts[currentMediaId];
      textDraft = description?.value.edited ?? description?.value.original ?? ""; textTargetId = null;
    } else { delete subtitleDrafts[subtitleEditId]; subtitleEditId = ""; }
    mode = "read";
  }
  function historyShortcut(event: KeyboardEvent) {
    if (!active || !draftKey || busy || event.altKey || !(event.ctrlKey || event.metaKey) || document.querySelector('[role="dialog"]')) return;
    if (event.target instanceof HTMLElement && event.target.closest('input, select, textarea, [contenteditable="true"]') && !event.target.closest('[data-draft-editor]')) return;
    const key = event.key.toLowerCase();
    if (key !== "z" && key !== "y") return;
    event.preventDefault(); event.stopPropagation(); moveHistory(key === "y" || event.shiftKey);
  }
  function selectPoint(point: EditorPoint) {
    if (point.kind === "subtitle") { subtitleId = point.recordId; selectView("subtitles"); }
    else selectView(point.kind === "chapter" ? "chapters" : point.kind === "note" ? "notes" : "bookmarks");
    void action(() => onseek(point.time));
  }

  async function saveSubtitle() {
    const savedHistoryKey = draftKey;
    const record = records.find(record => record.id === subtitleEditId && record.kind === "text");
    if (!record || record.kind !== "text" || record.value.targetId !== subtitleTargetId) return;
    const source = subtitleSource, language = subtitleLanguage;
    const value: Values["text"] = { ...record.value, language, edited: source, cues: parseSubtitles(source) };
    await oncommand({ type: "save", kind: "text", id: record.id, value });
    if (subtitleDrafts[record.id]?.text === source && subtitleDrafts[record.id]?.language === language) delete subtitleDrafts[record.id];
    if (subtitleEditId === record.id && subtitleSource === source && subtitleLanguage === language) { histories.delete(savedHistoryKey); historyVersion++; subtitleEditId = ""; mode = "read"; }
  }
  function prepareDescription(mediaId: string, currentDescription = description) {
    if (descriptionOwner === mediaId && textTargetId) {
      if (!textEditId && !textDraft && currentDescription) { textEditId = currentDescription.id; textTargetId = currentDescription.value.targetId; textDraft = currentDescription.value.edited ?? currentDescription.value.original; }
      return;
    }
    if (descriptionOwner && textTargetId) descriptionDrafts[descriptionOwner] = { id: textEditId, targetId: textTargetId, text: textDraft };
    descriptionOwner = mediaId;
    const draft = descriptionDrafts[mediaId];
    textEditId = draft?.id ?? currentDescription?.id;
    textTargetId = draft?.targetId ?? currentDescription?.value.targetId ?? mediaId;
    textDraft = draft?.text ?? currentDescription?.value.edited ?? currentDescription?.value.original ?? "";
  }
  function setEditing(value: boolean) {
    mode = value ? "edit" : "read";
    if (!value) return;
    if (view === "description" && currentMediaId) prepareDescription(currentMediaId);
    if (view === "subtitles" && subtitle && !subtitleEditId) editSubtitle();
  }
  function selectView(value: string) {
    view = value;
    if (["bookmarks", "history", "positions"].includes(value)) void onrefresh?.();
    if (editing) setEditing(true);
  }
  async function saveDescription() {
    const savedHistoryKey = draftKey;
    if (!textTargetId) return;
    const owner = descriptionOwner, targetId = textTargetId, draft = textDraft;
    const original = records.find(record => record.id === textEditId);
    const value: Values["text"] = original?.kind === "text" ? { ...original.value, edited: draft } : { targetId, role: "description", language: "", original: "", edited: draft, cues: [] };
    await oncommand({ type: "save", kind: "text", id: textEditId, value });
    if (owner && descriptionDrafts[owner]?.text === draft) delete descriptionDrafts[owner];
    if (descriptionOwner === owner && textTargetId === targetId && textDraft === draft) { histories.delete(savedHistoryKey); historyVersion++; textTargetId = null; mode = "read"; }
  }
  async function saveTitle() {
    if (!currentMedia) return;
    const media = currentMedia;
    const title = (titleDrafts[media.id] ?? media.value.title).trim();
    if (!title) return;
    await oncommand({ type: "save", kind: "media", id: media.id, value: { ...media.value, title } });
    if (titleDrafts[media.id]?.trim() === title) delete titleDrafts[media.id];
  }
  async function importCover(file?: File) {
    const mediaId = currentMediaId;
    if (!file || !mediaId) return;
    try {
      if (file.size > MAX_IMAGE_BYTES) throw new Error(text("Choose a JPEG, PNG or WebP cover below 256 KiB.", "Выберите обложку JPEG, PNG или WebP до 256 КиБ."));
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result)); reader.onerror = reject; reader.readAsDataURL(file);
      });
      if (!validImageDataUrl(dataUrl)) throw new Error(text("Choose a valid JPEG, PNG or WebP cover below 256 KiB.", "Выберите исправную обложку JPEG, PNG или WebP до 256 КиБ."));
      const currentCover = records.find(record => record.kind === "image" && record.value.targetId === mediaId && record.value.role === "cover");
      await oncommand({ type: "save", kind: "image", ...(currentCover ? { id: currentCover.id } : {}), value: { targetId: mediaId, role: "cover", dataUrl } });
    } finally { if (coverInput) coverInput.value = ""; }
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
    view = "notes"; mode = "edit";
  }
  function selectedCueText() { return subtitle ? [...new Set(selectedCues)].sort((first, second) => first - second).map(idx => subtitle.value.cues[idx]?.text ?? "").filter(Boolean).join("\n") : ""; }
</script>

<svelte:window onkeydown={historyShortcut} />

<section data-ui-owner="LibraryPanel" aria-label={text("Library", "Библиотека")}>
  <div class="reader-toolbar">
    <div class="section-tabs"><div class="tab-strip"><UiSegmentedGroup label={text("Recording materials", "Материалы записи")} class="is-compact">
      {#each views as option (option.value)}<UiSegmentedButton label={option.label} text={option.label} path={iconPaths[option.icon]} labelMode="icons" active={view === option.value} onclick={() => selectView(option.value)} />{/each}
    </UiSegmentedGroup></div></div>
    <div class="editor-actions"><UiButton label={text("Bookmark here", "Закладка здесь")} path={iconPaths.bookmarkAdd} variant="icon" disabled={busy || loading || !currentMediaId} onclick={() => action(bookmarkHere)} />
    <UiSegmentedGroup label={text("Recording mode", "Режим записи")} class="is-compact"><UiSegmentedButton label={text("Read", "Читать")} path={iconPaths.library} labelMode="icons" active={!editing} onclick={() => setEditing(false)} /><UiSegmentedButton label={text("Edit", "Править")} path={iconPaths.edit} labelMode="icons" active={editing} onclick={() => setEditing(true)} /></UiSegmentedGroup>
    <div class="draft-actions" class:inactive={!draftKey} inert={!draftKey} aria-hidden={!draftKey}><UiButton label={text("Save edits", "Сохранить правки")} title={text("Save edits", "Сохранить правки")} path={iconPaths.save} variant="icon" type="submit" form={editorFormId + (view === "description" ? "-description" : "-subtitle")} disabled={busy || !draftKey} /><UiButton label={text("Cancel edits", "Отменить правки")} path={iconPaths.close} variant="icon" disabled={busy || !draftKey} onclick={cancelDraft} /><UiButton label={text("Undo", "Отменить изменение")} title="Ctrl+Z" aria-keyshortcuts="Control+Z" path={iconPaths.undo} variant="icon" disabled={busy || !canUndo} onclick={() => moveHistory(false)} /><UiButton label={text("Redo", "Повторить изменение")} title="Ctrl+Shift+Z / Ctrl+Y" aria-keyshortcuts="Control+Shift+Z Control+Y" path={iconPaths.redo} variant="icon" disabled={busy || !canRedo} onclick={() => moveHistory(true)} /></div></div>
    {#if youtube}<div class="material-refresh" class:inactive={!["metadata", "description", "chapters", "subtitles"].includes(view)} inert={!["metadata", "description", "chapters", "subtitles"].includes(view)} aria-hidden={!["metadata", "description", "chapters", "subtitles"].includes(view)}>
      <UiSelect label={text("Material language", "Язык материалов")} value={youtubeLanguage} onchange={event => youtubeLanguage = event.currentTarget.value}>{#each subtitleLanguages as option}<option value={option.value}>{option.label}</option>{/each}</UiSelect>
      <UiButton label={text("Refresh materials", "Обновить материалы")} title={text("Load description, chapters, subtitles and cover again. Local text edits stay saved.", "Повторно загрузить описание, главы, субтитры и обложку. Ваши правки текстов сохранятся.")} path={iconPaths.refresh} variant="icon" disabled={busy || loading || !validSubtitleLanguage(youtubeLanguage)} onclick={() => action(importYouTube)} />
    </div>{/if}
  </div>
  {#if importNotice && importNotice.mediaId === currentMediaId}<p class="material-status" role="status">{importNotice.message}</p>{/if}
  {#if failure}<p class="error" role="alert">{failure}</p>{/if}
  {#if currentMediaId}<EditorTimeline {time} duration={timelineDuration} {points} disabled={busy || loading} {russian} {onseek} onselect={selectPoint} />{/if}
  <div class="library-view" hidden={view !== "metadata"}>
    {#if currentMedia}<div class="metadata-layout">
      <div class="cover-editor">{#if cover?.kind === "image"}<img src={cover.value.dataUrl} alt={text("Recording cover", "Обложка записи")} />{:else}<span class="empty">{text("No cover", "Нет обложки")}</span>{/if}
        {#if editing}<UiButton label={text("Replace cover", "Заменить обложку")} path={iconPaths.upload} text={text("Cover", "Обложка")} disabled={busy} onclick={() => coverInput?.click()} />{/if}
        <input bind:this={coverInput} type="file" accept="image/jpeg,image/png,image/webp" hidden onchange={() => action(() => importCover(coverInput?.files?.[0]))} />
      </div>
      <div class="metadata-fields">
        {#if editing}<form class="title-editor" onsubmit={event => { event.preventDefault(); void action(saveTitle); }}><label class="wide">{text("Title", "Название")}<UiTextInput required maxlength={4096} value={titleDrafts[currentMedia.id] ?? currentMedia.value.title} oninput={event => { if (currentMedia) titleDrafts[currentMedia.id] = event.currentTarget.value; }} /></label><UiButton type="submit" label={text("Save title", "Сохранить название")} path={iconPaths.save} variant="icon" disabled={busy} /></form>{:else}<h3>{currentMedia.value.title}</h3>{/if}
        <p class="source-url">{currentSourceUrl || currentMedia.value.file?.name || text("Local recording", "Локальная запись")}</p>
      </div>
    </div>{/if}
  </div>
  <div class="library-view" hidden={view !== "description"}>
    {#if editing && textTargetId}<form id={editorFormId + "-description"} data-draft-editor class="editor" onsubmit={event => { event.preventDefault(); void action(saveDescription); }}>
      <UiTextArea class="document-editor" aria-label={text("Description", "Описание")} maxlength={1000000} value={textDraft} oninput={event => updateDraft(event.currentTarget.value)} />
      {#if textTargetId !== currentMediaId && textTargetId !== currentSourceId}<span class="empty">{mediaName(textTargetId)}</span>{/if}
    </form>{:else if description}<article class="recording-text">{description.value.edited ?? description.value.original}</article>{:else if currentMediaId}<p class="empty">{text("No description", "Нет описания")}</p>{/if}
  </div>
  <div class="library-view" hidden={view !== "bookmarks"}>
    <ul class="cards">{#each bookmarks as mark (mark.id)}<li><UiButton style="height:auto;white-space:normal" label={String(formatTime(mark.value.time)) + String(!editing && mark.value.label ? ` · ${mark.value.label}` : "")} class="entry" disabled={busy || loading} onclick={() => action(() => onseek(mark.value.time))} text={String(formatTime(mark.value.time)) + String(!editing && mark.value.label ? ` · ${mark.value.label}` : "")} />
      {#if editing}<form class="bookmark-editor" onsubmit={event => { event.preventDefault(); void action(() => oncommand({ type: "save", kind: "bookmark", id: mark.id, value: { ...mark.value, label: bookmarkDrafts[mark.id] ?? mark.value.label } })); }}>
        <UiTextArea aria-label={text("Bookmark description", "Описание закладки")} rows={1} maxlength={4096} value={bookmarkDrafts[mark.id] ?? mark.value.label} oninput={event => bookmarkDrafts[mark.id] = event.currentTarget.value} />
        <UiButton label={(text("Save bookmark", "Сохранить закладку"))} disabled={busy} data-icon-action title={text("Save bookmark", "Сохранить закладку")} type="submit" variant="icon" path={iconPaths["save"]} />
      </form>{/if}
    </li>{/each}</ul>
    {#if !bookmarks.length}<p class="empty">{text("No bookmarks for this recording yet.", "Для этой записи пока нет закладок.")}</p>{/if}
  </div>
  <div class="library-view" hidden={view !== "history"}>
    <label class="search">{text("Search listening history", "Поиск по истории прослушивания")}<UiTextInput type="search" bind:value={historyQuery} oninput={() => { historyLimit = 50; }} /></label>
    <div class="history-groups">{#each history.slice(0, historyLimit) as group (group.mediaId)}<details open={group.mediaId === currentMediaId}>
      <summary><span class="history-heading"><RecordingCover src={recordingCover(library, {mediaId: group.mediaId})} /><span>{group.title}</span></span>{#if group.listenedSeconds >= 60}<small> · ~{Math.max(1, Math.round(group.listenedSeconds / 60))} {text("min listened", "мин прослушано")}</small>{/if}</summary>
      <ul class="cards">{#each group.sessions.slice(0, sessionLimits[group.mediaId] ?? 20) as item (item.id)}<li><UiButton style="height:auto;white-space:normal" label={String(formatTime(item.from)) + " - " + String(formatTime(item.to)) + " · " + String(new Date(item.startedAt).toLocaleDateString(russian ? "ru" : "en"))} class="entry" disabled={busy || loading} onclick={() => action(() => openPosition(item.mediaId, item.from))}>{formatTime(item.from)} - {formatTime(item.to)}<small> · {new Date(item.startedAt).toLocaleDateString(russian ? "ru" : "en")}</small></UiButton></li>{/each}</ul>
      {#if group.sessions.length > (sessionLimits[group.mediaId] ?? 20)}<UiButton label={String(text("Show more", "Показать ещё"))} onclick={() => sessionLimits[group.mediaId] = (sessionLimits[group.mediaId] ?? 20) + 20} text={String(text("Show more", "Показать ещё"))} />{/if}
    </details>{/each}</div>
    {#if history.length > historyLimit}<UiButton label={String(text("Show more", "Показать ещё"))} onclick={() => { historyLimit += 50; }} text={String(text("Show more", "Показать ещё"))} />{/if}
    {#if !history.length}<p class="empty">{historyQuery ? text("No matching recordings.", "Записи не найдены.") : text("Listening history is empty.", "История прослушивания пока пуста.")}</p>{/if}
  </div>
  <div class="library-view" hidden={view !== "positions"}>
    <ul>{#each positions as position (position.id)}<li><UiButton style="height:auto;white-space:normal" label={String(formatTime(position.value.position)) + " · " + String(new Date(position.updatedAt).toLocaleString(russian ? "ru" : "en")) + String(position.value.completed ? text(" · completed", " · завершено") : "")} class="entry" disabled={busy || loading} onclick={() => action(() => onseek(position.value.position))} text={String(formatTime(position.value.position)) + " · " + String(new Date(position.updatedAt).toLocaleString(russian ? "ru" : "en")) + String(position.value.completed ? text(" · completed", " · завершено") : "")} /></li>{/each}</ul>
    {#if matchingPositions.length}
      <p>{text("Matching file copies", "Копии того же файла")}</p>
      <ul>{#each matchingPositions as position (position.id)}<li><UiButton style="height:auto;white-space:normal" label={String(formatTime(position.value.position)) + " · " + String(new Date(position.updatedAt).toLocaleString(russian ? "ru" : "en")) + String(position.value.completed ? text(" · completed", " · завершено") : "")} class="entry" disabled={busy || loading} onclick={() => action(() => onseek(position.value.position))} text={String(formatTime(position.value.position)) + " · " + String(new Date(position.updatedAt).toLocaleString(russian ? "ru" : "en")) + String(position.value.completed ? text(" · completed", " · завершено") : "")} /></li>{/each}</ul>
    {/if}
    {#if !positions.length && !matchingPositions.length}<p class="empty">{text("No saved positions for this item yet.", "Для этого файла пока нет сохранённых позиций.")}</p>{/if}
  </div>
  <div class="library-view" hidden={view !== "chapters"}>
    <div class="actions">
      <UiButton label={(text("Previous chapter", "Предыдущая глава"))} data-icon-action title={text("Previous chapter", "Предыдущая глава")} disabled={busy || loading || !previousChapter} onclick={() => action(() => onseek(previousChapter!.value.start))} variant="icon" path={iconPaths["back"]} />
      <UiButton label={(text("Next chapter", "Следующая глава"))} data-icon-action title={text("Next chapter", "Следующая глава")} disabled={busy || loading || !nextChapter} onclick={() => action(() => onseek(nextChapter!.value.start))} variant="icon" path={iconPaths["forward"]} />
      <UiButton label={(text("New chapter here", "Новая глава здесь"))} data-icon-action title={text("New chapter here", "Новая глава здесь")} disabled={busy || !currentMediaId} onclick={newChapter} variant="icon" path={iconPaths["plus"]} />
    </div>
    {#if currentMediaId && chapterEditorOpen}
      <form onsubmit={event => { event.preventDefault(); void action(saveChapter); }}>
        <label class="wide">{text("Title", "Название")}<UiTextInput required maxlength={4096} bind:value={chapterTitle} oninput={() => { chapterTargetId ??= currentMediaId; }} /></label>
        <label>{text("Start", "Начало")}<UiTextInput class="clock" required placeholder={formatTime(time)} bind:value={chapterStart} /></label>
        <label>{text("End", "Конец")}<UiTextInput class="clock" required placeholder={formatTime(duration)} bind:value={chapterEnd} /></label>
        <UiButton label={(chapterId ? text("Save chapter", "Сохранить главу") : text("Add chapter", "Добавить главу"))} disabled={busy || !chapterTitle.trim()} data-icon-action title={chapterId ? text("Save chapter", "Сохранить главу") : text("Add chapter", "Добавить главу")} type="submit" variant="icon" path={iconPaths["save"]} />
        <UiButton label={(text("Cancel", "Отмена"))} data-icon-action title={text("Cancel", "Отмена")} type="button" disabled={busy} onclick={() => { chapterEditorOpen = false; }} variant="icon" path={iconPaths["close"]} />
      </form>
      {#if chapterTargetId && chapterTargetId !== currentMediaId}<p>{text("Editing a chapter for", "Глава для")} {mediaName(chapterTargetId)}</p>{/if}
    {/if}
    <ol>{#each chapters as chapter (chapter.id)}<li class:current={time >= chapter.value.start && time < chapter.value.end}>
      <UiButton active={time >= chapter.value.start && time < chapter.value.end} style="height:auto;white-space:normal" label={String(formatTime(chapter.value.start)) + " · " + String(chapter.value.title)} class="entry" disabled={busy || loading} onclick={() => action(() => onseek(chapter.value.start))} text={String(formatTime(chapter.value.start)) + " · " + String(chapter.value.title)} />
      <UiButton label={(text("Edit", "Изменить"))} data-icon-action title={text("Edit", "Изменить")} disabled={busy} onclick={() => editChapter(chapter)} variant="icon" path={iconPaths["edit"]} />
    </li>{/each}</ol>
  </div>

  <div class="library-view" hidden={view !== "playlists"}>
    <form onsubmit={event => { event.preventDefault(); void action(async () => { await oncommand({ type: "save", kind: "playlist", value: { title: playlistTitle.trim(), mediaIds: currentMediaId ? [currentMediaId] : [] } }); playlistTitle = ""; }); }}>
      <label class="wide">{text("New playlist", "Новый плейлист")}<UiTextInput required maxlength={4096} bind:value={playlistTitle} /></label>
      <UiButton label={(text("Create", "Создать"))} data-icon-action title={text("Create", "Создать")} disabled={busy || !playlistTitle.trim()} type="submit" variant="icon" path={iconPaths["plus"]} />
    </form>
    {#if playlists.length}
      <div class="actions"><UiSelect label={(text("Playlist", "Плейлист"))} bind:value={playlistId}><option value="">{text("Select a playlist", "Выберите плейлист")}</option>{#each playlists as item (item.id)}<option value={item.id}>{item.value.title}</option>{/each}</UiSelect>
        <UiButton label={(text("Add current item", "Добавить текущий файл"))} data-icon-action title={text("Add current item", "Добавить текущий файл")} disabled={busy || !playlist || !currentMediaId || playlist.value.mediaIds.includes(currentMediaId)} onclick={() => action(() => savePlaylist([...playlist!.value.mediaIds, currentMediaId!]))} variant="icon" path={iconPaths["plus"]} />
      </div>
    {/if}
    {#if playlist}<ol>{#each playlist.value.mediaIds as mediaId, idx}<li>
      <RecordingCover src={recordingCover(library, {mediaId})} /><UiButton style="height:auto;white-space:normal" label={String(mediaName(mediaId))} class="entry" disabled={busy || loading} onclick={() => action(() => onplay(mediaId, playlist!.id))} text={String(mediaName(mediaId))} />
      <UiButton label={(text("Move up", "Выше"))} disabled={busy || idx === 0} onclick={() => action(() => movePlaylistItem(idx, -1))} title={text("Move up", "Выше")} data-icon-action variant="icon" path={iconPaths["arrowUp"]} />
      <UiButton label={(text("Move down", "Ниже"))} disabled={busy || idx === playlist.value.mediaIds.length - 1} onclick={() => action(() => movePlaylistItem(idx, 1))} title={text("Move down", "Ниже")} data-icon-action variant="icon" path={iconPaths["arrowDown"]} />
      <UiButton label={(text("Remove from playlist", "Убрать из плейлиста"))} data-icon-action title={text("Remove from playlist", "Убрать из плейлиста")} disabled={busy} onclick={() => action(() => savePlaylist(playlist!.value.mediaIds.filter((itemMediaId, itemIdx) => itemIdx !== idx)))} variant="icon" path={iconPaths["delete"]} />
    </li>{/each}</ol>{/if}
  </div>

  <div class="library-view" hidden={view !== "notes"}>
    <label class="search">{text("Search all notes", "Поиск по всем заметкам")}<UiTextInput type="search" bind:value={search} /></label>
    <UiButton label={(text("New note here", "Новая заметка здесь"))} data-icon-action title={text("New note here", "Новая заметка здесь")} disabled={busy || !currentMediaId} onclick={newNote} variant="icon" path={iconPaths["plus"]} />
    {#if noteEditorOpen && (currentMediaId || noteTargetId)}<form class="editor" onsubmit={event => { event.preventDefault(); void action(saveNote); }}>
      {#if noteFragment}<blockquote>{noteFragment.quote}</blockquote>{/if}
      <label>{text("Note", "Заметка")}<UiTextArea required maxlength={1000000} bind:value={noteText} oninput={() => { noteTargetId ??= currentMediaId; }} /></label>
      <div class="actions"><UiCheckboxButton compact label={String(text("At time", "На позиции"))} checked={noteTimed} onchange={checked => { noteTimed = checked; }} />
        {#if noteTimed}<UiTextInput class="clock" aria-label={text("Note time", "Время заметки")} placeholder={formatTime(time)} bind:value={noteTime} />{/if}
        <UiButton label={(noteId ? text("Save note", "Сохранить заметку") : text("Add note", "Добавить заметку"))} disabled={busy || !noteText.trim()} data-icon-action title={noteId ? text("Save note", "Сохранить заметку") : text("Add note", "Добавить заметку")} type="submit" variant="icon" path={iconPaths["save"]} />
        <UiButton label={(text("Cancel", "Отмена"))} data-icon-action title={text("Cancel", "Отмена")} type="button" disabled={busy} onclick={() => { noteEditorOpen = false; }} variant="icon" path={iconPaths["close"]} />
      </div>
      {#if noteTargetId && noteTargetId !== currentMediaId}<p>{text("Editing a note for", "Заметка для")} {mediaName(noteTargetId)}</p>{/if}
    </form>{/if}
    <ul>{#each notes as note (note.id)}<li>
      <UiButton style="height:auto;white-space:normal" label={(search ? String(mediaName(note.value.targetId)) + " · " : "") + String(note.value.time !== null ? `${formatTime(note.value.time)} · ` : "") + String(note.value.text) + (note.value.fragment ? String(note.value.fragment.quote) : "")} class="entry note" disabled={busy || loading} onclick={() => action(() => openNote(note))}>{#if search}{mediaName(note.value.targetId)} · {/if}{note.value.time !== null ? `${formatTime(note.value.time)} · ` : ""}{note.value.text}{#if note.value.fragment}<blockquote>{note.value.fragment.quote}</blockquote>{/if}</UiButton>
      <UiButton label={(text("Edit", "Изменить"))} data-icon-action title={text("Edit", "Изменить")} disabled={busy} onclick={() => editNote(note)} variant="icon" path={iconPaths["edit"]} />
    </li>{/each}</ul>
    {#if alternativeNotes.length}<UiButton label={String(text("Other note versions", "Другие версии заметок")) + " · " + String(alternativeNotes.length)} type="button" class="secondary" active={(showNoteVersions)} onclick={() => { showNoteVersions = !showNoteVersions; }} text={String(text("Other note versions", "Другие версии заметок")) + " · " + String(alternativeNotes.length)} /><div hidden={!showNoteVersions}>
      <p>{text("All versions stay in the data archive. Edit and save a version to make it current.", "Все версии сохраняются в архиве данных. Измените и сохраните нужную версию, чтобы сделать её текущей.")}</p>
      <ul>{#each alternativeNotes as note}<li><span class="note">{new Date(note.updatedAt).toLocaleString(russian ? "ru" : "en")} · {note.value.text}</span><UiButton label={String(text("Edit this version", "Изменить эту версию"))} disabled={busy} onclick={() => editNote(note)} text={String(text("Edit this version", "Изменить эту версию"))} /></li>{/each}</ul>
    </div>{/if}
  </div>

  <div class="library-view subtitle-workspace" hidden={view !== "subtitles"}>
    <div class="subtitle-toolbar">
      {#if subtitle && (!(editing && subtitleEditId) || subtitleTracks.length > 1)}<div class="track-choice"><UiSelect label={text("Subtitle track", "Дорожка субтитров")} value={subtitle.id} onchange={event => { subtitleId = event.currentTarget.value; cueLimit = 100; }}>
        {#each subtitleTracks as item (item.id)}<option value={item.id}>{subtitleLanguageLabel(item.value.language, russian)}{item.value.edited !== null ? text(" · edited", " · изменено") : ""}</option>{/each}
      </UiSelect></div>{/if}
      {#if subtitles.length > subtitleTracks.length || allSubtitleLanguages}<UiButton label={allSubtitleLanguages ? text("Preferred languages", "Предпочитаемые языки") : text("Other languages", "Другие языки")} path={iconPaths.globe} variant="icon" active={allSubtitleLanguages} onclick={() => { allSubtitleLanguages = !allSubtitleLanguages; }} />{/if}
      <UiButton label={text("Import SRT / VTT", "Импорт SRT / VTT")} title={text("Import subtitles in the selected material language", "Импорт субтитров на выбранном языке материалов")} disabled={busy || !currentMediaId} onclick={() => subtitleInput.click()} variant="icon" path={iconPaths.upload} />
      <input hidden type="file" accept=".srt,.vtt,text/vtt,application/x-subrip" bind:this={subtitleInput} onchange={() => void action(() => importSubtitles(subtitleInput.files?.[0]))} />
      {#if subtitle && !(editing && subtitleEditId)}<SegmentedControl label={text("Subtitle view", "Вид субтитров")} value={subtitleView} options={[{ value: "cues", label: text("Lines", "Строки") }, { value: "original", label: text("Original", "Исходник") }]} onchange={value => subtitleView = value} />
        <UiButton label={text("Copy selected lines", "Копировать выбранные строки")} disabled={!selectedCues.length} onclick={() => action(() => copyText(selectedCueText()))} variant="icon" path={iconPaths.copy} />
        <UiButton label={text("Note for selected lines", "Заметка к выбранным строкам")} disabled={!selectedCues.length} onclick={commentOnCues} variant="icon" path={iconPaths.note} />
        {#if selectedCues.length}<small>{selectedCues.length}</small>{/if}
      {/if}
    </div>
    {#if editing && subtitleEditId}<form id={editorFormId + "-subtitle"} data-draft-editor class="editor" onsubmit={event => { event.preventDefault(); void action(saveSubtitle); }}>
      <div class="subtitle-toolbar subtitle-editor-toolbar"><div class="track-choice"><UiSelect label={text("Subtitle language", "Язык субтитров")} bind:value={subtitleLanguage}>{#each languageOptions($subtitlePreferences.preferred, [subtitleLanguage], russian) as option}<option value={option.value}>{option.label}</option>{/each}</UiSelect></div>
      </div>
      <UiTextArea class="document-editor" aria-label={text("Subtitle source SRT / VTT", "Исходник субтитров SRT / VTT")} required maxlength={1000000} spellcheck="false" value={subtitleSource} oninput={event => updateDraft(event.currentTarget.value)} />
    </form>
    {:else if subtitle}
      {#if subtitleView === "cues"}<div class="reader-scroll"><ul class="cues">{#each subtitle.value.cues.slice(0, cueLimit) as cue, idx}<li class:current={time >= cue.start && time < cue.end}>
        <UiCheckboxButton compact label={text("Select line " + String(idx + 1), "Выбрать строку " + String(idx + 1))} checked={selectedCues.includes(idx)} onchange={checked => selectedCues = checked ? [...selectedCues, idx] : selectedCues.filter(value => value !== idx)} text="" />
        <UiButton label={formatTime(cue.start)} class="cue-time" disabled={busy || loading} onclick={() => action(() => onseek(cue.start))} text={formatTime(cue.start)} /><span class="cue-text">{cue.text}</span>
      </li>{/each}</ul>{#if cueLimit < subtitle.value.cues.length}<UiButton label={text("Show 100 more", "Ещё 100 строк")} onclick={() => { cueLimit += 100; }} text={text("Show 100 more", "Ещё 100 строк")} />{/if}</div>
      {:else}<pre class="reader-scroll subtitle-original">{subtitle.value.original}</pre>{/if}
    {:else}<p class="empty">{text("No downloaded subtitles", "Скачанных субтитров пока нет")}</p>{/if}
  </div>
  <div class="library-view" hidden={view !== "comments"}>
    {#if youtube}<div class="actions"><UiButton label={String(text("Comments", "Комментарии"))} disabled={busy || loading} onclick={() => action(() => loadComments(50))} path={iconPaths["download"]} text={String(text("Comments", "Комментарии"))} />
      {#if commentMediaId === currentMediaId && commentLimit < 200}<UiButton label={String(text("More", "Ещё"))} disabled={busy} onclick={() => action(() => loadComments(commentLimit === 50 ? 100 : 200))} text={String(text("More", "Ещё"))} />{/if}
      <UiButton label={String(text("Save selected", "Сохранить выбранные")) + (selectedComments.length ? String(selectedComments.length) : "")} disabled={busy || !selectedComments.length} onclick={() => action(saveComments)} path={iconPaths["save"]}>{text("Save selected", "Сохранить выбранные")}{#if selectedComments.length}<small>{selectedComments.length}</small>{/if}</UiButton>
    </div>{/if}
    <div class="comment-cards">{#each comments as comment (comment.id)}<article>
      <div class="actions"><UiCheckboxButton compact label={String(comment.author || text("Comment", "Комментарий"))} checked={(selectedComments.includes(comment.id))} onchange={checked => selectedComments = checked ? [...selectedComments, comment.id] : selectedComments.filter(id => id !== comment.id)} />
        <UiButton label={(text("Copy comment", "Копировать комментарий"))} data-icon-action title={text("Copy comment", "Копировать комментарий")} onclick={() => action(() => copyText(comment.text))} variant="icon" path={iconPaths["copy"]} />
        <UiButton label={(text("Copy comment link", "Копировать ссылку комментария"))} data-icon-action title={text("Copy comment link", "Копировать ссылку комментария")} onclick={() => action(() => copyText(comment.url))} variant="icon" path={iconPaths["link"]} />
      </div><p class="recording-text">{comment.text}</p>
    </article>{/each}
    {#each savedComments as comment (comment.id)}<article>
      {#if editing}<form class="editor" onsubmit={event => { event.preventDefault(); void action(() => oncommand({ type: "save", kind: "text", id: comment.id, value: { ...comment.value, edited: commentDrafts[comment.id] ?? comment.value.edited ?? comment.value.original } })); }}>
        <UiTextArea aria-label={text("Saved comment", "Сохранённый комментарий")} maxlength={1000000} value={commentDrafts[comment.id] ?? comment.value.edited ?? comment.value.original} oninput={event => commentDrafts[comment.id] = event.currentTarget.value} />
        <UiButton label={(text("Save comment", "Сохранить комментарий"))} data-icon-action title={text("Save comment", "Сохранить комментарий")} disabled={busy} type="submit" variant="icon" path={iconPaths["save"]} />
      </form>{:else}<p class="recording-text">{comment.value.edited ?? comment.value.original}</p>{/if}
      <UiButton label={(text("Copy saved comment", "Копировать сохранённый комментарий"))} data-icon-action title={text("Copy saved comment", "Копировать сохранённый комментарий")} onclick={() => action(() => copyText(comment.value.edited ?? comment.value.original))} variant="icon" path={iconPaths["copy"]} /><small>{text("Saved", "Сохранён")}</small>
    </article>{/each}</div>
    {#if !comments.length && !savedComments.length}<p class="empty">{text("No comments loaded", "Комментарии не загружены")}</p>{/if}
  </div>
  {#if !currentMediaId}<p>{text("Open a recording", "Откройте запись")}</p>{/if}
</section>

<style>
  .history-heading { display: inline-flex; vertical-align: top; align-items: start; gap: 8px; max-width: calc(100% - 20px); }
  .history-heading > span { min-width: 0; overflow-wrap: anywhere; }
  section { min-width: 0; }
  .draft-actions, .editor-actions { display: flex; align-items: center; gap: 3px; }
  .inactive { visibility: hidden; }
  .tab-strip { width: max-content; }
  .reader-toolbar { position: sticky; top: calc(var(--app-nav-height) + env(safe-area-inset-top)); z-index: 5; background: var(--ui-surface); padding: 3px 0; }
  .reader-toolbar, .subtitle-toolbar { display: flex; flex-wrap: wrap; align-items: center; gap: 4px; margin-bottom: 6px; }
  .section-tabs { flex-basis: 100%; min-width: 0; max-width: 100%; overflow-x: auto; }
  .material-refresh { display: flex; align-items: center; gap: 4px; margin-left: auto; max-width: 210px; }
  .track-choice { min-width: 130px; max-width: 260px; flex: 0 1 220px; }
  .material-status { font-size: 10px; color: var(--ui-text-muted); margin: 2px 0 6px; }
  form, .actions { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 8px; margin-top: 8px; }

  label { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; font-size: 12px; color: var(--ui-text-muted, #aaa); }
  .wide { flex: 1; min-width: 180px; }
  :global([data-ui-owner="LibraryPanel"]) :global(.clock) { width: 84px; }
  p, li { font-size: 12px; line-height: 1.45; color: var(--ui-text, #bbb); }
  p { margin: 8px 0; }
  ul, ol { padding: 0; margin: 8px 0 0; list-style: none; }
  li { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; margin-top: 4px; overflow-wrap: anywhere; }
  :global([data-ui-owner="LibraryPanel"]) :global(.entry) { text-align: start; flex: 1; min-width: 120px; }
  .editor { display: grid; gap: 6px; margin-top: 0; }
  .editor > label { display: block; }
  :global([data-ui-owner="LibraryPanel"]) :global(.document-editor) { height: clamp(180px, calc(100dvh - 380px), 800px); }
  .editor .actions, .editor .subtitle-toolbar { margin: 0; }
  .subtitle-editor-toolbar { display: grid; grid-template-columns: minmax(0, 1fr); }
  .subtitle-editor-toolbar .track-choice { min-width: 0; max-width: none; }
  .reader-scroll, article.recording-text { max-height: calc(100dvh - 270px); min-height: 160px; overflow: auto; }
  .metadata-layout { display: grid; grid-template-columns: minmax(120px, 200px) minmax(0, 1fr); align-items: start; gap: 12px; }
  .cover-editor { display: grid; justify-items: start; gap: 6px; }
  .cover-editor img { max-width: 100%; max-height: 280px; object-fit: contain; }
  .metadata-fields { min-width: 0; }
  .metadata-fields h3 { font-size: 14px; font-weight: 500; margin: 0; }
  .title-editor { margin: 0; align-items: end; }
  .title-editor .wide { display: grid; }
  .source-url { color: var(--ui-text-muted); overflow-wrap: anywhere; }

  :global([data-ui-owner="LibraryPanel"]) :global(.note), :global([data-ui-owner="LibraryPanel"]) :global(.recording-text), :global([data-ui-owner="LibraryPanel"]) :global(blockquote), :global([data-ui-owner="LibraryPanel"]) :global(pre) { white-space: pre-wrap; overflow-wrap: anywhere; }
  .recording-text { font-size: 13px; line-height: 1.55; }
  .cards { display: grid; gap: 4px; }
  .cards li, .comment-cards article { padding: 6px 8px; border-radius: 4px; background: var(--ui-subtle-surface); }
  .bookmark-editor { flex: 1; margin: 0; }
  .history-groups details { margin-top: 6px; }
  summary { padding: 6px 0; cursor: pointer; font-size: 12px; }
  small { color: var(--ui-text-muted); font-size: 10px; font-weight: normal; }
  .comment-cards { display: grid; gap: 6px; margin-top: 6px; }
  .comment-cards .actions { margin-top: 0; }
  .comment-cards article > small { margin-left: 6px; }
  blockquote { margin: 6px 0; padding: 6px 8px; border-radius: 4px; background: var(--ui-control-surface); font-size: 12px; }
  .search { margin: 8px 0; }
  .cues { margin-top: 0; }
  .cues .current { background: var(--ui-selected-surface); color: var(--ui-accent); }
  :global([data-ui-owner="LibraryPanel"]) :global(.cue-time) { flex: 0 0 auto; }
  .cue-text { flex: 1; min-width: 120px; white-space: pre-wrap; }
  pre { font-size: 12px; }
  .subtitle-original { margin: 0; }
  .error { color: #ffb3a7; }
  .empty { color: #888; }
  :global([data-ui-owner="LibraryPanel"]) :global(.secondary) { margin-top: 8px; }
  @media (max-width: 540px) { .metadata-layout { grid-template-columns: minmax(0, 1fr); } .cover-editor img { max-height: 150px; } .material-refresh { margin-left: 0; } }
</style>
