<script module lang="ts">
  /** Chapters from timestamps are tried once per recording and origin in this window, also when the Player details and the Editor both show the recording. */
  const chapterAttempts = new Set<string>();
</script>

<script lang="ts">
  import { formatDateTime } from "@karatala/karatala-ts/date-format";
  import { dateFormat } from "./date-format";
  import { localization } from "./localization";
  import { registerApplicationWriter } from "./application-writes";
  import { timestampChapters } from "./timestamp-import";
  import AudioEffects from "./AudioEffects.svelte";
  import TranscriptionPanel from "./TranscriptionPanel.svelte";
  import MarkerRow from "./MarkerRow.svelte";
  import FloatingAction from "./FloatingAction.svelte";
  import UiSwipeAction from "@karatala/ui-rachana/UiSwipeAction.svelte";
  import UiMiniPopup from "@karatala/ui-rachana/UiMiniPopup.svelte";
  import UiContextMenu from "@karatala/ui-rachana/UiContextMenu.svelte";
  import { timelineMarkerColors } from "./timeline-colors";
  import { markerClipboardText, parseMarkerClipboard } from "./marker-clipboard";
  import RelinkFile from "./RelinkFile.svelte";
  import { dismissNoticeOwner, dismissUndo, noticeOwner, notifyError, notifyUndo, updateUndoOffset } from "./notices";
  import { cachedComments, commentAutoload, createCommentLoader, meteredConnection, storeComments } from "./comment-cache";
  import { emojiHeavy } from "./comment-filter";
  import { chapterCandidate, chaptersDismissed, dismissChapters, minimumAutoChapters, type ChapterCandidate } from "./auto-chapters";
  import { recordException } from "./app-log";
  import { copySourceLink } from "./source-clipboard";
  import { Capacitor } from "@capacitor/core";
  import type { PlaybackState, PlaybackCommand } from "./playback";
  import ErrorNotice from "./ErrorNotice.svelte";
  import BusyButton from "./BusyButton.svelte";
  import { EditorAutosave, type AutosaveState } from "./editor-autosave";
  import Icon from "./Icon.svelte";
  import { DraftHistory } from "./draft-history";
  import EditorTimeline from "./EditorTimeline.svelte";
  import { editorPoints } from "./editor-timeline";
  import { linkedParts } from "./details-tabs";
  import { queueFollow } from "./queue-follow";

  import { iconPaths } from "./icon-paths";
  import UiCheckboxButton from "@karatala/ui-rachana/UiCheckboxButton.svelte";
  import TextEditor from "./TextEditor.svelte";
  import UiButton from "@karatala/ui/UiButton.svelte";
  import UiSelect from "@karatala/ui-rachana/UiSelect.svelte";
  import UiTextArea from "@karatala/ui-rachana/UiTextArea.svelte";
  import UiTextInput from "@karatala/ui-rachana/UiTextInput.svelte";
  import UiSegmentedButton from "@karatala/ui-rachana/UiSegmentedButton.svelte";
  import UiSegmentedGroup from "@karatala/ui-rachana/UiSegmentedGroup.svelte";
  import SegmentedControl from "./SegmentedControl.svelte";
  import { tick, untrack, onDestroy, onMount } from "svelte";
  import { MAX_IMAGE_BYTES, validImageDataUrl, type Library, type LibraryRecord, type Values } from "./data/model";
  import { primaryRecords, type LibraryCommand } from "./library";
  import { inferRecordingAlbum, playlistTitlesByMedia } from "./playlist-view";
  import { validSubtitleLanguage, savedCommentEditorText, youtubeCommentRecord, type YouTubeComment } from "./youtube-library";
  import { requestLibrary } from "./library-client";
  import { formatTime } from "./playback";
  import { authorSuggestions, cleanAuthor, maxAuthorLength } from "./authors";
  import { parseSubtitles, parseTime, TimedTextError, timedTextError } from "./timed-text";
  import { languageOptions, preferredSubtitleTracks, primarySubtitleLanguage, subtitleLanguageLabel, subtitlePreferences } from "./subtitle-preferences";

  let { library, currentMediaId, time, seekTime, seekPending = false, seekDisabled, duration, loading, oncommand, onseek, onplay, onrefresh, focusedRecordId = null, focusRequest = 0, mode = $bindable("read"), active = true, bottomOffset = 0, headingHeight = 0, playbackState, onplaybackcommand, embedded = false, shownView, counts = $bindable({}), oneditor, onopenlink }: {
    active?: boolean;
    /** The details tabs under the Player: no own tabs, cover, title fields or timeline; the pencil opens the full Editor on the same tab. */
    embedded?: boolean;
    /** The tab that the Player details show. */
    shownView?: string;
    /** The counts of the tabs, for the details tabs of the Player; undefined where nothing is counted. */
    counts?: Record<string, number | undefined>;
    oneditor?: (view: string, edit: boolean) => void;
    /** Opens a web link of a description or a comment; without it links stay plain text. */
    onopenlink?: (url: string) => void;
    bottomOffset?: number;
    headingHeight?: number;
    playbackState?: PlaybackState;
    onplaybackcommand?: (command: PlaybackCommand) => Promise<unknown>;
    library: Library;
    currentMediaId: string | null;
    time: number;
    seekTime?: number;
    seekPending?: boolean;
    seekDisabled?: boolean;
    duration: number;
    loading: boolean;
    oncommand: (command: LibraryCommand) => Promise<unknown>;
    onseek: (time: number) => Promise<unknown> | void;
    onplay: (mediaId: string, playlistId?: string, time?: number) => Promise<unknown> | void;
    onrefresh?: () => Promise<unknown> | void;
    focusedRecordId?: string | null;
    focusRequest?: number;
    mode?: "read" | "edit";
  } = $props();
  const russian = $derived($localization.language === "ru");
  const transcriptionSupported = Boolean(window.shravanamDesktopHost || window.shravanamBunHost) || (Capacitor.getPlatform() === "android" && Capacitor.isPluginAvailable("ShravanamMediaTools"));
  const text = (english: string, translation: string) => russian ? translation : english;
  const histories = new Map<string, DraftHistory>();
  let historyVersion = $state(0);
  const historyBindings = new Map<string, (value: string) => void>();
  let historyFocus = $state<{ key: string; mediaId: string | null; view: string } | null>(null);
  let autosaveState = $state<AutosaveState>({ pending: 0, saving: false, error: null });
  const autosave = new EditorAutosave(state => { autosaveState = state; });
  onDestroy(registerApplicationWriter(async () => { await autosave.finish(); if (autosaveState.error || autosaveState.pending || busy || chapterImport || noteEditorOpen && !noteId && noteText.trim() || chapterEditorOpen && !chapterId && chapterTitle.trim()) throw new Error(text("Finish or save editor changes before continuing.", "Завершите или сохраните правки редактора перед продолжением.")); }));
  onDestroy(() => { void autosave.finish(); });
  function flushHidden() { if (document.hidden) void autosave.finish(); }
  let busy = $state(false);
  // Names the long toolbar operation that shows the spinner; empty for other actions.
  let busyAction = $state("");
  let chapterImport = $state<string | null>(null);
  let chapterSequence = Date.now();
  const localChapterSupported = Capacitor.getPlatform() === "android" && Capacitor.isPluginAvailable("ShravanamMediaTools");
  onDestroy(() => { if (chapterImport) void requestLibrary({ type: "cancel-local-chapters", requestId: chapterImport }).catch(console.error); });
  let failure = $state("");
  let materialsFailure = $state<{ mediaId: string; language: string; message: string } | null>(null);
  let view = $state("description");
  const editing = $derived(mode === "edit");
  const editableView = $derived(view !== "effects");
  let timelineHeight = $state(0);
  let toolbarHeight = $state(0);
  let metadataHeight = $state(0);
  const addressNotice = noticeOwner();
  let copiedAddress = $state("");
  let copyingAddress = $state(false);
  onDestroy(() => dismissNoticeOwner(addressNotice));
  $effect(() => {
    if (!copiedAddress) return;
    const timer = setTimeout(() => { copiedAddress = ""; }, 1600);
    return () => clearTimeout(timer);
  });
  let panelWidth = $state(0);
  const toolbarButtonSize = $derived(panelWidth > 0 && panelWidth < 320 ? "small" : "medium");
  let panelElement: HTMLElement;
  let dockBox = $state({ left: 0, width: 0 });
  $effect(() => {
    if (embedded) return;
    const measure = () => { const box = panelElement.getBoundingClientRect(); dockBox = { left: box.left, width: box.width }; };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(panelElement);
    window.addEventListener("resize", measure);
    return () => { observer.disconnect(); window.removeEventListener("resize", measure); };
  });
  let readerToolbar: HTMLDivElement;
  let timelineDock = $state<HTMLDivElement>();
  let subtitleEditor: ReturnType<typeof TextEditor> | undefined = $state();
  let textDraft = $state("");
  let textEditId = $state<string | undefined>();
  const descriptionIdPrefix = "text-" + Array.from(crypto.getRandomValues(new Uint8Array(16)), value => value.toString(16).padStart(2, "0")).join("") + "-";
  let descriptionSequence = 0;
  let textTargetId = $state<string | null>(null);
  let bookmarkDrafts = $state<Record<string, string>>({});
  let showCommentPreview = $state(false);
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
  let noteForm = $state<HTMLFormElement>();
  let chapterForm = $state<HTMLFormElement>();
  let noteId = $state<string | undefined>();
  let noteTargetId = $state<string | null>(null);
  let noteText = $state("");
  let noteTimed = $state(true);
  let noteTime = $state("");
  let search = $state("");
  let chapterId = $state<string | undefined>();
  let chapterTargetId = $state<string | null>(null);
  let chapterTitle = $state("");
  let chapterStart = $state("");
  let chapterEnd = $state("");
  let subtitleId = $state("");
  let subtitleEditId = $state("");
  let subtitleSource = $state("");
  let subtitleLanguage = $state(primarySubtitleLanguage($subtitlePreferences));
  let youtubeLanguage = $state(primarySubtitleLanguage($subtitlePreferences));
  let allSubtitleLanguages = $state(false);
  let titleDrafts = $state<Record<string, string>>({});
  let albumDrafts = $state<Record<string, string>>({});
  let albumInput = $state<HTMLInputElement>();
  let authorDrafts = $state<Record<string, string>>({});
  let authorInput = $state<HTMLInputElement>();
  let coverInput = $state<HTMLInputElement>();
  let descriptionDrafts: Record<string, { id?: string; targetId: string; text: string }> = {};
  let subtitleDrafts: Record<string, { targetId: string; text: string; language: string }> = {};
  let descriptionOwner = $state<string | null>(null);
  let importNotice = $state<{ mediaId: string; message: string } | null>(null);
  let subtitleTargetId = $state<string | null>(null);
  let cueLimit = $state(100);
  let subtitleInput = $state<HTMLInputElement>();
  const records = $derived(primaryRecords(library));
  const media = $derived(records.filter(record => record.kind === "media"));
  const currentMedia = $derived(media.find(item => item.id === currentMediaId));
  const playlistTitles = $derived(playlistTitlesByMedia(records));
  const automaticAlbum = $derived(currentMedia ? inferRecordingAlbum(currentMedia.value.title, playlistTitles.get(currentMedia.id)) : "");
  const albumLabel = $derived(text("Album (playlist)", "Альбом (плейлист)"));
  const authorLabel = $derived(text("Author", "Автор"));
  const authorChoices = $derived(currentMedia && editing ? authorSuggestions(library, currentMedia.id).filter(name => name !== (authorDrafts[currentMedia!.id] ?? currentMedia!.value.author ?? "")) : []);
  const cover = $derived(records.find(record => record.kind === "image" && record.value.targetId === currentMediaId && record.value.role === "cover"));
  let failedCover = $state("");
  const coverImage = $derived(cover?.kind === "image" && cover.value.dataUrl !== failedCover ? cover.value.dataUrl : "");
  const currentSourceId = $derived(media.find(item => item.id === currentMediaId)?.value.sourceId);
  const currentSourceUrl = $derived(records.find((record): record is Extract<LibraryRecord, { kind: "source" }> => record.kind === "source" && record.id === currentSourceId)?.value.url ?? "");
  const showMetadata = $derived(!!currentMedia && (editing || !!coverImage || !!currentSourceUrl || !!currentMedia?.value.album || !!currentMedia?.value.author || !!automaticAlbum));
  const youtube = $derived(records.some(record => record.kind === "source" && record.id === currentSourceId && /^https:\/\/www\.youtube\.com\/watch\?v=[\w-]{11}$/.test(record.value.url)));
  const bookmarks = $derived(records.filter(record => record.kind === "bookmark").filter(record => record.value.mediaId === currentMediaId).sort((first, second) => first.value.time - second.value.time));
  const chapters = $derived(records.filter((record): record is Extract<LibraryRecord, { kind: "chapter" }> => record.kind === "chapter" && record.value.mediaId === currentMediaId).sort((first, second) => first.value.start - second.value.start));
  const displayTime = $derived(seekTime ?? time);
  const currentTarget = $derived(!!currentMediaId && playbackState?.libraryMediaId === currentMediaId);
  const navigationDisabled = $derived(busy || (seekDisabled ?? loading));
  const previousChapter = $derived(chapters.filter(chapter => chapter.value.start < displayTime - 0.5).at(-1));
  const nextChapter = $derived(chapters.find(chapter => chapter.value.start > displayTime + 0.5));
  const noteQuery = $derived(search.trim().toLocaleLowerCase());
  const notes = $derived(records.filter((record): record is Extract<LibraryRecord, { kind: "note" }> => record.kind === "note" && (noteQuery ? record.value.text.toLocaleLowerCase().includes(noteQuery) : record.value.targetId === currentMediaId || record.value.targetId === currentSourceId)).sort((first, second) => (first.value.time ?? Infinity) - (second.value.time ?? Infinity) || second.updatedAt - first.updatedAt));
  const noteGroups = $derived.by(() => {
    const groups = new Map<string, typeof notes>();
    const sourceOwners = new Map<string, string>();
    if (noteQuery) for (const item of media) {
      if (item.value.sourceId && !sourceOwners.has(item.value.sourceId)) sourceOwners.set(item.value.sourceId, item.id);
    }
    for (const note of notes) {
      const target = noteQuery ? sourceOwners.get(note.value.targetId) ?? note.value.targetId : currentMediaId ?? "";
      const group = groups.get(target);
      if (group) group.push(note);
      else groups.set(target, [note]);
    }
    return groups;
  });
  const alternativeNotes = $derived(library.records.filter((record): record is Extract<LibraryRecord, { kind: "note" }> => record.kind === "note" && !records.includes(record) && notes.some(note => note.id === record.id)));
  const positions = $derived(records.filter((record): record is Extract<LibraryRecord, { kind: "progress" }> => record.kind === "progress" && record.value.mediaId === currentMediaId).sort((first, second) => second.updatedAt - first.updatedAt));
  const subtitles = $derived(records.filter((record): record is Extract<LibraryRecord, { kind: "text" }> => record.kind === "text" && (record.value.targetId === currentMediaId || record.value.targetId === currentSourceId) && ["subtitle", "transcript"].includes(record.value.role)));
  const subtitleTracks = $derived(preferredSubtitleTracks(subtitles, $subtitlePreferences.preferred, allSubtitleLanguages, subtitleId));
  const subtitle = $derived(subtitles.find(record => record.id === subtitleId) ?? subtitleTracks[0]);
  const subtitleLanguages = $derived(languageOptions($subtitlePreferences.preferred, subtitles.map(item => item.value.language), russian));
  const description = $derived(records.find((record): record is Extract<LibraryRecord, { kind: "text" }> => record.kind === "text" && record.value.role === "description" && (record.value.targetId === currentMediaId || record.value.targetId === currentSourceId)));
  const savedComments = $derived(records.filter((record): record is Extract<LibraryRecord, { kind: "text" }> => record.kind === "text" && record.value.role === "comment" && (record.value.targetId === currentMediaId || record.value.targetId === currentSourceId)));
  const previewVisible = $derived(showCommentPreview && commentMediaId === currentMediaId);
  const comments = $derived(previewVisible && youtube ? commentPreview.filter(comment => currentMediaId && (comment.url === currentSourceUrl || comment.url.startsWith(`${currentSourceUrl}&lc=`)) && youtubeCommentRecord(currentMediaId, comment, library) !== null) : []);
  // Comments with more emoji than letters and digits stay out of the list until the person opens them; a marked comment always stays.
  let showHiddenComments = $state(false);
  const hiddenComments = $derived(comments.filter(comment => !selectedComments.includes(comment.id) && emojiHeavy(comment.text)));
  const shownComments = $derived(showHiddenComments ? comments : comments.filter(comment => !hiddenComments.includes(comment)));
  const views = $derived([
    { value: "description", label: text("Description", "Описание"), icon: "description" as const },
    { value: "subtitles", label: text("Subtitles", "Субтитры"), icon: "subtitles" as const },
    { value: "bookmarks", label: text("Bookmarks", "Закладки"), icon: "bookmark" as const },
    { value: "notes", label: text("Notes", "Заметки"), icon: "note" as const },
    { value: "chapters", label: text("Chapters", "Главы"), icon: "chapter" as const },
    { value: "comments", label: text("Comments", "Комментарии"), icon: "comment" as const },
    { value: "effects", label: text("Effects", "Эффекты"), icon: "effects" as const },
  ]);
  // A count beside the icon where there is something to count (subtitles count tracks), "99+" above 99; the tooltip and the accessible name keep the full number. An empty tab is dimmed but still opens.
  const savedNoteCount = $derived(records.filter(record => record.kind === "note" && (record.value.targetId === currentMediaId || record.value.targetId === currentSourceId)).length);
  const viewCounts = $derived<Record<string, number | undefined>>({ description: (description?.value.edited ?? description?.value.original ?? "").trim() ? undefined : 0, subtitles: subtitles.length, bookmarks: bookmarks.length, notes: savedNoteCount, chapters: chapters.length, comments: savedComments.length + comments.length - hiddenComments.length });
  $effect(() => { counts = viewCounts; });
  $effect(() => { if (embedded && shownView && shownView !== untrack(() => view)) selectView(shownView); });
  function viewTab(option: { value: string; label: string }) {
    const count = viewCounts[option.value];
    const shown = count === undefined || count === 0 ? "" : count > 99 ? "99+" : String(count);
    const label = count === undefined ? option.label : `${option.label}: ${count}`;
    return { label, text: panelWidth >= 740 ? [option.label, shown].filter(Boolean).join(" ") : shown || undefined, empty: count === 0 };
  }
  let previousSubtitle = "";
  $effect(() => { const id = subtitle?.id ?? ""; if (id !== previousSubtitle) { selectedCues = []; previousSubtitle = id; } });
  $effect(() => { currentMediaId; youtubeLanguage = primarySubtitleLanguage($subtitlePreferences); allSubtitleLanguages = false; showHiddenComments = false; });
  // Comments come by themselves (src/comment-cache.ts): the cache of this device shows them at once, also offline; a missing or day-old entry is loaded quietly in the background.
  const commentLoader = createCommentLoader();
  const commentKey = (url: string) => { try { return new URL(url).searchParams.get("v") ?? ""; } catch { return ""; } };
  $effect(() => {
    const mediaId = currentMediaId, key = youtube ? commentKey(currentSourceUrl) : "";
    untrack(() => {
      if (!mediaId || !key || commentMediaId === mediaId) return;
      const cached = cachedComments(key);
      if (cached) { commentMediaId = mediaId; commentLimit = 50; commentPreview = cached.comments; selectedComments = []; showCommentPreview = true; }
      if (cached && !cached.stale || !commentAutoload() || meteredConnection() || navigator.onLine === false) return;
      commentLoader.load(key, async () => (await requestLibrary({ type: "youtube-comments", mediaId, limit: 50 })).comments, loaded => {
        storeComments(key, loaded);
        // A longer list that the person asked for with More stays.
        if (currentMediaId !== mediaId || commentMediaId === mediaId && commentLimit > 50) return;
        if (commentMediaId !== mediaId) selectedComments = [];
        commentMediaId = mediaId; commentLimit = 50; commentPreview = loaded; showCommentPreview = true;
        selectedComments = selectedComments.filter(id => loaded.some(comment => comment.id === id));
      });
    });
  });
  // Chapters from timestamps (src/auto-chapters.ts): without chapters they are added with Undo, with chapters the Chapters tab only offers them.
  const chapterNotice = noticeOwner();
  onDestroy(() => dismissUndo(chapterNotice));
  $effect(() => updateUndoOffset(chapterNotice, noticeOffset));
  let chapterSuggestion = $state<{ mediaId: string; candidate: ChapterCandidate; count: number } | null>(null);
  let addingChapters = false;
  const chapterLength = $derived(currentTarget ? duration : 0);
  const chapterOriginLabel = (candidate: ChapterCandidate) => candidate.origin.kind === "description" ? text("description", "описания") : text("comment", "комментария");
  $effect(() => {
    const mediaId = currentMediaId, descriptionText = description?.value.edited ?? description?.value.original ?? "", length = chapterLength, existing = chapters.map(chapter => chapter.value.start);
    const sources = [...savedComments.map(comment => ({ id: comment.id, text: comment.value.edited ?? comment.value.original })), ...comments.map(comment => ({ id: comment.id, text: comment.text }))];
    untrack(() => {
      if (!mediaId || loading || addingChapters || chaptersDismissed(mediaId)) { chapterSuggestion = null; return; }
      const candidate = chapterCandidate(descriptionText, sources, length);
      if (!candidate) { chapterSuggestion = null; return; }
      if (!existing.length) {
        chapterSuggestion = null;
        const attempt = `${mediaId}:${candidate.origin.kind === "comment" ? candidate.origin.id : "description"}`;
        if (length > 0 && !chapterAttempts.has(attempt)) { chapterAttempts.add(attempt); void addChapters(mediaId, candidate, true).catch(error => recordException("editor.auto-chapters", error)); }
        return;
      }
      const added = timestampChapters([candidate.text], length, existing);
      chapterSuggestion = added.length >= minimumAutoChapters ? { mediaId, candidate, count: added.length } : null;
    });
  });
  async function addChapters(mediaId: string, candidate: ChapterCandidate, automatic: boolean) {
    addingChapters = true;
    try {
      const before = new Set(chapters.map(chapter => chapter.id));
      const entries = timestampChapters([candidate.text], chapterLength, chapters.map(chapter => chapter.value.start));
      for (const entry of entries) await oncommand({ type: "save", kind: "chapter", value: { ...entry, mediaId, title: entry.title || formatTime(entry.start) } });
      await tick();
      const ids = records.filter(record => record.kind === "chapter" && record.value.mediaId === mediaId && !before.has(record.id)).map(record => record.id);
      chapterSuggestion = null;
      if (!automatic || !ids.length) return;
      notifyUndo({ ownerId: chapterNotice, message: text(`${ids.length} chapters from the ${chapterOriginLabel(candidate)}`, `Добавлено глав из ${chapterOriginLabel(candidate)}: ${ids.length}`), label: text("Undo", "Отменить"),
        run: async () => { dismissChapters(mediaId); for (let offset = 0; offset < ids.length; offset += 500) await oncommand({ type: "remove-bookmarks", ids: ids.slice(offset, offset + 500) }); },
        dismiss: () => dismissUndo(chapterNotice), bottomOffset: noticeOffset });
    } finally { addingChapters = false; }
  }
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
  let linkedRow = $state<{ element: HTMLElement; until: number } | null>(null);
  $effect(() => {
    const key = `${currentMediaId ?? ""}:${focusedRecordId ?? ""}:${focusRequest}`;
    if (!active || !focusedRecordId) linkedRow = null;
    if (!focusedRecordId) { previousFocus = ""; return; }
    if (!active || key === previousFocus) return;
    const record = records.find(item => item.id === focusedRecordId);
    if (!record) return;
    previousFocus = key;
    if (record.kind === "text") {
      view = record.value.role === "subtitle" || record.value.role === "transcript" ? "subtitles" : record.value.role === "comment" ? "comments" : "description";
      if (record.value.role === "subtitle" || record.value.role === "transcript") subtitleId = record.id;
    } else if (record.kind === "note") { search = ""; view = "notes"; }
    else if (record.kind === "bookmark") view = "bookmarks";
    else if (record.kind === "chapter") view = "chapters";
    requestAnimationFrame(() => {
      if (!active || key !== previousFocus) return;
      const row = panelElement?.querySelector<HTMLElement>(`[data-record-id="${CSS.escape(record.id)}"]`);
      if (!row?.getClientRects().length) return;
      row.focus({ preventScroll: true });
      linkedRow = { element: row, until: performance.now() + 600 };
    });
  });
  $effect(() => {
    // Both footer measurements can arrive after focus and extend the document's scroll range.
    bottomOffset; timelineHeight; toolbarHeight;
    const target = linkedRow;
    if (!active || !target || performance.now() >= target.until) return;
    let remaining = 6;
    let frame = requestAnimationFrame(adjust);
    function adjust() {
      if (!target || document.activeElement !== target.element || performance.now() >= target.until) return;
      if (revealEditorRow(target.element) && --remaining) frame = requestAnimationFrame(adjust);
    }
    return () => cancelAnimationFrame(frame);
  });
  function revealEditorRow(row?: HTMLElement) {
    if (!row?.getClientRects().length) return false;
    const bounds = row.getBoundingClientRect();
    const viewport = window.visualViewport;
    const top = readerToolbar.getBoundingClientRect().bottom + 4;
    const viewportBottom = viewport ? viewport.offsetTop + viewport.height : window.innerHeight;
    const bottom = Math.min(timelineDock?.getBoundingClientRect().top ?? viewportBottom, viewportBottom) - 4;
    if (bounds.top >= top - 1 && bounds.bottom <= bottom + 1) return false;
    const delta = bounds.top - top - Math.max(0, (bottom - top - bounds.height) / 2);
    if (Math.abs(delta) < 1) return false;
    window.scrollBy(0, delta);
    return true;
  }
  const mediaName = (mediaId: string) => {
    const record = records.find(item => item.id === mediaId);
    return record?.kind === "media" || record?.kind === "source" ? record.value.title : mediaId;
  };
  function clockValue(seconds: number) {
    const milliseconds = Math.round(seconds * 1000);
    return `${formatTime(milliseconds / 1000)}${milliseconds % 1000 ? `.${String(milliseconds % 1000).padStart(3, "0")}` : ""}`;
  }

  async function action(operation: () => Promise<unknown> | void, key = "") {
    if (busy) return;
    busy = true; busyAction = key; failure = "";
    try { await operation(); }
    catch (error) { failure = error instanceof Error && error.message.includes(" / ") ? error.message.split(" / ")[russian ? 1 : 0] : timedTextError(error, russian); }
    finally { busy = false; busyAction = ""; }
  }
  function newNote() {
    historyFocus = null;
    mode = "edit";
    noteEditorOpen = true;
    noteId = undefined; noteTargetId = currentMediaId; noteText = ""; noteTimed = true; noteTime = formatTime(time); noteFragment = undefined;
  }
  async function bookmarkHere() {
    if (!currentMediaId) return;
    await oncommand({ type: "save", kind: "bookmark", value: { mediaId: currentMediaId, time, label: "" } });
    view = "bookmarks";
  }
  async function importYouTube(target?: { mediaId: string; language: string }) {
    const mediaId = target?.mediaId ?? currentMediaId;
    if (!mediaId) return;
    const language = target?.language ?? (view === "subtitles" ? editing ? subtitleLanguage : subtitle?.value.language ?? youtubeLanguage : youtubeLanguage).trim();
    importNotice = null; materialsFailure = null;
    try { await oncommand({ type: "import-youtube", mediaId, language }); }
    catch (error) {
      materialsFailure = { mediaId, language, message: error instanceof Error && error.message.includes(" / ") ? error.message.split(" / ")[russian ? 1 : 0] : timedTextError(error, russian) };
      return;
    }
    await tick();
    const chapterCount = records.filter(record => record.kind === "chapter" && record.value.mediaId === mediaId).length;
    const hasSubtitles = records.some(record => record.kind === "text" && record.value.targetId === mediaId && record.value.role === "subtitle" && record.value.language.toLowerCase() === language.toLowerCase());
    importNotice = { mediaId, message: text(`Loaded · ${chapterCount} chapters · ${language} subtitles ${hasSubtitles ? "available" : "unavailable"}`, `Загружено · глав: ${chapterCount} · субтитры (${language}): ${hasSubtitles ? "есть" : "нет"}`) };
  }
  async function importLocalChapters() {
    const mediaId = currentMediaId;
    if (!mediaId || chapterImport) return;
    const requestId = `chapters-${++chapterSequence}`;
    chapterImport = requestId; failure = "";
    try {
      await autosave.finish();
      if (autosaveState.error || autosaveState.pending) return;
      const result = await requestLibrary({ type: "local-chapters", mediaId, requestId });
      if (chapterImport === requestId && !result.cancelled) {
        await onrefresh?.();
        // Say what the file gave, so an import that found nothing new is not silent.
        const added = typeof result.importedChapters === "number" ? result.importedChapters : null;
        if (added !== null) importNotice = { mediaId, message: added ? text(`Chapters from the file: ${added} added`, `Главы из файла: добавлено ${added}`) : text("The file has no new chapters. MP3 CHAP and MP4 chapter tracks are supported.", "В файле нет новых глав. Поддерживаются главы CHAP в MP3 и дорожки глав MP4.") };
      }
    } catch (error) {
      if (chapterImport !== requestId) return;
      // The cause stays in the log (library-client records it) and in the copied report; the notice names the reason in simple words.
      const code = error && typeof error === "object" && "code" in error ? String(error.code) : "";
      if (code === "reference") failure = text("Chapters can be read only from a local file. This recording is a link.", "Главы можно прочитать только из локального файла. Эта запись открыта по ссылке.");
      else if (code === "changed") failure = text("The recording or its file changed while the chapters were read. Retry.", "Запись или её файл изменились во время чтения глав. Повторите.");
      else failure = error instanceof Error && error.message.includes(" / ") ? error.message.split(" / ")[russian ? 1 : 0] : text("Cannot read the file chapters. Open this local file again and retry. MP3 CHAP and MP4 chapter tracks are supported.", "Не удалось прочитать главы файла. Откройте локальный файл снова и повторите. Поддерживаются главы CHAP в MP3 и дорожки глав MP4."); }
    finally { if (chapterImport === requestId) chapterImport = null; }
  }
  async function cancelChapterImport() {
    const requestId = chapterImport;
    if (!requestId) return;
    try { await requestLibrary({ type: "cancel-local-chapters", requestId }); chapterImport = null; }
    catch { failure = text("Cannot cancel chapter import. Wait for it to finish.", "Не удалось отменить импорт глав. Дождитесь его завершения."); }
  }
  function editNote(record: Extract<LibraryRecord, { kind: "note" }>) {
    mode = "edit";
    noteEditorOpen = true;
    noteId = record.id; noteTargetId = record.value.targetId; noteText = record.value.text;
    noteTimed = record.value.time !== null; noteTime = clockValue(record.value.time ?? time);
    noteFragment = record.value.fragment;
    focusHistory(currentMediaId + ":note:" + record.id);
    void tick().then(() => revealEditorRow(noteForm));
  }
  async function saveNote() {
    const targetId = noteTargetId ?? currentMediaId;
    if (!targetId || !noteText.trim()) return;
    await oncommand({ type: "save", kind: "note", id: noteId, value: { targetId, text: noteText, time: noteTimed ? parseTime(noteTime || String(time)) : null, ...(noteFragment ? { fragment: noteFragment } : {}) } });
    newNote();
    noteEditorOpen = false;
  }
  function navigateTo(position: number) {
    if (currentTarget) void onseek(position);
    else void action(() => onseek(position));
  }
  function openNote(record: Extract<LibraryRecord, { kind: "note" }>) {
    const target = media.find(item => item.id === record.value.targetId || item.value.sourceId === record.value.targetId);
    if (!target) { failure = text("Cannot open this note's source yet. Open its video or file first, then select the note again.", "Источник этой заметки пока не открыт. Сначала откройте его ролик или файл, затем выберите заметку снова."); return; }
    if (target.id !== currentMediaId) void action(() => onplay(target.id, undefined, record.value.time ?? undefined));
    else if (record.value.time !== null) navigateTo(record.value.time);
  }
  function newChapter() {
    historyFocus = null;
    mode = "edit";
    chapterEditorOpen = true;
    chapterId = undefined; chapterTargetId = currentMediaId; chapterTitle = ""; chapterStart = formatTime(time); chapterEnd = formatTime(Math.max(duration, time));
  }
  function editChapter(record: Extract<LibraryRecord, { kind: "chapter" }>) {
    mode = "edit";
    chapterEditorOpen = true;
    chapterId = record.id; chapterTargetId = record.value.mediaId; chapterTitle = record.value.title;
    chapterStart = clockValue(record.value.start); chapterEnd = clockValue(record.value.end);
    focusHistory(record.value.mediaId + ":chapter:" + record.id);
    void tick().then(() => revealEditorRow(chapterForm));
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
  async function importSubtitles(file?: File) {
    if (!file || !currentMediaId) return;
    const targetId = currentMediaId, language = view === "subtitles" ? editing ? subtitleLanguage : subtitle?.value.language ?? youtubeLanguage : youtubeLanguage;
    try {
      if (file.size > 1000000) throw new TimedTextError("size");
      const original = await file.text();
      const cues = parseSubtitles(original);
      await oncommand({ type: "save", kind: "text", value: { targetId, role: "subtitle", language, original, edited: null, cues } });
    } finally { if (subtitleInput) subtitleInput.value = ""; }
  }
  function editSubtitle() {
    if (!subtitle) return;
    if (subtitleEditId && subtitleTargetId) subtitleDrafts[subtitleEditId] = { targetId: subtitleTargetId, text: subtitleSource, language: subtitleLanguage };
    const draft = subtitleDrafts[subtitle.id];
    subtitleEditId = subtitle.id; subtitleTargetId = subtitle.value.targetId;
    subtitleSource = draft?.text ?? subtitle.value.edited ?? subtitle.value.original; subtitleLanguage = draft?.language ?? subtitle.value.language;
  }

  const draftKey = $derived(editing && currentMediaId ? view === "description" && textTargetId ? currentMediaId + ":description" : view === "subtitles" && subtitleEditId ? currentMediaId + ":" + subtitleEditId : "" : "");
  const historyKey = $derived(historyFocus?.mediaId === currentMediaId && historyFocus.view === view ? historyFocus.key : draftKey);
  const canUndo = $derived.by(() => { historyVersion; return editing && !!histories.get(historyKey)?.canUndo; });
  const canRedo = $derived.by(() => { historyVersion; return editing && !!histories.get(historyKey)?.canRedo; });
  const autosaveError = $derived(autosaveState.error instanceof TimedTextError ? text("Complete the text and time fields to save.", "Завершите текст и поля времени для сохранения.") : text("Cannot save edits. Retry saving.", "Не удалось сохранить правки. Повторите сохранение."));
  const points = $derived(editorPoints(library, currentMediaId, subtitle?.id));
  const timelineDuration = $derived(duration || positions.find(position => position.value.duration > 0)?.value.duration || 0);
  function focusHistory(key: string) { historyFocus = { key, mediaId: currentMediaId, view }; }
  function breakEditGroup() { histories.get(historyKey)?.breakGroup(); }
  function focusInvalidDraft() {
    if (view === "subtitles") { subtitleEditor?.focus(); return; }
    panelElement.querySelector<HTMLElement>('.view-tools:not([hidden]) input:invalid, .view-tools:not([hidden]) input.clock, .library-view:not([hidden]) input:invalid, .view-tools:not([hidden]) input')?.focus();
  }
  function recordEdit(key: string, before: string, after: string, apply: (value: string) => void) {
    focusHistory(key);
    let history = histories.get(key);
    if (!history) {
      history = new DraftHistory(before); histories.set(key, history);
      if (histories.size > 12) { const oldest = histories.keys().next().value!; histories.delete(oldest); historyBindings.delete(oldest); }
    }
    historyBindings.set(key, apply); history.record(after); historyVersion++;
    apply(after);
  }
  function updateDraft(value: string) {
    if (view === "subtitles") { updateSubtitle(value, subtitleLanguage); return; }
    const owner = descriptionOwner, targetId = textTargetId;
    if (!owner || !targetId) return;
    const id = textEditId ??= descriptionIdPrefix + (++descriptionSequence).toString(36), key = owner + ":description";
    recordEdit(key, textDraft, value, draft => {
      descriptionDrafts[owner] = { id, targetId, text: draft };
      if (descriptionOwner === owner) textDraft = draft;
      autosave.schedule(key, async () => {
        const original = records.find(record => record.id === id);
        const value: Values["text"] = original?.kind === "text" ? { ...original.value, edited: draft } : { targetId, role: "description", language: "", original: "", edited: draft, cues: [] };
        await oncommand({ type: "save", kind: "text", id, value });
      });
    });
  }
  function updateSubtitle(source: string, language: string) {
    const id = subtitleEditId, targetId = subtitleTargetId, owner = currentMediaId;
    if (!id || !targetId || !owner) return;
    const key = owner + ":" + id;
    recordEdit(key, JSON.stringify({ source: subtitleSource, language: subtitleLanguage }), JSON.stringify({ source, language }), serialized => {
      const draft: { source: string; language: string } = JSON.parse(serialized);
      subtitleDrafts[id] = { targetId, text: draft.source, language: draft.language };
      if (subtitleEditId === id) { subtitleSource = draft.source; subtitleLanguage = draft.language; }
      autosave.schedule(key, async () => {
        const record = records.find(record => record.id === id);
        if (record?.kind !== "text") throw new Error(text("Open the subtitle track again and retry.", "Откройте дорожку субтитров снова и повторите."));
        await oncommand({ type: "save", kind: "text", id, value: { ...record.value, language: draft.language, edited: draft.source, cues: parseSubtitles(draft.source) } });
      });
    });
  }
  function singleLineTitle(value: string) { return value.replace(/[\r\n\u2028\u2029]+/g, " "); }
  function updateTitle(input: HTMLTextAreaElement) {
    const record = currentMedia;
    if (!record) return;
    const value = singleLineTitle(input.value);
    if (value !== input.value) {
      const caret = singleLineTitle(input.value.slice(0, input.selectionStart)).length;
      input.value = value;
      input.setSelectionRange(caret, caret);
    }
    const key = record.id + ":title";
    recordEdit(key, singleLineTitle(titleDrafts[record.id] ?? record.value.title), value, title => {
      titleDrafts[record.id] = title;
      autosave.schedule(key, async () => {
        if (!title.trim()) throw new Error(text("Enter a recording title.", "Укажите название записи."));
        const current = records.find(item => item.id === record.id);
        await oncommand({ type: "save", kind: "media", id: record.id, value: { ...(current?.kind === "media" ? current.value : record.value), title: title.trim() } });
      });
    });
  }
  function updateAlbum(value: string) {
    const record = currentMedia;
    if (!record) return;
    const key = record.id + ":album";
    recordEdit(key, albumDrafts[record.id] ?? record.value.album ?? "", singleLineTitle(value), draft => {
      albumDrafts[record.id] = draft;
      autosave.schedule(key, async () => {
        const current = records.find(item => item.id === record.id);
        if (current?.kind !== "media") throw new Error(text("Open the recording again to edit its album.", "Откройте запись снова, чтобы изменить альбом."));
        const { album, ...metadata } = current.value;
        const next = draft.trim();
        if (next !== (album ?? "")) await oncommand({ type: "save", kind: "media", id: record.id, value: { ...metadata, ...(next ? { album: next } : {}) } });
        if (albumDrafts[record.id] === draft && (currentMedia?.id !== record.id || document.activeElement !== albumInput)) delete albumDrafts[record.id];
      });
    });
  }
  function updateAuthor(value: string, finish = false) {
    const record = currentMedia;
    if (!record) return;
    const key = record.id + ":author";
    recordEdit(key, authorDrafts[record.id] ?? record.value.author ?? "", singleLineTitle(value).slice(0, maxAuthorLength), draft => {
      authorDrafts[record.id] = draft;
      autosave.schedule(key, async () => {
        const current = records.find(item => item.id === record.id);
        if (current?.kind !== "media") throw new Error(text("Open the recording again to edit its author.", "Откройте запись снова, чтобы изменить автора."));
        const { author, ...metadata } = current.value;
        const next = cleanAuthor(draft);
        if (next !== (author ?? "")) await oncommand({ type: "save", kind: "media", id: record.id, value: { ...metadata, ...(next ? { author: next } : {}) } });
        if (authorDrafts[record.id] === draft && (currentMedia?.id !== record.id || document.activeElement !== authorInput)) delete authorDrafts[record.id];
      });
    });
    if (finish) void finishAuthor(record.id);
  }
  async function finishAuthor(mediaId: string) {
    const draft = authorDrafts[mediaId];
    if (draft === undefined) return;
    await autosave.finish();
    const current = records.find(item => item.id === mediaId);
    if (authorDrafts[mediaId] === draft && current?.kind === "media" && (current.value.author ?? "") === cleanAuthor(draft)) delete authorDrafts[mediaId];
  }
  async function finishAlbum(mediaId: string) {
    const draft = albumDrafts[mediaId];
    if (draft === undefined) return;
    await autosave.finish();
    const current = records.find(item => item.id === mediaId);
    if (albumDrafts[mediaId] === draft && current?.kind === "media" && (current.value.album ?? "") === draft.trim()) delete albumDrafts[mediaId];
  }
  function updateBookmark(record: Extract<LibraryRecord, { kind: "bookmark" }>, value: string) {
    const key = record.value.mediaId + ":bookmark:" + record.id;
    recordEdit(key, bookmarkDrafts[record.id] ?? record.value.label, value, label => {
      bookmarkDrafts[record.id] = label;
      autosave.schedule(key, () => oncommand({ type: "save", kind: "bookmark", id: record.id, value: { ...record.value, label } }));
    });
  }
  // Chapter and bookmark rows use MarkerRow, the row of the Player marker list, so both lists look and work the same.
  type MarkRecord = Extract<LibraryRecord, { kind: "chapter" | "bookmark" }>;
  let rowEditing = $state<string | null>(null);
  let rowSelecting = $state(false);
  let rowChecked = $state<string[]>([]);
  let rowConfirm = $state<Record<string, boolean>>({});
  /** A text field has focus: the floating action hides, so it does not cover the field or the keyboard. */
  let typing = $state(false);
  let rowMenu = $state<{ openFromTrigger: (trigger: HTMLElement, keyboard: boolean) => boolean }>();
  let moreMenu = $state<{ openFromTrigger: (trigger: HTMLElement, keyboard: boolean) => boolean }>();
  let transcriptionPanel: ReturnType<typeof TranscriptionPanel> | undefined = $state();
  const chapterNameDrafts: Record<string, string> = $state({});
  const deleteNotice = noticeOwner();
  $effect(() => { void view; void currentMediaId; untrack(() => { rowSelecting = false; rowChecked = []; rowEditing = null; }); });
  const markRecords = $derived<MarkRecord[]>(view === "chapters" ? chapters : view === "bookmarks" ? bookmarks : []);
  const markTime = (record: MarkRecord) => record.kind === "chapter" ? record.value.start : record.value.time;
  const markName = (record: MarkRecord) => record.kind === "chapter" ? chapterNameDrafts[record.id] ?? record.value.title : bookmarkDrafts[record.id] ?? record.value.label;
  function renameChapter(record: Extract<LibraryRecord, { kind: "chapter" }>, value: string) {
    const key = record.value.mediaId + ":chapter:" + record.id;
    recordEdit(key, chapterNameDrafts[record.id] ?? record.value.title, value, title => {
      chapterNameDrafts[record.id] = title;
      autosave.schedule(key, async () => {
        if (!title.trim()) throw new Error(text("Enter a chapter title.", "Введите название главы."));
        // The latest record keeps a time that the chapter form changed after this edit began.
        const latest = records.find((item): item is Extract<LibraryRecord, { kind: "chapter" }> => item.id === record.id && item.kind === "chapter") ?? record;
        await oncommand({ type: "save", kind: "chapter", id: record.id, value: { ...latest.value, title: title.trim() } });
      });
    });
  }
  function startRowEdit(id: string) { if (!busy && !rowSelecting) rowEditing = id; }
  function finishRowEdit() { void autosave.finish(); rowEditing = null; }
  function setRowChecked(id: string, value: boolean) { rowChecked = value ? [...new Set([...rowChecked, id])] : rowChecked.filter(item => item !== id); }
  /** Removes chapters or bookmarks; Undo saves them again. */
  async function removeMarks(targets: MarkRecord[]) {
    if (!targets.length) return;
    await autosave.finish();
    const saved = targets.map(record => ({ kind: record.kind, value: { ...record.value } }));
    for (let offset = 0; offset < targets.length; offset += 500) await oncommand({ type: "remove-bookmarks", ids: targets.slice(offset, offset + 500).map(record => record.id) });
    rowChecked = []; rowSelecting = false; rowConfirm = {}; rowEditing = null;
    notifyUndo({ ownerId: deleteNotice, message: text(`Deleted: ${targets.length}`, `Удалено: ${targets.length}`), label: text("Undo", "Отменить"),
      run: async () => { for (const record of saved) await oncommand({ type: "save", kind: record.kind, value: record.value } as LibraryCommand); },
      dismiss: () => dismissUndo(deleteNotice), bottomOffset: noticeOffset });
  }
  /** An unnamed bookmark goes at once; a named row asks in a small popup first, as in the Player. */
  function requestRemove(record: MarkRecord) {
    if (markName(record).trim()) rowConfirm[record.id] = true;
    else void action(() => removeMarks([record]));
  }
  async function pasteMarks() {
    if (view === "chapters") { await importTimestamps("clipboard"); return; }
    const mediaId = currentMediaId;
    if (!mediaId) return;
    for (const entry of parseMarkerClipboard(await navigator.clipboard.readText(), duration)) await oncommand({ type: "save", kind: "bookmark", value: { mediaId, time: entry.time, label: entry.label } });
  }
  function rowActions(target: Element) {
    if (target.closest("input, textarea")) return [];
    const id = target.closest<HTMLElement>("[data-record-id]")?.dataset.recordId;
    const record = markRecords.find(item => item.id === id);
    if (record) { rowSelecting = true; setRowChecked(record.id, true); }
    const selected = markRecords.filter(item => rowChecked.includes(item.id));
    const leave = () => { rowSelecting = false; rowChecked = []; };
    return [
      ...(record?.kind === "chapter" ? [{ label: text("Edit time", "Изменить время"), path: iconPaths.clock, disabled: busy, run: () => { leave(); editChapter(record); } }] : []),
      ...(record?.kind === "bookmark" ? [{ label: text("Move to the current time", "Перенести на текущее время"), path: iconPaths.clock, disabled: busy || !currentTarget, run: () => { leave(); void action(() => oncommand({ type: "save", kind: "bookmark", id: record.id, value: { ...record.value, time } })); } }] : []),
      { label: text("Copy", "Копировать"), path: iconPaths.copy, disabled: busy || !selected.length, run: () => { void action(() => copyText(markerClipboardText(selected.map(item => ({ time: markTime(item), label: markName(item) }))))); } },
      { label: view === "chapters" ? text("Paste chapters", "Вставить главы") : text("Paste bookmarks", "Вставить закладки"), path: iconPaths.paste, disabled: busy || !currentMediaId, run: () => { void action(pasteMarks); } },
      { label: text("Delete", "Удалить"), path: iconPaths.delete, disabled: busy || !selected.length, run: () => { void action(() => removeMarks(selected)); } },
    ];
  }
  async function addChapterHere() {
    const mediaId = currentMediaId;
    if (!mediaId) return;
    // A chapter that already starts here is opened for its name instead of a second one at the same time.
    const here = chapters.find(chapter => Math.abs(chapter.value.start - time) < 1);
    if (here) { mode = "edit"; rowEditing = here.id; return; }
    const before = new Set(chapters.map(chapter => chapter.id)), next = chapters.find(chapter => chapter.value.start > time);
    await oncommand({ type: "save", kind: "chapter", value: { mediaId, title: text("Chapter", "Глава") + " " + (chapters.length + 1), start: time, end: next?.value.start ?? Math.max(duration, time) } });
    await tick();
    const added = chapters.find(chapter => !before.has(chapter.id));
    if (added) { mode = "edit"; rowEditing = added.id; }
  }
  async function addBookmarkHere() {
    const here = bookmarks.find(mark => Math.abs(mark.value.time - time) < 1);
    if (here) { mode = "edit"; rowEditing = here.id; return; }
    const before = new Set(bookmarks.map(mark => mark.id));
    await bookmarkHere();
    await tick();
    const added = bookmarks.find(mark => !before.has(mark.id));
    if (added) { mode = "edit"; rowEditing = added.id; }
  }
  /** The main action of the tab, shown as the round button at the lower right. Plus only where it adds something. */
  const floating = $derived.by((): { label: string; path: string; run: () => unknown } | null => {
    if (!active || !currentMediaId || rowSelecting || typing) return null;
    if (view === "chapters") return { label: text("Add a chapter here", "Добавить главу здесь"), path: iconPaths.plus, run: () => action(addChapterHere) };
    if (view === "bookmarks") return { label: text("Bookmark here", "Закладка здесь"), path: iconPaths.bookmarkAdd, run: () => action(addBookmarkHere) };
    if (view === "notes") return editing && noteEditorOpen ? null : { label: text("New note here", "Новая заметка здесь"), path: iconPaths.plus, run: newNote };
    if (view === "subtitles") {
      if (!subtitles.length && transcriptionSupported) return { label: text("Transcribe", "Распознать"), path: iconPaths.microphone, run: () => transcriptionPanel?.show() };
      return subtitle && !editing ? { label: text("Edit subtitles", "Править субтитры"), path: iconPaths.edit, run: () => setEditing(true) } : null;
    }
    if (view === "description") return editing ? null : { label: text("Edit description", "Править описание"), path: iconPaths.edit, run: () => setEditing(true) };
    if (view === "comments" && youtube) {
      const more = previewVisible && commentLimit < 200;
      return { label: more ? text("More comments", "Ещё комментарии") : text("Refresh comments", "Обновить комментарии"), path: iconPaths.refresh, run: () => more ? action(() => loadComments(commentLimit === 50 ? 100 : 200), "more-comments") : action(() => loadComments(50), "find-comments") };
    }
    return null;
  });
  /** Notices rise above the round action, so it never covers their text or actions. */
  const noticeOffset = $derived(bottomOffset + timelineHeight + (floating ? 48 : 0));
  $effect(() => updateUndoOffset(deleteNotice, noticeOffset));
  // Only the shown panel sets the place of the round action; the Player details and the Editor are two panels.
  $effect(() => { if (!active) return; document.documentElement.style.setProperty("--app-action-space", floating ? "48px" : "0px"); return () => document.documentElement.style.setProperty("--app-action-space", "0px"); });
  /** The other actions of the tab, in one "More" popup without submenus. */
  const moreItems = $derived.by(() => {
    const refresh = youtube ? [{ label: text("Refresh materials", "Обновить материалы"), path: iconPaths.refresh, disabled: busy || loading, run: () => { void action(importYouTube, "materials"); } }] : [];
    const select = markRecords.length ? [{ label: text("Select", "Выбрать"), path: iconPaths.check, disabled: busy, run: () => { rowSelecting = true; rowChecked = []; } }] : [];
    if (view === "chapters") return [
      { label: text("Previous chapter", "Предыдущая глава"), path: iconPaths.back, disabled: navigationDisabled || !previousChapter, run: () => navigateTo(previousChapter!.value.start) },
      { label: text("Next chapter", "Следующая глава"), path: iconPaths.browserForward, disabled: navigationDisabled || !nextChapter, run: () => navigateTo(nextChapter!.value.start) },
      { label: text("Import timestamps from description", "Импорт таймстампов из описания"), path: iconPaths.description, disabled: busy || !description, run: () => { void action(() => importTimestamps("description")); } },
      { label: text("Import timestamps from clipboard", "Импорт таймстампов из буфера"), path: iconPaths.paste, disabled: busy, run: () => { void action(() => importTimestamps("clipboard")); } },
      ...(localChapterSupported && currentMedia && !currentMedia.value.sourceId ? [chapterImport ? { label: text("Cancel chapter import", "Отменить импорт глав"), path: iconPaths.close, disabled: false, run: () => { void cancelChapterImport(); } } : { label: text("Read chapters from file", "Прочитать главы файла"), path: iconPaths.upload, disabled: busy || loading, run: () => { void importLocalChapters(); } }] : []),
      ...select, ...refresh,
    ];
    if (view === "bookmarks") return [{ label: text("Paste bookmarks", "Вставить закладки"), path: iconPaths.paste, disabled: busy, run: () => { void action(pasteMarks); } }, ...select];
    if (view === "subtitles") return [
      ...(subtitles.length > subtitleTracks.length || allSubtitleLanguages ? [{ label: allSubtitleLanguages ? text("Preferred languages", "Предпочитаемые языки") : text("Other languages", "Другие языки"), path: iconPaths.globe, disabled: false, run: () => { allSubtitleLanguages = !allSubtitleLanguages; } }] : []),
      { label: text("Import SRT / VTT", "Импорт SRT / VTT"), path: iconPaths.upload, disabled: busy, run: () => subtitleInput?.click() },
      ...refresh,
    ];
    if (view === "comments" && youtube) return [{ label: previewVisible ? text("Hide unsaved comments", "Скрыть несохранённые") : text("Show loaded comments", "Показать загруженные"), path: iconPaths[previewVisible ? "close" : "search"], disabled: busy || loading, run: () => { if (previewVisible) showCommentPreview = false; else if (commentMediaId === currentMediaId) showCommentPreview = true; else void action(() => loadComments(50), "find-comments"); } }];
    if (view === "description") return refresh;
    return [];
  });

  function updateComment(record: Extract<LibraryRecord, { kind: "text" }>, value: string) {
    const key = currentMediaId + ":comment:" + record.id;
    recordEdit(key, commentDrafts[record.id] ?? record.value.edited ?? record.value.original, value, edited => {
      commentDrafts[record.id] = edited;
      autosave.schedule(key, () => oncommand({ type: "save", kind: "text", id: record.id, value: { ...record.value, edited } }));
    });
  }
  function updateNote(field: "text" | "time" | "timed", value: string | boolean) {
    const before = JSON.stringify({ text: noteText, time: noteTime, timed: noteTimed });
    if (field === "text") noteText = String(value); else if (field === "time") noteTime = String(value); else noteTimed = Boolean(value);
    const id = noteId, targetId = noteTargetId, fragment = noteFragment;
    if (!id || !targetId) return;
    const key = currentMediaId + ":note:" + id;
    recordEdit(key, before, JSON.stringify({ text: noteText, time: noteTime, timed: noteTimed }), serialized => {
      const draft: { text: string; time: string; timed: boolean } = JSON.parse(serialized);
      if (noteId === id) { noteText = draft.text; noteTime = draft.time; noteTimed = draft.timed; }
      autosave.schedule(key, async () => {
        if (!draft.text.trim()) throw new Error(text("Enter note text.", "Введите текст заметки."));
        await oncommand({ type: "save", kind: "note", id, value: { targetId, text: draft.text, time: draft.timed ? parseTime(draft.time) : null, ...(fragment ? { fragment } : {}) } });
      });
    });
  }
  function updateChapter(field: "title" | "start" | "end", value: string) {
    const before = JSON.stringify({ title: chapterTitle, start: chapterStart, end: chapterEnd });
    if (field === "title") chapterTitle = value; else if (field === "start") chapterStart = value; else chapterEnd = value;
    const id = chapterId, mediaId = chapterTargetId;
    if (!id || !mediaId) return;
    const key = mediaId + ":chapter:" + id;
    recordEdit(key, before, JSON.stringify({ title: chapterTitle, start: chapterStart, end: chapterEnd }), serialized => {
      const draft: { title: string; start: string; end: string } = JSON.parse(serialized);
      if (chapterId === id) { chapterTitle = draft.title; chapterStart = draft.start; chapterEnd = draft.end; }
      autosave.schedule(key, async () => {
        if (!draft.title.trim()) throw new Error(text("Enter a chapter title.", "Введите название главы."));
        const start = parseTime(draft.start), end = parseTime(draft.end);
        if (end < start) throw new TimedTextError("time", `${draft.start} - ${draft.end}`);
        await oncommand({ type: "save", kind: "chapter", id, value: { mediaId, title: draft.title.trim(), start, end } });
      });
    });
  }
  function moveHistory(redo: boolean) {
    const history = histories.get(historyKey), apply = historyBindings.get(historyKey);
    if (!history || !apply || busy || !editing) return;
    apply(redo ? history.redo() : history.undo()); historyVersion++;
  }
  function historyShortcut(event: KeyboardEvent) {
    if (!active || !editing || !historyKey || busy || event.altKey || !(event.ctrlKey || event.metaKey) || document.querySelector('[role="dialog"]')) return;
    if (event.target instanceof HTMLElement && event.target.closest('input, select, textarea, [contenteditable="true"]') && !event.target.closest('[data-draft-editor]')) return;
    const key = event.key.toLowerCase();
    if (key !== "z" && key !== "y") return;
    event.preventDefault(); event.stopPropagation(); moveHistory(key === "y" || event.shiftKey);
  }
  onMount(() => {
    // Claim the draft shortcut before Monaco consumes it for its own undo stack.
    window.addEventListener("keydown", historyShortcut, { capture: true });
    return () => window.removeEventListener("keydown", historyShortcut, { capture: true });
  });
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
  /** Opens the Notes tab with a new note at the current time, for the Note button of the Player. */
  export function startNote() { view = "notes"; newNote(); }
  export function showsModeSwitch() { return editableView; }
  /** Opens a tab, for the pencil of the Player details. */
  export function showView(value: string, edit = false) { selectView(value); if (edit) setEditing(true); }
  // Subtitles: the current line follows playback while its earlier line was in view and the person does not hold or scroll the list (as the queue, src/queue-follow.ts).
  let cueList = $state<HTMLUListElement>();
  let followedCue = "", cueHeld = false, cueScrolled = 0;
  const currentCue = $derived(subtitle && view === "subtitles" && active ? subtitle.value.cues.slice(0, cueLimit).findIndex(cue => displayTime >= cue.start && displayTime < cue.end) : -1);
  // A press or a scroll of the person holds the list for 2 seconds; the page scroll counts too, because the details list scrolls with the page on a phone.
  $effect(() => {
    if (!cueList) return;
    const hold = () => { cueHeld = true; }, release = () => { cueHeld = false; cueScrolled = performance.now(); }, scrolled = () => { if (cueHeld) cueScrolled = performance.now(); };
    const list = cueList;
    list.addEventListener("pointerdown", hold); window.addEventListener("pointerup", release); window.addEventListener("pointercancel", release); list.addEventListener("wheel", release, { passive: true }); window.addEventListener("scroll", scrolled, { capture: true, passive: true });
    return () => { list.removeEventListener("pointerdown", hold); window.removeEventListener("pointerup", release); window.removeEventListener("pointercancel", release); list.removeEventListener("wheel", release); window.removeEventListener("scroll", scrolled, { capture: true }); };
  });
  function cueVisible(element: Element | null | undefined) {
    if (!element) return false;
    const box = element.getBoundingClientRect(), scroller = element.closest(".reader-scroll"), frame = scroller && scroller.scrollHeight > scroller.clientHeight ? scroller.getBoundingClientRect() : { top: 0, bottom: window.innerHeight };
    return box.bottom > frame.top && box.top < frame.bottom;
  }
  $effect(() => {
    const key = currentCue >= 0 && subtitle ? subtitle.id + ":" + currentCue : "";
    untrack(() => {
      const earlier = followedCue ? cueList?.querySelector<HTMLElement>(`[data-cue="${followedCue.split(":").at(-1)}"]`) : null;
      const decision = queueFollow(followedCue, key, cueVisible(earlier), cueHeld || performance.now() - cueScrolled < 2000);
      if (decision === "none") return;
      followedCue = key;
      if (decision === "scroll" && key) cueList?.querySelector<HTMLElement>(`[data-cue="${currentCue}"]`)?.scrollIntoView({ block: "nearest" });
    });
  });
  export function setEditing(value: boolean) {
    mode = value ? "edit" : "read";
    if (!value) { void autosave.finish(); return; }
    if (view === "description" && currentMediaId) prepareDescription(currentMediaId);
    if (view === "subtitles" && subtitle && !subtitleEditId) editSubtitle();
  }
  function selectView(value: string) {
    view = value;
    if (value === "bookmarks") void onrefresh?.();
    if (editing) setEditing(true);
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
  async function importTimestamps(origin: "description" | "clipboard" | "comment", comment?: string) {
    const mediaId = currentMediaId;
    if (!mediaId) return;
    const existing = chapters.map(chapter => chapter.value.start);
    const clip = origin === "clipboard" ? await navigator.clipboard.readText() : null;
    const sources = origin === "comment" ? [comment ?? ""] : origin === "description" ? [description?.value.edited ?? description?.value.original ?? ""] : [clip ?? ""];
    if (mediaId !== currentMediaId) return;
    const entries = timestampChapters(sources, duration, existing);
    if (!entries.length) { failure = text("No new timestamps found.", "Новых таймстампов не найдено."); return; }
    for (const entry of entries) await oncommand({ type: "save", kind: "chapter", value: { ...entry, mediaId, title: entry.title || formatTime(entry.start) } });
    if (mediaId === currentMediaId) view = "chapters";
  }
  async function loadComments(limit: number) {
    const mediaId = currentMediaId;
    if (!mediaId) return;
    const result = await requestLibrary({ type: "youtube-comments", mediaId, limit });
    const key = commentKey(currentSourceUrl);
    if (key && mediaId === currentMediaId) storeComments(key, result.comments);
    if (mediaId !== currentMediaId) return;
    showCommentPreview = true;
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
    showCommentPreview = false;
  }
  async function copyText(value: string) {
    try { await navigator.clipboard.writeText(value); }
    catch { throw new Error(text("Select the text and use Copy.", "Выделите текст и используйте «Копировать».")); }
  }
  async function copyAddress(url: string) {
    if (copyingAddress) return;
    copyingAddress = true;
    copiedAddress = "";
    try {
      await copySourceLink(url);
      copiedAddress = url;
      dismissNoticeOwner(addressNotice);
    }
    finally { copyingAddress = false; }
  }
  async function requestAddressCopy(url: string) {
    try { await copyAddress(url); }
    catch (problem) {
      recordException("editor.copy-source-address", problem);
      notifyError(text("Cannot copy the source address.", "Не удалось скопировать адрес источника."), addressNotice,
        { label: text("Retry", "Повторить"), run: () => copyAddress(url) });
    }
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

<svelte:document onvisibilitychange={flushHidden} />

{#snippet metadataCover()}
  <img src={coverImage} alt="" onerror={event => failedCover = event.currentTarget.getAttribute("src") ?? ""} />
{/snippet}

{#snippet linked(value: string)}{#each linkedParts(value, duration > 0 ? duration : Infinity) as part, idx (idx)}{#if part.kind === "time"}<button type="button" class="linked-time" disabled={navigationDisabled} onclick={() => navigateTo(part.time)}>{part.text}</button>{:else if part.kind === "link" && onopenlink}<a href={part.url} rel="noopener noreferrer" onclick={event => { event.preventDefault(); onopenlink?.(part.url); }}>{part.text}</a>{:else}{part.text}{/if}{/each}{/snippet}

{#snippet markRow(record: MarkRecord)}
  {@const chapter = record.kind === "chapter"}{@const start = markTime(record)}{@const name = markName(record)}
  <!-- A chapter ends at its end or where the next chapter starts, so two chapters are never current together. -->
  {@const current = record.kind === "chapter" && displayTime >= record.value.start && displayTime < Math.min(record.value.end, chapters.find(item => item.value.start > record.value.start)?.value.start ?? Infinity)}
  {@const timeLabel = formatTime(start) + " · " + (name.trim() || text("Bookmark", "Закладка"))}
  <UiSwipeAction label={timeLabel} disabled={rowSelecting || busy || rowEditing === record.id} leftActions={[{ label: chapter ? text("Delete chapter", "Удалить главу") : text("Delete bookmark", "Удалить закладку"), path: iconPaths.delete, tone: "danger", fullSwipe: true, run: () => requestRemove(record) }]}>
    <MarkerRow data-record-id={record.id} tabindex={-1} color={timelineMarkerColors[record.kind]} icon={chapter ? "chapter" : "bookmark"} strong={chapter} {current} aria-current={current ? "true" : undefined} {name} placeholder={chapter ? "" : text("Bookmark", "Закладка")} timeText={formatTime(start)} {timeLabel} seekDisabled={navigationDisabled} onseek={() => navigateTo(start)}
      editing={rowEditing === record.id} inputLabel={(chapter ? text("Chapter title", "Название главы") : text("Bookmark name", "Название закладки")) + " · " + formatTime(start)} maxlength={4096} disabled={busy}
      onrename={editing ? () => startRowEdit(record.id) : undefined} onnameinput={value => record.kind === "chapter" ? renameChapter(record, value) : updateBookmark(record, value)} oncommit={finishRowEdit} oncancel={() => { rowEditing = null; }}
      selecting={rowSelecting} checked={rowChecked.includes(record.id)} checkLabel={text("Select", "Выбрать") + " · " + timeLabel} oncheck={value => setRowChecked(record.id, value)}>
      {#snippet actions()}{#if name.trim()}
        <UiMiniPopup bind:open={() => rowConfirm[record.id] ?? false, value => { rowConfirm[record.id] = value; }} label={chapter ? text("Delete chapter", "Удалить главу") : text("Delete bookmark", "Удалить закладку")} width={220} align="end">
          {#snippet trigger(props)}<span {...props} class="confirm-anchor" aria-hidden="true"></span>{/snippet}
          <p class="confirm-text">{text(`Delete “${name.trim()}”?`, `Удалить «${name.trim()}»?`)}</p>
          <div class="confirm-actions"><UiButton size="medium" label={text("Cancel", "Отмена")} text={text("Cancel", "Отмена")} onclick={() => { rowConfirm[record.id] = false; }} /><UiButton size="medium" label={text("Delete", "Удалить")} text={text("Delete", "Удалить")} tone="danger" disabled={busy} onclick={() => action(() => removeMarks([record]))} /></div>
        </UiMiniPopup>
      {/if}{/snippet}
    </MarkerRow>
  </UiSwipeAction>
{/snippet}

<section bind:this={panelElement} bind:clientWidth={panelWidth} class:compact={panelWidth > 0 && panelWidth < 270} class:embedded data-ui-owner="LibraryPanel" aria-label={text("Library", "Библиотека")} onfocusin={event => { typing = event.target instanceof HTMLElement && !!event.target.closest("input, textarea, [contenteditable='true']"); }} onfocusout={() => { typing = false; }} style:--editor-footer-height={`${bottomOffset + timelineHeight}px`} style:--editor-heading-height={`${headingHeight}px`} style:--editor-toolbar-height={`${toolbarHeight}px`} style:--editor-context-height={`${view === "description" && showMetadata ? metadataHeight + 8 : 0}px`}>
  <div class="reader-toolbar" bind:this={readerToolbar} bind:clientHeight={toolbarHeight}>
    <div class="section-tabs" hidden={embedded}><span class="view-caption" title={views.find(option => option.value === view)?.label}>{views.find(option => option.value === view)?.label}</span><div class="tab-strip"><div class="section-icons"><UiSegmentedGroup label={text("Recording materials", "Материалы записи")} class="is-compact" hover="color">
      {#each views as option (option.value)}{@const tab = viewTab(option)}<UiSegmentedButton label={tab.label} title={tab.label} text={tab.text} path={iconPaths[option.icon]} labelMode={tab.text ? "all" : "icons"} class={tab.empty ? "is-empty-view" : ""} active={view === option.value} onclick={() => selectView(option.value)} />{/each}
    </UiSegmentedGroup></div></div></div>
    <div class="editor-actions" hidden={!editableView || view === "description" && !editing && !embedded}>
      <div class="draft-actions" class:inactive={!editing} inert={!editing} aria-hidden={!editing}><UiButton size={toolbarButtonSize} label={text("Undo", "Отменить изменение")} title="Ctrl+Z" aria-keyshortcuts="Control+Z" path={iconPaths.undo} variant="icon" disabled={busy || !canUndo} onclick={() => moveHistory(false)} /><UiButton size={toolbarButtonSize} label={text("Redo", "Повторить изменение")} title="Ctrl+Shift+Z / Ctrl+Y" aria-keyshortcuts="Control+Shift+Z Control+Y" path={iconPaths.redo} variant="icon" disabled={busy || !canRedo} onclick={() => moveHistory(true)} /></div>
      <span class="save-status" class:inactive={!autosaveState.error && !autosaveState.pending} role="status"><UiButton size={toolbarButtonSize} label={autosaveState.error ? text("Retry saving", "Повторить сохранение") : text("Saving", "Сохранение")} title={autosaveState.error ? timedTextError(autosaveState.error, russian) : text("Changes save automatically", "Изменения сохраняются автоматически")} variant="icon" path={iconPaths[autosaveState.error ? "refresh" : "clock"]} disabled={!autosaveState.error || busy} onclick={() => { void autosave.retry(); }} /></span>
      <div class="section-actions">
        {#if rowSelecting}
          <span class="selection-count" role="status">{rowChecked.length}</span>
          <UiButton size={toolbarButtonSize} label={text("Delete selected", "Удалить выбранные")} path={iconPaths.delete} variant="icon" disabled={busy || !rowChecked.length} onclick={() => action(() => removeMarks(markRecords.filter(item => rowChecked.includes(item.id))))} />
          <UiButton size={toolbarButtonSize} label={text("Finish selecting", "Завершить выбор")} path={iconPaths.check} variant="icon" active onclick={() => { rowSelecting = false; rowChecked = []; }} />
        {:else}
          {#if youtube && view === "comments" && previewVisible}<UiButton size={toolbarButtonSize} label={text("Save selected comments", "Сохранить выбранные комментарии") + (selectedComments.length ? ` (${selectedComments.length})` : "")} disabled={busy || !selectedComments.length} onclick={() => action(saveComments)} path={iconPaths.save} variant="icon" />{/if}
          {#if embedded && editing}<UiButton size={toolbarButtonSize} label={text("Done", "Готово")} path={iconPaths.check} variant="icon" active onclick={() => setEditing(false)} />{:else if embedded && oneditor}<UiButton size={toolbarButtonSize} label={text("Open in the Editor", "Открыть в редакторе")} path={iconPaths.edit} variant="icon" disabled={!currentMediaId} onclick={() => oneditor?.(view, false)} />{/if}
          {#if moreItems.length}<UiContextMenu bind:this={moreMenu} label={text("More actions", "Другие действия")} holdOnControls={false} actionsFor={() => moreItems}><BusyButton busy={!!busyAction || !!chapterImport} label={text("Working…", "Выполняется…")}><UiButton size={toolbarButtonSize} label={text("More actions", "Другие действия")} path={iconPaths.more} variant="icon" onclick={event => moreMenu?.openFromTrigger(event.currentTarget as HTMLElement, event.detail === 0)} /></BusyButton></UiContextMenu>{/if}
        {/if}
        <input hidden type="file" accept=".srt,.vtt,text/vtt,application/x-subrip" bind:this={subtitleInput} onchange={() => void action(() => importSubtitles(subtitleInput?.files?.[0]))} />
        {#if transcriptionSupported}<div hidden={view !== "subtitles"}><TranscriptionPanel bind:this={transcriptionPanel} mediaId={currentMediaId} active={active && view === "subtitles"} {russian} oncomplete={() => onrefresh?.()} onopen={recordId => { subtitleId = recordId; view = "subtitles"; }} /></div>{/if}
      </div>
    </div>
    {#if view === "subtitles" && (subtitle || editing && subtitleEditId)}
      <div class="subtitle-toolbar">
        {#if editing && subtitleEditId}<div class="track-choice"><UiSelect label={text("Subtitle language", "Язык субтитров")} value={subtitleLanguage} onchange={event => updateSubtitle(subtitleSource, event.currentTarget.value)}>{#each languageOptions($subtitlePreferences.preferred, [subtitleLanguage], russian) as option}<option value={option.value}>{option.label}</option>{/each}</UiSelect></div>
        {/if}
        {#if subtitle && !(editing && subtitleEditId)}<div class="track-choice"><UiSelect label={text("Subtitle track", "Дорожка субтитров")} value={subtitle.id} onchange={event => { subtitleId = event.currentTarget.value; cueLimit = 100; }}>
        {#each subtitleTracks as item (item.id)}<option value={item.id}>{subtitleLanguageLabel(item.value.language, russian)}{item.value.role === "transcript" ? text(" · transcript", " · расшифровка") : ""}{item.value.edited !== null ? text(" · edited", " · изменено") : ""}</option>{/each}
        </UiSelect></div>{/if}
        {#if subtitle && !(editing && subtitleEditId)}<SegmentedControl label={text("Subtitle view", "Вид субтитров")} value={subtitleView} iconOnly options={[{ value: "cues", label: text("Lines", "Строки"), icon: "description" }, { value: "original", label: text("Original", "Исходник"), icon: "code" }]} onchange={value => subtitleView = value} />
        <UiButton size="medium" label={text("Copy selected lines", "Копировать выбранные строки")} disabled={!selectedCues.length} onclick={() => action(() => copyText(selectedCueText()))} variant="icon" path={iconPaths.copy} />
        <UiButton size="medium" label={text("Note for selected lines", "Заметка к выбранным строкам")} disabled={!selectedCues.length} onclick={commentOnCues} variant="icon" path={iconPaths.note} />
        {#if selectedCues.length}<small>{selectedCues.length}</small>{/if}
      {/if}
      </div>
    {/if}
  </div>
  <div class="view-tools" hidden={view !== "notes"}>
    <UiTextInput aria-label={text("Search all notes", "Поиск по всем заметкам")} placeholder={text("Search all notes", "Поиск по всем заметкам")} type="search" bind:value={search} />
    {#if editing && noteEditorOpen && (currentMediaId || noteTargetId)}<form bind:this={noteForm} data-draft-editor class="editor" onsubmit={event => { event.preventDefault(); if (noteId) void autosave.finish(); else void action(saveNote); }}>
      {#if noteFragment}<blockquote>{noteFragment.quote}</blockquote>{/if}
      <TextEditor language="markdown" label={text("Note", "Заметка")} placeholder={text("Note", "Заметка")} maxLength={1000000} value={noteText} onformat={breakEditGroup} oninput={value => { noteTargetId ??= currentMediaId; updateNote("text", value); }} />
      <div class="actions"><UiCheckboxButton compact label={String(text("At time", "На позиции"))} checked={noteTimed} onchange={checked => updateNote("timed", checked)} />
        {#if noteTimed}<UiTextInput class="clock" aria-label={text("Note time", "Время заметки")} placeholder={formatTime(time)} value={noteTime} oninput={event => updateNote("time", event.currentTarget.value)} />{/if}
        {#if !noteId}<UiButton size="medium" label={(noteId ? text("Save note", "Сохранить заметку") : text("Add note", "Добавить заметку"))} disabled={busy || !noteText.trim()} data-icon-action title={noteId ? text("Save note", "Сохранить заметку") : text("Add note", "Добавить заметку")} type="submit" variant="icon" path={iconPaths.plus} />{/if}
        <UiButton size="medium" label={noteId ? text("Close", "Закрыть") : text("Cancel", "Отмена")} data-icon-action type="button" disabled={busy} onclick={() => { noteEditorOpen = false; }} variant="icon" path={iconPaths["close"]} />
      </div>
      {#if noteTargetId && noteTargetId !== currentMediaId}<p>{text("Editing a note for", "Заметка для")} {mediaName(noteTargetId)}</p>{/if}
    </form>{/if}
  </div>
  <div class="view-tools" hidden={view !== "chapters" || !editing || !chapterEditorOpen}>
    {#if currentMediaId && editing && chapterEditorOpen}
      <form bind:this={chapterForm} data-draft-editor onsubmit={event => { event.preventDefault(); if (chapterId) void autosave.finish(); else void action(saveChapter); }}>
        <div class="wide"><UiTextInput aria-label={text("Chapter title", "Название главы")} placeholder={text("Title", "Название")} required maxlength={4096} value={chapterTitle} oninput={event => { chapterTargetId ??= currentMediaId; updateChapter("title", event.currentTarget.value); }} /></div>
        <UiTextInput aria-label={text("Chapter start", "Начало главы")} class="clock" required placeholder={text("Start", "Начало")} value={chapterStart} oninput={event => updateChapter("start", event.currentTarget.value)} />
        <UiTextInput aria-label={text("Chapter end", "Конец главы")} class="clock" required placeholder={text("End", "Конец")} value={chapterEnd} oninput={event => updateChapter("end", event.currentTarget.value)} />
        {#if !chapterId}<UiButton size="medium" label={(chapterId ? text("Save chapter", "Сохранить главу") : text("Add chapter", "Добавить главу"))} disabled={busy || !chapterTitle.trim()} data-icon-action title={chapterId ? text("Save chapter", "Сохранить главу") : text("Add chapter", "Добавить главу")} type="submit" variant="icon" path={iconPaths.plus} />{/if}
        <UiButton size="medium" label={chapterId ? text("Close", "Закрыть") : text("Cancel", "Отмена")} data-icon-action type="button" disabled={busy} onclick={() => { chapterEditorOpen = false; }} variant="icon" path={iconPaths["close"]} />
      </form>
      {#if chapterTargetId && chapterTargetId !== currentMediaId}<p>{text("Editing a chapter for", "Глава для")} {mediaName(chapterTargetId)}</p>{/if}
    {/if}
  </div>
  {#if importNotice && importNotice.mediaId === currentMediaId}<p class="material-status" role="status">{importNotice.message}</p>{/if}
  {#if failure}<ErrorNotice message={failure} />{/if}
  {#if materialsFailure}{@const target = materialsFailure}<ErrorNotice message={target.message} action={{ label: text("Retry", "Повторить"), run: () => action(() => importYouTube(target), "materials") }} />{/if}
  {#if autosaveState.error}<ErrorNotice message={autosaveError} action={autosaveState.error instanceof TimedTextError ? { label: text("Edit", "Исправить"), run: focusInvalidDraft } : { label: text("Retry", "Повторить"), run: () => autosave.retry() }} />{/if}
  <div class="library-view" hidden={view !== "effects"}>
    {#if currentMediaId && playbackState && onplaybackcommand}<AudioEffects {library} mediaId={currentMediaId} state={playbackState} oncommand={onplaybackcommand} onlibrarycommand={oncommand} {russian} onerror={notifyError} />{/if}
  </div>
  <div class="library-view" hidden={view !== "description"}>
    {#if currentMedia && showMetadata && !embedded}<div class="metadata-layout" class:without-cover={!editing && !coverImage} bind:clientHeight={metadataHeight}>
      {#if editing}
        <div class="cover-editor">
          <UiButton label={coverImage ? text("Replace cover", "Заменить обложку") : text("Add cover", "Добавить обложку")} variant="text" class="cover-button" filled={false} disabled={busy} onclick={() => coverInput?.click()}>
            {#if coverImage}
              {@render metadataCover()}
              <span class="replace-cover-icon" aria-hidden="true"><Icon name="upload" size={22} /></span>
            {:else}
              <span class="cover-placeholder"><Icon name="imageAdd" size={20} /><span>{text("Add cover", "Обложка")}</span></span>
            {/if}
          </UiButton>
          <input bind:this={coverInput} type="file" accept="image/jpeg,image/png,image/webp" hidden onchange={() => action(() => importCover(coverInput?.files?.[0]))} />
        </div>
      {:else if coverImage}
        <div class="cover-preview">{@render metadataCover()}</div>
      {/if}
      {#if currentSourceUrl}
        {@const addressCopied = copiedAddress === currentSourceUrl}
        <div class="source-address">
          <p class="source-url" title={currentSourceUrl}>{currentSourceUrl}</p>
          <UiButton size="medium" label={text("Copy source address", "Копировать адрес источника")} variant="icon" path={addressCopied ? iconPaths.check : iconPaths.copy} aria-busy={copyingAddress || undefined} onclick={() => requestAddressCopy(currentSourceUrl)} />
          <span class="copy-announcement" role="status">{addressCopied ? text("Address copied", "Адрес скопирован") : ""}</span>
        </div>
      {:else}<p class="source-url">{currentMedia.value.file?.name || text("Local recording", "Локальная запись")}</p>{/if}
      {#if editing}<form data-draft-editor class="title-editor" onsubmit={event => { event.preventDefault(); void autosave.finish(); }}>
        <UiTextArea aria-label={text("Title", "Название")} placeholder={text("Title", "Название")} required rows={2} enterkeyhint="done" maxlength={4096} value={singleLineTitle(titleDrafts[currentMedia.id] ?? currentMedia.value.title)} onfocus={() => focusHistory(currentMedia!.id + ":title")} oninput={event => updateTitle(event.currentTarget)} onkeydown={event => { if (event.key === "Enter" && !event.isComposing) { event.preventDefault(); void autosave.finish(); } }} />
        <div class="album-editor">
          <span>{albumLabel}</span>
          <UiTextInput bind:input={albumInput} aria-label={albumLabel} placeholder={automaticAlbum || text("Album name", "Название альбома")} title={text("Clear the field to use the detected playlist.", "Очистите поле, чтобы вернуть название определённого плейлиста.")}
            maxlength={4096} value={albumDrafts[currentMedia.id] ?? currentMedia.value.album ?? automaticAlbum} onfocus={() => focusHistory(currentMedia!.id + ":album")}
            oninput={event => updateAlbum(event.currentTarget.value)} onblur={() => { if (currentMedia) void finishAlbum(currentMedia.id); }} />
        </div>
        <div class="album-editor author-editor">
          <span>{authorLabel}</span>
          <UiTextInput bind:input={authorInput} aria-label={authorLabel} placeholder={text("Author name", "Имя автора")} maxlength={maxAuthorLength}
            value={authorDrafts[currentMedia.id] ?? currentMedia.value.author ?? ""} onfocus={() => focusHistory(currentMedia!.id + ":author")}
            oninput={event => updateAuthor(event.currentTarget.value)} onblur={() => { if (currentMedia) void finishAuthor(currentMedia.id); }} />
          {#if authorChoices.length}<div class="author-choices" role="group" aria-label={text("Suggested authors", "Предложенные авторы")}>{#each authorChoices as name}<UiButton size="medium" label={text("Use author", "Выбрать автора") + " · " + name} text={name} filled={false} onclick={() => updateAuthor(name, true)} />{/each}</div>{/if}
        </div>
      </form>
      {#if !currentMedia.value.sourceId}<div class="metadata-access"><RelinkFile media={currentMedia} {russian} {onrefresh} /></div>{/if}
      {:else}
        {#if currentMedia.value.author}<p class="album-editor"><span>{authorLabel}</span><span>{currentMedia.value.author}</span></p>{/if}
        {#if currentMedia.value.album || automaticAlbum}<p class="album-editor"><span>{albumLabel}</span><span>{currentMedia.value.album ?? automaticAlbum}</span></p>{/if}
      {/if}
    </div>{/if}
    {#if embedded && !editing && description}<p class="recording-text linked-text">{@render linked(description.value.edited ?? description.value.original)}</p>
    {:else if editing && textTargetId || description}<form data-draft-editor class="editor" onsubmit={event => { event.preventDefault(); void autosave.finish(); }}>
      <TextEditor class="document-editor" fill language="markdown" readOnly={!editing} label={text("Description", "Описание")} maxLength={1000000} value={editing || descriptionOwner === currentMediaId && textTargetId ? textDraft : description?.value.edited ?? description?.value.original ?? ""} onformat={breakEditGroup} oninput={value => updateDraft(value)} />
      {#if editing && textTargetId !== currentMediaId && textTargetId !== currentSourceId}<span class="empty">{mediaName(textTargetId!)}</span>{/if}
    </form>{:else if currentMediaId}<p class="empty">{text("No description", "Нет описания")}</p>{/if}
  </div>
  <div class="library-view" hidden={view !== "bookmarks" || embedded}>
    {#if view === "bookmarks"}<UiContextMenu bind:this={rowMenu} label={text("Bookmark actions", "Действия с закладками")} holdOnControls={false} actionsFor={rowActions}><div class="cards mark-rows" style:--time-width={`${Math.max(5, formatTime(duration).length)}ch`}>{#each bookmarks as mark (mark.id)}{@render markRow(mark)}{/each}</div></UiContextMenu>{/if}
    {#if !bookmarks.length}<p class="empty">{text("No bookmarks for this recording yet.", "Для этой записи пока нет закладок.")}</p>{/if}
  </div>
  <div class="library-view" hidden={view !== "chapters"}>
    {#if chapterSuggestion && chapterSuggestion.mediaId === currentMediaId}{@const suggestion = chapterSuggestion}<div class="chapter-suggestion">
      <span>{text(`Chapters found in the ${chapterOriginLabel(suggestion.candidate)}: ${suggestion.count}`, `Найдены главы в тексте ${chapterOriginLabel(suggestion.candidate)}: ${suggestion.count}`)}</span>
      <UiButton size="medium" label={text("Add found chapters", "Добавить найденные главы")} text={text("Add", "Добавить")} disabled={busy} onclick={() => action(() => addChapters(suggestion.mediaId, suggestion.candidate, false))} />
      <UiButton size="medium" label={text("Do not offer these chapters again", "Больше не предлагать эти главы")} variant="icon" path={iconPaths.close} onclick={() => { dismissChapters(suggestion.mediaId); chapterSuggestion = null; }} />
    </div>{/if}
    {#if view === "chapters" && !embedded}<UiContextMenu bind:this={rowMenu} label={text("Chapter actions", "Действия с главами")} holdOnControls={false} actionsFor={rowActions}><div class="cards mark-rows" style:--time-width={`${Math.max(5, formatTime(duration).length)}ch`}>{#each chapters as chapter (chapter.id)}{@render markRow(chapter)}{/each}</div></UiContextMenu>{/if}
    {#if !chapters.length && currentMediaId && !embedded}<p class="empty">{text("No chapters yet.", "Глав пока нет.")}</p>{/if}
  </div>

  <div class="library-view" hidden={view !== "notes"}>
    {#if active && view === "notes"}{#each noteGroups as [target, group] (target)}
      {#if noteQuery}<h3 class="note-group-title">{mediaName(target)}</h3>{/if}
      <ul class="note-list">{#each group as note (note.id)}<li class="note-row" data-record-id={note.id} tabindex="-1">
        {#if note.value.time !== null}
          <UiButton size="medium" label={text("Go to", "Перейти к") + " " + formatTime(note.value.time)} class="note-position" text={formatTime(note.value.time)} disabled={navigationDisabled} onclick={() => openNote(note)} />
        {:else if noteQuery && target !== currentMediaId}
          <UiButton size="medium" label={text("Open recording", "Открыть запись")} class="note-position" variant="icon" path={iconPaths.play} disabled={navigationDisabled} onclick={() => openNote(note)} />
        {/if}
        <div class="note-copy"><TextEditor language="markdown" readOnly label={text("Note", "Заметка")} value={note.value.text} />{#if note.value.fragment}<blockquote>{note.value.fragment.quote}</blockquote>{/if}</div>
        <UiButton size="medium" label={text("Edit note", "Изменить заметку")} disabled={busy} onclick={() => editNote(note)} variant="icon" path={iconPaths.edit} />
      </li>{/each}</ul>
    {:else}
      {#if !editing || !noteEditorOpen}<p class="empty">{noteQuery ? text("No matching notes", "Заметок по запросу нет") : text("No notes for this recording", "У этой записи пока нет заметок")}</p>{/if}
    {/each}{/if}
    {#if alternativeNotes.length}<UiButton size="medium" label={String(text("Other note versions", "Другие версии заметок")) + " · " + String(alternativeNotes.length)} type="button" class="secondary" active={(showNoteVersions)} onclick={() => { showNoteVersions = !showNoteVersions; }} text={String(text("Other note versions", "Другие версии заметок")) + " · " + String(alternativeNotes.length)} /><div hidden={!showNoteVersions}>
      <p>{text("All versions stay in the data archive. Edit and save a version to make it current.", "Все версии сохраняются в архиве данных. Измените и сохраните нужную версию, чтобы сделать её текущей.")}</p>
      <ul>{#each alternativeNotes as note}<li><span class="note">{formatDateTime(note.updatedAt, $dateFormat, russian ? "ru" : "en")} · {note.value.text}</span><UiButton size="medium" label={String(text("Edit this version", "Изменить эту версию"))} disabled={busy} onclick={() => editNote(note)} text={String(text("Edit this version", "Изменить эту версию"))} /></li>{/each}</ul>
    </div>{/if}
  </div>

  <div class="library-view subtitle-workspace" hidden={view !== "subtitles"}>
    {#if editing && subtitleEditId}<form data-draft-editor class="editor" onsubmit={event => { event.preventDefault(); void autosave.finish(); }}>
      <TextEditor bind:this={subtitleEditor} class="document-editor" fill label={text("Subtitle source SRT / VTT", "Исходник субтитров SRT / VTT")} maxLength={1000000} value={subtitleSource} oninput={value => updateDraft(value)} />
    </form>
    {:else if subtitle}
      {#if subtitleView === "cues"}<div class="reader-scroll"><ul class="cues" bind:this={cueList}>{#each subtitle.value.cues.slice(0, cueLimit) as cue, idx}<li data-cue={idx} class:current={displayTime >= cue.start && displayTime < cue.end}>
        <UiCheckboxButton compact label={text("Select line " + String(idx + 1), "Выбрать строку " + String(idx + 1))} checked={selectedCues.includes(idx)} onchange={checked => selectedCues = checked ? [...selectedCues, idx] : selectedCues.filter(value => value !== idx)} text="" />
        <UiButton size="medium" label={formatTime(cue.start)} class="cue-time" disabled={navigationDisabled} onclick={() => navigateTo(cue.start)} text={formatTime(cue.start)} /><span class="cue-text">{cue.text}</span>
      </li>{/each}</ul>{#if cueLimit < subtitle.value.cues.length}<UiButton size="medium" label={text("Show 100 more", "Ещё 100 строк")} onclick={() => { cueLimit += 100; }} text={text("Show 100 more", "Ещё 100 строк")} />{/if}</div>
      {:else}<TextEditor class="document-editor" fill readOnly label={text("Original subtitles", "Исходные субтитры")} value={subtitle.value.original} />{/if}
    {:else}<p class="empty">{text("No downloaded subtitles", "Скачанных субтитров пока нет")}</p>{/if}
  </div>
  <div class="library-view" hidden={view !== "comments"}>
    <div class="comment-cards">{#each shownComments as comment (comment.id)}<article>
      <div class="comment-card-toolbar">
        <UiCheckboxButton compact label={comment.author || text("Comment", "Комментарий")} checked={selectedComments.includes(comment.id)} onchange={checked => selectedComments = checked ? [...selectedComments, comment.id] : selectedComments.filter(id => id !== comment.id)} />
        <div class="comment-card-actions">
          <UiButton label={text("Copy comment", "Копировать комментарий")} size="small" variant="icon" path={iconPaths.copy} onclick={() => action(() => copyText(comment.text))} />
          <UiButton label={text("Copy comment link", "Копировать ссылку комментария")} size="small" variant="icon" path={iconPaths.link} onclick={() => action(() => copyText(comment.url))} />
          <UiButton label={text("Import comment timestamps", "Импорт таймстампов комментария")} size="small" variant="icon" path={iconPaths.clock} onclick={() => action(() => importTimestamps("comment", comment.text))} />
        </div>
      </div>
      <p class="recording-text">{#if embedded}{@render linked(comment.text)}{:else}{comment.text}{/if}</p>
    </article>{/each}
    {#each savedComments as comment (comment.id)}
      {@const commentText = commentDrafts[comment.id] ?? comment.value.edited ?? comment.value.original}
      {@const commentEditor = savedCommentEditorText(comment.value.original, commentText)}
      <article data-record-id={comment.id} tabindex="-1">
        {#if embedded && !editing}<p class="recording-text">{@render linked(commentText)}</p>{:else}
        <form data-draft-editor class="editor" onsubmit={event => { event.preventDefault(); void autosave.finish(); }}>
          <TextEditor language="markdown" readOnly={!editing} rows={3} label={text("Saved comment", "Сохранённый комментарий")} placeholder={text("Comment", "Комментарий")} caption={commentEditor.author} maxLength={1000000 - commentEditor.prefix.length} value={commentEditor.body} onfocus={() => focusHistory(currentMediaId + ":comment:" + comment.id)} onformat={breakEditGroup} oninput={value => updateComment(comment, commentEditor.prefix + value)}>
            {#snippet actions()}
              <UiButton label={text("Copy saved comment", "Копировать сохранённый комментарий")} size="small" variant="icon" path={iconPaths.copy} onclick={() => action(() => copyText(commentText))} />
              <UiButton label={text("Import comment timestamps", "Импорт таймстампов комментария")} size="small" variant="icon" path={iconPaths.clock} onclick={() => action(() => importTimestamps("comment", commentText))} />
            {/snippet}
          </TextEditor>
        </form>{/if}
      </article>
    {/each}</div>
    {#if hiddenComments.length}<UiButton size="medium" filled={false} label={showHiddenComments ? text("Hide emoji comments", "Скрыть комментарии из эмодзи") : text("Show hidden comments", "Показать скрытые комментарии")} text={showHiddenComments ? text("Hide again", "Скрыть снова") : text(`Hidden: ${hiddenComments.length}`, `Скрыто: ${hiddenComments.length}`)} onclick={() => { showHiddenComments = !showHiddenComments; }} />{/if}
    {#if !comments.length && !savedComments.length}<p class="empty">{text("No saved comments", "Нет сохранённых комментариев")}</p>{/if}
  </div>
  {#if currentMediaId}
    <!-- Room under the last row, so the round action does not cover it. -->
  <div aria-hidden="true" style:height={`${(embedded ? 0 : timelineHeight) + 6 + (floating ? 48 : 0)}px`}></div>
  {#if floating}{@const main = floating}<FloatingAction label={main.label} path={main.path} bottomOffset={bottomOffset + timelineHeight} disabled={busy} onclick={main.run} />{/if}
    {#if !embedded}<div class="timeline-dock" bind:this={timelineDock} bind:clientHeight={timelineHeight} style:left={`${dockBox.left}px`} style:width={`${dockBox.width}px`} style:bottom={`calc(max(6px, var(--app-safe-bottom)) + ${bottomOffset ? bottomOffset + 6 : 0}px)`}><EditorTimeline time={displayTime} previewing={seekPending} duration={timelineDuration} {points} activity={playbackState?.libraryMediaId === currentMediaId ? playbackState.sleep?.timeline ?? [] : []} disabled={navigationDisabled} {russian} onseek={navigateTo} /></div>{/if}
  {/if}
  {#if !currentMediaId}<p>{text("Open a recording", "Откройте запись")}</p>{/if}
</section>

<style>
  section { min-width: 0; }
  .draft-actions, .editor-actions { display: flex; align-items: center; gap: var(--app-space-1); }
  .editor-actions { width: 100%; min-height: 26px; gap: var(--app-space-1); }
  .editor-actions[hidden] { display: none; }
  .section-actions { display: flex; align-items: center; justify-content: safe flex-end; gap: var(--app-space-half); min-width: 0; margin-inline-start: auto; overflow-x: auto; scrollbar-width: none; }
  .section-actions > :global(.ui-button) { flex-shrink: 0; }
  .timeline-dock { position: fixed; z-index: 23; box-sizing: border-box; padding: 2px 0; background: var(--karatala-color-background); }
  .inactive { visibility: hidden; }
  .section-icons { width: max-content; margin-left: auto; }
  .section-icons :global(.is-empty-view:not([aria-pressed="true"])) { opacity: .45; }
  .section-icons :global(.ui-segmented-button) { font-variant-numeric: tabular-nums; }
  .subtitle-toolbar { width: 100%; margin: 0; justify-content: flex-end; }
  /* The strip scrolls sideways, so it clips; 2 px inside at the top (taken back by the margin) leave room for a tab that rises on hover. */
  .tab-strip { flex: 0 1 auto; min-width: 0; max-width: calc(100% - 48px); margin-left: auto; overflow-x: auto; padding-top: var(--app-space-half); margin-top: -2px; }
  .view-caption { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--ui-font-small); text-transform: uppercase; letter-spacing: .04em; color: var(--karatala-color-focus); }
  .save-status { color: var(--karatala-color-muted); display: flex; align-items: center; }
  .cards.mark-rows { gap: var(--app-space-half); }
  /* A row is lower than the 44px swipe button; center the track of the shared slot too. */
  .mark-rows :global(.swipe-slot) { place-content: center; }
  .selection-count { min-width: 2ch; text-align: center; font-variant-numeric: tabular-nums; }
  .confirm-text { margin: 0 0 var(--app-space-2); overflow-wrap: anywhere; }
  /* Swipe or the context menu deletes a row. This empty anchor only places the confirmation popup of a named row. */
  .confirm-anchor { display: block; width: 0; height: 28px; }
  .confirm-actions { display: flex; justify-content: flex-end; gap: var(--app-space-1); }
  .view-tools { display: flex; flex-wrap: wrap; align-items: center; gap: var(--app-space-1); margin: var(--app-space-1) 0; }
  .view-tools > form { width: 100%; margin-top: 0; }
  .view-tools > :global(.ui-text-input) { flex: 1; min-width: 100px; }
  .reader-toolbar { position: sticky; top: calc(var(--app-nav-height) + var(--app-safe-top)); z-index: 5; background: var(--karatala-color-background); padding: var(--app-space-1) 0; margin-bottom: var(--app-space-1); }
  .reader-toolbar, .subtitle-toolbar { display: flex; flex-wrap: wrap; align-items: center; gap: var(--app-space-1); }
  .section-tabs { display: flex; align-items: center; gap: var(--app-space-2); width: 100%; min-width: 0; }
  .compact .section-tabs { flex-direction: column; align-items: stretch; gap: var(--app-space-1); }
  .compact .view-caption { flex: none; width: 100%; min-height: 16px; line-height: 16px; }
  .compact .tab-strip { flex: none; align-self: flex-end; max-width: 100%; }
  .track-choice { min-width: 70px; max-width: 260px; flex: 1 1 96px; margin-inline-end: auto; }
  .material-status { font-size: var(--ui-font-small); color: var(--karatala-color-muted); margin: var(--app-space-half) 0 var(--app-space-2); }
  form, .actions { display: flex; flex-wrap: wrap; align-items: center; gap: var(--app-space-2) var(--app-space-2); margin-top: var(--app-space-2); }

  .wide { flex: 1; min-width: 180px; }
  :global([data-ui-owner="LibraryPanel"]) :global(.clock) { width: 84px; }
  p, li { font-size: var(--ui-font-normal); line-height: 1.45; color: var(--karatala-color-text); }
  p { margin: var(--app-space-2) 0; }
  ul { padding: 0; margin: var(--app-space-2) 0 0; list-style: none; }
  li { display: flex; flex-wrap: wrap; gap: var(--app-space-2); align-items: center; margin-top: var(--app-space-1); overflow-wrap: anywhere; }
  :global([data-ui-owner="LibraryPanel"]) :global(.entry) { text-align: start; flex: 1; min-width: 120px; }
  .editor { display: grid; gap: var(--app-space-2); margin-top: 0; }
  :global([data-ui-owner="LibraryPanel"]) :global(.document-editor) { --ui-text-editor-height: max(96px, calc(var(--app-viewport-height, 100dvh) - var(--app-nav-height) - var(--editor-footer-height) - var(--editor-heading-height) - var(--editor-toolbar-height) - var(--editor-context-height) - 32px)); height: var(--ui-text-editor-height); }
  .editor .actions { margin: 0; }
  .reader-scroll { scrollbar-width: thin; scrollbar-gutter: stable both-edges; max-height: calc(var(--app-viewport-height, 100dvh) - var(--app-nav-height) - var(--editor-footer-height) - var(--editor-heading-height) - var(--editor-toolbar-height) - var(--editor-context-height) - 50px); min-height: 96px; overflow: auto; }
  .metadata-layout { margin-bottom: var(--app-space-2); display: grid; grid-template-columns: 72px minmax(0, 1fr); align-items: center; gap: var(--app-space-2) var(--app-space-2); }
  .metadata-layout.without-cover { grid-template-columns: minmax(0, 1fr); }
  .cover-editor { min-width: 0; }
  .cover-preview, .cover-editor :global(.cover-button) { position: relative; width: 100%; height: auto; aspect-ratio: 16 / 10; padding: 0; overflow: hidden; border-radius: 4px; }
  .metadata-layout img { display: block; width: 100%; height: 100%; object-fit: cover; }
  .replace-cover-icon { position: absolute; inset: 0; display: grid; place-items: center; color: var(--app-on-cover); filter: drop-shadow(0 1px 2px var(--app-cover-shadow)); }
  .cover-placeholder { width: 100%; height: 100%; display: grid; align-content: center; justify-items: center; gap: 1px; border: 1px dashed var(--karatala-color-muted); border-radius: 4px; background: var(--karatala-color-surface); color: var(--karatala-color-muted); font-size: var(--ui-font-small); }
  .title-editor, .metadata-access { grid-column: 1 / -1; min-width: 0; }
  .title-editor { display: grid; gap: var(--app-space-2); margin: 0; }
  .album-editor { grid-column: 1 / -1; display: grid; grid-template-columns: auto minmax(0, 1fr); align-items: center; gap: var(--app-space-2); margin: 0; color: var(--karatala-color-muted); overflow-wrap: anywhere; }
  .album-editor :global(.ui-text-input) { width: 100%; }
  .author-choices { grid-column: 2; display: flex; flex-wrap: wrap; gap: var(--app-space-1); }
  .author-choices :global(.ui-button) { max-width: 100%; height: auto; min-height: var(--karatala-control-small); white-space: normal; text-align: start; font-size: var(--ui-font-normal); }
  .title-editor :global(.ui-text-area) { field-sizing: content; min-block-size: calc(3em + 18px); max-block-size: calc(4.5em + 18px); resize: none; overflow-wrap: anywhere; }
  .source-url { min-width: 0; margin: 0; color: var(--karatala-color-muted); overflow-wrap: anywhere; }
  .source-address { display: grid; grid-template-columns: minmax(0, 1fr) max-content; align-items: center; gap: var(--app-space-1); }
  .source-address .source-url { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; line-clamp: 2; overflow: hidden; }
  .copy-announcement { position: absolute; width: 1px; height: 1px; clip-path: inset(50%); overflow: hidden; }

  :global([data-ui-owner="LibraryPanel"]) :global(.note), :global([data-ui-owner="LibraryPanel"]) :global(.recording-text), :global([data-ui-owner="LibraryPanel"]) :global(blockquote), :global([data-ui-owner="LibraryPanel"]) :global(pre) { white-space: pre-wrap; overflow-wrap: anywhere; }
  .recording-text { font-size: var(--ui-font-normal); line-height: 1.55; }
  .cards { display: grid; gap: var(--app-space-1); }
  .comment-cards article { padding: var(--app-space-2) var(--app-space-2); border-radius: var(--app-radius-control); background: var(--karatala-color-surface); }
  .bookmark-editor { min-width: 0; display: block; margin: 0; }
  [data-record-id]:focus { outline: 2px solid var(--karatala-color-focus); outline-offset: -2px; }
  .note-group-title { margin: var(--app-space-2) 0 var(--app-space-half); font-size: inherit; overflow-wrap: anywhere; }
  .note-list { display: grid; gap: var(--app-space-1); margin: var(--app-space-1) 0 0; }
  .note-list .note-row { display: flex; flex-wrap: nowrap; align-items: flex-start; gap: var(--app-space-1); margin: 0; padding: var(--app-space-1); border-radius: var(--app-radius-control); background: var(--karatala-color-surface); }
  .note-row :global(.note-position) { flex-shrink: 0; font-variant-numeric: tabular-nums; }
  .note-copy { flex: 1; min-width: 0; padding-inline: var(--app-space-1); --reader-max-height: none; }
  .note-copy blockquote { margin-bottom: 0; }
  small { color: var(--karatala-color-muted); font-size: var(--ui-font-small); font-weight: normal; }
  .comment-cards { display: grid; gap: var(--app-space-2); margin-top: var(--app-space-2); }
  .chapter-suggestion { display: flex; align-items: center; gap: var(--app-space-2); margin: var(--app-space-2) 0; padding: var(--app-space-2) var(--app-space-2) var(--app-space-2) var(--app-space-3); border-radius: var(--app-radius-control); background: var(--karatala-color-surface); }
  .chapter-suggestion span { flex: 1; min-width: 0; }
  .comment-cards article { min-width: 0; padding: var(--app-space-1); }
  .comment-card-toolbar, .comment-card-actions { display: flex; align-items: center; gap: var(--app-space-half); min-width: 0; }
  .comment-card-toolbar { justify-content: space-between; }
  .comment-card-toolbar :global(.ui-check-button) { min-width: 0; }
  .comment-card-toolbar :global(.ui-check-button > span:first-child) { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .comment-card-actions { justify-content: flex-end; flex-shrink: 0; }
  .comment-cards .recording-text { margin: var(--app-space-1) 0 0; font-size: inherit; line-height: 1.5; }
  blockquote { margin: var(--app-space-2) 0; padding: var(--app-space-2) var(--app-space-2); border-radius: var(--app-radius-control); background: var(--karatala-color-neutral); font-size: var(--ui-font-normal); }
  .cues { margin-top: 0; }
  .cues .current { background: var(--karatala-color-selection); color: var(--karatala-color-on-selection); }
  :global([data-ui-owner="LibraryPanel"]) :global(.cue-time) { flex: 0 0 auto; }
  .cue-text { flex: 1; min-width: 0; white-space: pre-wrap; }
  .empty { color: var(--karatala-color-muted); }
  /* Player details: times seek and links open, inside the plain text. */
  .linked-time { padding: 0; border: none; background: none; color: var(--karatala-color-focus); font: inherit; font-variant-numeric: tabular-nums; cursor: pointer; }
  .linked-time:disabled { color: var(--karatala-color-muted); cursor: default; }
  .recording-text a { color: var(--karatala-color-focus); overflow-wrap: anywhere; }
  .embedded .reader-toolbar { position: static; margin-bottom: 0; }
  .embedded .reader-scroll { max-height: none; overflow: visible; scrollbar-gutter: auto; }
  .embedded .section-tabs { display: none; }
  /* In the details the description and subtitle editors change in place; they take most of the window and leave the tabs in view. */
  .embedded :global(.document-editor) { --ui-text-editor-height: max(200px, calc(var(--app-viewport-height, 100dvh) * .55)); }
  :global([data-ui-owner="LibraryPanel"]) :global(.secondary) { margin-top: var(--app-space-2); }
  @media (max-width: 540px) { .tab-strip { scrollbar-width: none; } .reader-scroll { scrollbar-gutter: auto; } }
</style>
