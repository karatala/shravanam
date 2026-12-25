<script lang="ts">
  import UiThemeSelect from "@karatala/ui/UiThemeSelect.svelte";
  import { appTheme, setAppTheme, themeEditorOpen } from "./app-theme";
  import { themeList, themeModes } from "./own-themes";

  import { localization, setAppLanguage } from "./localization";
  import DateFormatSetting from "./DateFormatSetting.svelte";
  import YouTubeLinkSettings from "./YouTubeLinkSettings.svelte";
  import UiSelect from "@karatala/ui-rachana/UiSelect.svelte";
  import FilenameIdsSettings from "./FilenameIdsSettings.svelte";
  import AppDataFolderSettings from "./AppDataFolderSettings.svelte";
  import DataFolderSettings from "./DataFolderSettings.svelte";
  import SystemControlsSettings from "./SystemControlsSettings.svelte";
  import CardSwipeSettings from "./CardSwipeSettings.svelte";
  import StorageSettings from "./StorageSettings.svelte";
  import NotificationButtonsSettings from "./NotificationButtonsSettings.svelte";
  import PlaybackModes from "./PlaybackModes.svelte";
  import { createPlaybackReturn } from "./playback-return";
  import { siteMediaErrorText } from "./sites/resolve";
  import { clampSeek, createPlaybackSeek, type PlaybackSeek } from "./playback-seek";
  import { activityMergeSeconds, setActivityMergeSeconds, returnPointMinutes, setReturnPointMinutes } from "./timeline-preferences";
  import type { ClipboardMarker } from "./marker-clipboard";
  import ErrorNotice from "./ErrorNotice.svelte";
  import UiZoomSelect from "@karatala/ui-rachana/UiZoomSelect.svelte";
  import UiHelp from "@karatala/ui-rachana/UiHelp.svelte";
  import { uiScale, setUiScale } from "./ui-scale";
  import { tooltipDelay, setTooltipDelay } from "./tooltip-delay";
  import { TOOLTIP_DELAY_OPTIONS } from "@karatala/ui/tooltip-delay.ts";
  import RecordingCover from "./RecordingCover.svelte";
  import SeekIcon from "./SeekIcon.svelte";
  import { recordingCover } from "./recording-cover";
  import RecordingCard from "./RecordingCard.svelte";
  import { recordingCards, recordingCardData, recordingTrackTitle, type LibraryView } from "./recording-card";
  import { recordingPlaylist } from "./playlist-view";
  import { primaryRecords } from "./library";
  import RecordingStatus from "./RecordingStatus.svelte";
  import LogSettings from "./LogSettings.svelte";
  import LibraryHeader from "./LibraryHeader.svelte";
  import LibraryAddPopup from "./LibraryAddPopup.svelte";
  import DownloadIntake from "./DownloadIntake.svelte";
  import LinkIntake from "./LinkIntake.svelte";
  import { recordingTransfers } from "./recording-transfer";
  import { mdiPlaylistPlus } from "@mdi/js";
  import { readLibraryView, readSeparateLibraryViews, saveLibraryView, saveSeparateLibraryViews } from "./library-layout";
  import { collectionStackStyle, setCollectionStackStyle } from "./collection-stack";
  import { readLibrarySort, saveLibrarySort, type LibrarySort } from "./library-sort";
  import ResumePositions from "./ResumePositions.svelte";
  import PlayerDownload from "./PlayerDownload.svelte";
  import type { DownloadAvailability, DownloadStatus } from "./offline-downloads";
  import TrashPanel from "./TrashPanel.svelte";
  import TrashUndo from "./TrashUndo.svelte";
  import type { UndoRecording } from "./notices";
  import { recordingStateCommand, tombstonedRecordings, trashRecordingCommand, trashTargets, trashedRecordingIds, expiredTrash, type TrashTarget } from "./recording-trash";
  import { playbackCardAction } from "./playback-target";
  import { androidMediaLibraryId, androidPurgedNativeIds } from "./android-library";

  import { iconPaths } from "./icon-paths";
  import { readClipboardLink } from "./source-clipboard";
  import PlaybackQueueSheet from "./PlaybackQueueSheet.svelte";
  import type { BrowserMediaVisit } from "./sources";
  import { readDownloadChoice } from "./download-choice";
  import UiNumberStepper from "@karatala/ui-rachana/UiNumberStepper.svelte";
  import UiContextMenu from "@karatala/ui-rachana/UiContextMenu.svelte";
  import UiSwitch from "@karatala/ui-rachana/UiSwitch.svelte";
  import UiButton from "@karatala/ui/UiButton.svelte";
  import UiWheelButton from "@karatala/ui-rachana/UiWheelButton.svelte";
  import UiMiniPopup from "@karatala/ui-rachana/UiMiniPopup.svelte";
  import UiTextInput from "@karatala/ui-rachana/UiTextInput.svelte";
  import UiSegmentedGroup from "@karatala/ui-rachana/UiSegmentedGroup.svelte";
  import UiSegmentedButton from "@karatala/ui-rachana/UiSegmentedButton.svelte";
  import UiLoading from "@karatala/ui-rachana/UiLoading.svelte";
  import InlineSpinner from "./InlineSpinner.svelte";
  import BusyButton from "./BusyButton.svelte";
  import { onMount, tick, untrack } from "svelte";
  import { Capacitor } from "@capacitor/core";
  import { androidPlayer } from "./android-player";
  import { createBrowserPlayer } from "./browser-player";
  import { formatTime, initialPlaybackState, mediaAccept, tapeCorrection, validPlaybackCommand, type PlaybackState, type PlaybackCommand, type PlaybackError } from "./playback";
  import { DataError, type Library } from "./data/model";
  import { browserLibrary } from "./data/browser-store";
  import { purgeBrowserRecordings } from "./browser-data-folder";
  import LibraryTools from "./LibraryTools.svelte";
  import { droppedBrowserFiles, pickBrowserFiles, type BrowserMediaFile } from "./browser-files";
  import { BunPlayerError, createBunPlayer } from "./bun-player";
  import LibraryPanel from "./LibraryPanel.svelte";
  import NativeLibraryTools from "./NativeLibraryTools.svelte";
  import { requestLibrary, libraryFailure, type NativeLibraryState } from "./library-client";
  import type { LibraryCommand } from "./library";
  import type { RecentFile } from "./recent-history";
  import UiSegmentedControl from "@karatala/ui-rachana/UiSegmentedControl.svelte";
  import SleepPanel from "./SleepPanel.svelte";
  import PlaybackTimeline from "./PlaybackTimeline.svelte";
  import type { SleepCommand, SleepTimelineMarker } from "./sleep";
  import SourcesPanel from "./SourcesPanel.svelte";
  import AndroidDownloads from "./AndroidDownloads.svelte";
  import DownloadBanner from "./DownloadBanner.svelte";
  import { readRememberedView, restoreScroll, saveRememberedView } from "./view-memory";
  import { previewDownloadUrl, previewLibrary } from "./downloads-preview";
  import SourceFeedsPanel from "./SourceFeedsPanel.svelte";
  import { sourceFeedsAvailable } from "./source-feed-client";
  import { isCollectionLink } from "./source-feeds";
  import { androidMediaTools } from "./android-media-tools";
  import SavedItems from "./SavedItems.svelte";
  import SavedReader from "./SavedReader.svelte";
  import NotificationSettings from "./NotificationSettings.svelte";
  import { shouldAutoLoadYouTubeMaterials } from "./youtube-library";
  import { allowMaterialAttempt, rememberMaterialAttempt } from "./material-attempts";
  import { recordLog } from "./app-log";
  import SubtitlePreferences from "./SubtitlePreferences.svelte";
  import { subtitlePreferences, primarySubtitleLanguage } from "./subtitle-preferences";
  import { sourceBridge, sourceErrorText } from "./source-client";
  import { readCachedCover, writeCachedCover } from "./player-startup-cache";
  import { appPageIcons, appPageLabel, appPageOf, appPageTargets, splitPages, tabPreferences, type AppPageId } from "./app-pages";
  import PageTabsDialog from "./PageTabsDialog.svelte";
  import SelectionBar from "./SelectionBar.svelte";
  import AuthorsPanel from "./AuthorsPanel.svelte";
  import { clearRecordingSelection, recordingSelection, setRecordingCardContext } from "./recording-selection";

  let { connectionStatus = "", online = true }: { connectionStatus?: string; online?: boolean } = $props();

  const russian = $derived($localization.language === "ru");
  let languageSaveFailed = $state(false);
  const text = (english: string, translation: string) => russian ? translation : english;
  const speedSteps = [0.25, 0.5, 0.75, 0.8, 0.9, 1, 1.1, 1.2, 1.25, 1.5, 1.75, 2, 2.5, 3];
  let customSpeedOpen = $state(false);
  let customSpeedAnchor = $state<HTMLElement>();
  const desktop = Boolean(window.shravanamDesktopHost);
  const bunPlayer = window.shravanamBunHost ? createBunPlayer(window.shravanamBunHost.token) : null;
  const nativeDesktop = desktop || Boolean(bunPlayer);
  const androidDownloadsPreview = !!bunPlayer && location.hostname === "127.0.0.1" && new URLSearchParams(location.search).get("downloads") === "android";
  const desktopPlayer = () => bunPlayer ?? window.shravanamDesktop;
  const android = Capacitor.isNativePlatform() && Capacitor.getPlatform() === "android";
  const nativePlayer = nativeDesktop || android;
  const feedsSupported = sourceFeedsAvailable();
  $effect(() => { const languages = $subtitlePreferences.preferred; if (android && $localization.ready && Capacitor.isPluginAvailable("ShravanamMediaTools")) void androidMediaTools.captionPreferences({ languages }).catch(() => { libraryError = text("Cannot set video subtitle languages. Open Settings Subtitles and select the languages again.", "Не удалось задать языки субтитров видео. Повторно выберите языки в настройках субтитров."); }); });
  let playback: PlaybackState = $state(initialPlaybackState());
  let playbackRevision = 0;
  let playbackPending = 0;
  let playbackCommands: Promise<unknown> = Promise.resolve();
  let mediaChanges = $state(0);
  let seekPreview = $state.raw<PlaybackSeek | null>(null);
  const canSeek = $derived(!!playback.currentId && mediaChanges === 0 && (nativePlayer || !playback.loading));
  const seekPending = $derived(seekPreview !== null && seekPreview.recordingId === playback.currentId);
  const displayedTime = $derived(seekPending && seekPreview ? seekPreview.time : playback.time);
  const seeks = createPlaybackSeek(target => { seekPreview = target; }, commitSeek);
  $effect(() => { if (seekPreview && !seekPending) seeks.cancel(); });
  const coupledTape = $derived(playback.tapeIndependent === false && (playback.tapeRate ?? tapeCorrection.neutral) !== tapeCorrection.neutral);
  const youtubeAvailable = $derived(nativeDesktop || (android && playback.youtubeSupported === true));
  let interfaceError = $state<PlaybackError | null>(null);
  let mediaElement = $state<HTMLVideoElement>();
  let fileInput: HTMLInputElement;
  let browserPlayer: Awaited<ReturnType<typeof createBrowserPlayer>> | undefined;
  let mounted = false;
  let browserVersion = 0;
  let dragging = $state(false);
  let ready = $state(false);
  let link = $state(""), downloadLink = $state<string>(), playlistLink = $state("");
  let openingLink = $state(false), clipboardFailure = $state("");
  let androidBrowserError = $state("");
  let diagnosticsError = $state("");
  let nativeLibrary = $state.raw<NativeLibraryState | null>(null);
  let libraryError = $state("");
  let libraryLoading = $state(false);
  let shownLibraryTarget = $state<string | null>();
  let libraryTarget: string | null | undefined;
  let libraryBookmark = "";
  let backgroundError = $state("");
  let mpvPath = $state("");
  let savingMpvPath = $state(false);
  let miniHeight = $state(0), bannerHeight = $state(0);
  // Floating notices sit above the mini player, so they never cover the page header or its section tabs.
  $effect(() => { document.documentElement.style.setProperty("--app-mini-height", `${playerShown ? miniHeight : 0}px`); });
  // The round Add button sits above the mini player at the right; notices rise above it so it never covers their text or actions.
  $effect(() => { document.documentElement.style.setProperty("--app-add-space", panel === "saved" && savedView !== "trash" ? "48px" : "0px"); });
  let controlsWidth = $state(0);
  const narrowTransport = $derived(controlsWidth > 0 && controlsWidth < 236);
  let navigationWidth = $state(0), navigationHeight = $state(0);
  let settingsWidth = $state(0);
  let readerHeadingHeight = $state(0);
  let markerEditor = $state<{ flushNames: () => Promise<void> }>();
  const viewStorage = (() => { try { return localStorage; } catch { return null; } })();
  const rememberedView = androidDownloadsPreview ? null : readRememberedView(viewStorage);
  let panel = $state(androidDownloadsPreview ? "saved" : rememberedView && ["player", "saved", "settings", "editor"].includes(rememberedView.panel) ? rememberedView.panel : "player");
  let browserHistory = $state.raw<BrowserMediaVisit[]>([]);
  let historyLoading = $state(false);
  let browserHistoryError = $state("");
  let retryVisitUrl = $state("");
  let historyRequest = 0;
  const historySupported = $derived(nativeDesktop || android && playback.playlistQueueSupported);

  async function refreshBrowserHistory() {
    const request = ++historyRequest;
    historyLoading = true;
    browserHistoryError = "";
    retryVisitUrl = "";
    try {
      const visits = android ? (await androidPlayer.sourcePlaybackHistory()).items : (await sourceBridge()?.getState())?.browserHistory ?? [];
      if (request === historyRequest) browserHistory = visits;
    } catch (error) {
      if (request === historyRequest) browserHistoryError = sourceErrorText(error);
    } finally { if (request === historyRequest) historyLoading = false; }
  }
  $effect(() => {
    if (panel !== "saved" || savedView !== "recent" || !historySupported) return;
    const refresh = () => { if (!document.hidden) void refreshBrowserHistory(); };
    refresh();
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      historyRequest++;
      historyLoading = false;
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  });
  function openSourceTab(address?: string) {
    const query = new URLSearchParams({ tool: "sources", tab: "1" });
    if (address) query.set("address", address);
    window.open(`/?${query}`, "_blank", "noopener");
  }
  async function revisitBrowserMedia(url: string) {
    browserHistoryError = "";
    try {
      if (bunPlayer && !desktop) openSourceTab(url);
      else if (android) await androidPlayer.openBrowser({ url });
      else await sourceBridge()?.command({ type: "navigate", address: url });
    } catch (error) { retryVisitUrl = url; browserHistoryError = sourceErrorText(error); }
  }
  let queueOpen = $state(false), queueBusy = $state(false);
  let queueTrigger: HTMLElement | null = null;
  let queueError = $state<{ message: string; action: LibraryCommand } | null>(null);
  const playlistQueue = $derived(playback.playlistQueue);
  const queueSupported = $derived(!!playback.manualQueueSupported);
  const queuedCount = $derived(playlistQueue ? playlistQueue.mediaIds.length - playlistQueue.idx - 1 : 0);
  function openQueue(event: MouseEvent) {
    if (queueOpen) { closeQueue(); return; }
    queueTrigger = event.currentTarget as HTMLElement;
    queueOpen = true;
  }
  function closeQueue() {
    queueOpen = false;
    queueTrigger?.focus({ preventScroll: true });
    queueTrigger = null;
  }
  async function queueAction(action: LibraryCommand) {
    if (queueBusy) return false;
    queueBusy = true; queueError = null;
    try { await libraryCommand(action, false); return true; }
    catch (error) { queueError = { message: libraryFailure(error).split(" / ")[russian ? 1 : 0], action }; return false; }
    finally { queueBusy = false; }
  }
  function enqueue(mediaIds: string[], afterCurrent: boolean) { return queueAction({ type: "queue", mediaIds, afterCurrent }); }
  /** A newer choice replaces the recording that is still opening, so Play never waits for the previous one. */
  async function playQueued(action: LibraryCommand) {
    queueError = null;
    try { await libraryCommand(action, false); }
    catch (error) { queueError = { message: libraryFailure(error).split(" / ")[russian ? 1 : 0], action }; }
  }
  function playFromQueue(mediaId?: string, index?: number) {
    if (mediaId === undefined || index === undefined || index === playlistQueue?.idx) return command({ type: "toggle" });
    if (queueSupported) return playQueued({ type: "queue-play", mediaId, index });
    return playQueued({ type: "play", mediaId, playlistId: playlistQueue?.id, time: 0 });
  }
  /** Stays on the current page: the banner and the playlist card show the queue at once. */
  async function queueAndroidPlaylist(id: string) { await androidDownloadsPanel?.enqueuePlaylist(id, readDownloadChoice(localStorage)); }
  type NavigationEntry = { panel: string; savedView: string; settingsPage: string; scroll: number };
  let navigationHistory = $state.raw<NavigationEntry[]>([]);
  let navigationRevision = 0;
  let settingsPage = $state(rememberedView?.settingsPage || "player");
  const settingsSections = $derived([{ value: "player", label: text("General", "Общие"), icon: "settings" as const }, { value: "notifications", label: text("Alerts", "Оповещения"), icon: "volume" as const }, { value: "sleep", label: text("Sleep", "Сон"), icon: "moon" as const }, { value: "speech", label: text("Voice and time", "Голос и время"), icon: "clock" as const }, { value: "subtitles", label: text("Subtitles", "Субтитры"), icon: "subtitles" as const }, { value: "data", label: text("Data", "Данные"), icon: "library" as const }, { value: "logs", label: text("Log", "Журнал"), icon: "description" as const }, ...((nativeDesktop || android && playback.sourceScriptsSupported) ? [{ value: "scripts", label: text("Site scripts", "Скрипты сайтов"), icon: "code" as const }] : [])]);
  let addingBookmark = $state(false);
  let bookmarkError = $state("");
  let intakeMenu = $state<{ openFromTrigger: (trigger: HTMLElement, keyboard: boolean) => boolean }>();
  let savedView = $state(androidDownloadsPreview ? "downloads" : rememberedView?.savedView || "materials");
  let libraryQuery = $state(rememberedView?.query ?? ""), librarySearching = $state(!!rememberedView?.query), libraryAdding = $state(false);
  let separateLibraryViews = $state(readSeparateLibraryViews());
  let commonLibraryView = $state(readLibraryView()), tabLibraryViews = $state<Record<string, LibraryView>>({});
  const libraryView = $derived(separateLibraryViews ? tabLibraryViews[savedView] ?? readLibraryView(savedView) : commonLibraryView);
  let androidDownloadsPanel = $state<AndroidDownloads>(), desktopDownloadsPanel = $state<SourcesPanel>();
  const downloadPanel = $derived(android || androidDownloadsPreview ? androidDownloadsPanel : desktopDownloadsPanel);
  function chooseLibraryView(view: LibraryView) {
    if (separateLibraryViews) tabLibraryViews[savedView] = view;
    else commonLibraryView = view;
    saveLibraryView(view, separateLibraryViews ? savedView : undefined);
  }
  function setSeparateLibraryViews(enabled: boolean) {
    if (!enabled) {
      commonLibraryView = libraryView;
      saveLibraryView(commonLibraryView);
    }
    separateLibraryViews = enabled;
    saveSeparateLibraryViews(enabled);
  }
  let libraryControlsHeight = $state(0);
  let librarySorts = $state<Record<string, LibrarySort>>({});
  const librarySort = $derived(librarySorts[savedView] ?? readLibrarySort(savedView));
  function chooseLibrarySort(mode: LibrarySort) {
    librarySorts[savedView] = mode;
    saveLibrarySort(savedView, mode);
  }
  let lastTrashed = $state.raw<UndoRecording | null>(null), trashBusy = $state(false);
  let trashPanel = $state<TrashPanel>();
  let trashWrites: Promise<void> = Promise.resolve(), libraryRead = 0;
  let downloadAvailability = $state<DownloadAvailability>("unknown"), currentDownloadUrl = $state("");
  let currentDownloads = $state.raw<readonly DownloadStatus[]>([]);
  let recordingStatus = $state<RecordingStatus>();
  let savedItemsPanel = $state<{ shareRecording: (mediaId: string) => Promise<void> }>();
  let playlistsPanel = $state<SourceFeedsPanel>();
  let browserSaved = $state.raw<Library | null>(null);
  let readerMediaId = $state<string | null>(null);
  let libraryPanel = $state<LibraryPanel>();
  let readerMode = $state<"read" | "edit">("edit");
  let browserOpening = $state(false);
  let readerRequest = $state(0);
  let focusedRecordId = $state<string | null>(null);
  let materialsLoading = $state(false);
  let materialsError = $state("");
  let materialsTarget = $state<string | null>(null);
  let materialRequest = 0;
  const materialAttempts = new Set<string>();
  const savedMpvPath = $derived(playback.mpvPath ?? "");
  const mpvExample = navigator.platform.startsWith("Win") ? "C:\\Players\\mpv\\mpv.exe" : "/usr/local/bin/mpv";
  const playerPathFailure = $derived(["missing-player", "player-path", "player-settings"].includes((interfaceError ?? playback.error)?.code ?? ""));
  $effect(() => { mpvPath = savedMpvPath; });
  $effect(() => { if (playerPathFailure) untrack(openPlayerSettings); });
  const emptyHistoryLibrary: Library = { schemaVersion: 1, records: [] };
  const recentFiles = $derived.by(() => {
    const files: RecentFile[] = [];
    const purged = android && savedLibrary ? androidPurgedNativeIds(savedLibrary) : new Set<string>();
    function add(items: import("./playback").MediaItem[], target: RecentFile["target"]) {
      for (const item of items) {
        const mediaId = logicalMediaId(item);
        if (!purged.has(item.id) && (!mediaId || !trashedIds.has(mediaId))) files.push({ item, mediaId, title: libraryItemTitle(item), target });
      }
    }
    if (playback.items.length > 1) add(playback.items, "select");
    add(playback.recent, "recent");
    if (nativeDesktop || android) add(playback.recentLinks ?? [], android ? "recent" : "select");
    return files;
  });
  const current = $derived(playback.items.find(item => item.id === playback.currentId));
  const currentLibraryId = $derived(android ? shownLibraryTarget === playback.currentId ? nativeLibrary?.mediaId ?? null : null : nativeDesktop ? playback.libraryMediaId ?? null : playback.libraryMediaId ?? playback.items.find(item => item.id === playback.currentId)?.libraryMediaId ?? playback.currentId);
  const savedLibrary = $derived(nativeLibrary?.library ?? browserSaved);
  const libraryCards = $derived(recordingCards(savedLibrary));
  const trashedIds = $derived(trashedRecordingIds(savedLibrary));
  const cardPlayback = $derived({ ...playback, libraryMediaId: currentLibraryId ?? undefined });
  const currentRecord = $derived(savedLibrary?.records.find(record => record.kind === "media" && record.id === currentLibraryId));
  /** The recording that the person started here, until the host answers. The host reports a recording that it opens by itself. */
  let requestedOpening = $state.raw<{ mediaId: string } | null>(null);
  const openingMediaId = $derived(requestedOpening?.mediaId ?? (android ? playback.openingId ? androidMediaLibraryId(playback.openingId) : undefined : playback.openingMediaId ?? undefined));
  /** Player, the mini player and the queue show this recording at once, while its audio is still loading. */
  const openingCard = $derived(openingMediaId && openingMediaId !== currentLibraryId && libraryCards.has(openingMediaId) ? queueRecording(openingMediaId) : undefined);
  const shownMediaId = $derived(openingCard && openingMediaId ? openingMediaId : currentLibraryId);
  const playerShown = $derived(!!current || !!openingCard);
  const shownTime = $derived(openingCard ? 0 : displayedTime);
  const shownDuration = $derived(openingCard ? openingCard.duration ?? 0 : playback.duration);
  const currentTitle = $derived(openingCard ? openingCard.title : currentRecord?.kind === "media" ? currentRecord.value.title : current?.name);
  const readerTargetId = $derived(readerMediaId ?? currentLibraryId);
  const readerTitle = $derived(savedLibrary?.records.find(record => record.kind === "media" && record.id === readerTargetId));
  const sourcesVisible = $derived((nativeDesktop && !androidDownloadsPreview && panel === "saved" && savedView === "downloads") || ((nativeDesktop || android && playback.sourceScriptsSupported) && panel === "settings" && settingsPage === "scripts"));
  /** Fixed speeds, the current own speed when it is not one of them, and "Custom" at the end, which opens a number field. */
  const speedOptions = $derived([...new Set([...speedSteps, playback.speed])].sort((first, second) => first - second).map(speed => ({ value: String(speed), label: `${speed}×` })).concat({ value: "custom", label: "…" }));
  const playerCard = $derived(currentLibraryId ? libraryCards.get(currentLibraryId) : undefined);
  const queuePlaylist = $derived(playlistQueue ? savedLibrary?.records.find(record => record.kind === "playlist" && record.id === playlistQueue.id) : undefined);
  const queueMembership = $derived(queuePlaylist?.kind === "playlist" ? new Set(queuePlaylist.value.mediaIds) : undefined);
  const playerAlbum = $derived(openingCard ? openingCard.album ?? "" : playerCard?.album || (currentLibraryId && queueMembership?.has(currentLibraryId) && queuePlaylist?.kind === "playlist" ? queuePlaylist.value.title : ""));
  const currentTrackTitle = $derived(currentTitle === undefined ? undefined : recordingTrackTitle({ title: currentTitle, album: playerAlbum }));
  const playerPlaylist = $derived(savedLibrary && shownMediaId ? recordingPlaylist(primaryRecords(savedLibrary), shownMediaId, queuePlaylist?.id, playerAlbum) : undefined);
  const playerPlaylistTitle = $derived(playerAlbum || playerPlaylist?.title || "");
  function queueRecording(mediaId: string) {
    const data = recordingCardData(libraryCards, savedLibrary, {mediaId});
    if (data.album || !queueMembership?.has(mediaId) || queuePlaylist?.kind !== "playlist") return data;
    return { ...data, album: queuePlaylist.value.title };
  }
  // Android shows the restored recording before its library state arrives. Until then use the last confirmed cover instead of a provisional one.
  const libraryPending = $derived(android && !!current && !!playback.librarySupported && shownLibraryTarget !== playback.currentId && !libraryError);
  const resolvedCover = $derived(current ? playerCard?.cover ?? recordingCover(savedLibrary, {mediaId: currentLibraryId, url: playback.sourceUrl}) : undefined);
  const startupCover = $derived(libraryPending ? readCachedCover(localStorage, playback.currentId) : undefined);
  const playerCover = $derived(openingCard ? openingCard.cover : libraryPending ? startupCover ?? undefined : resolvedCover);
  const coverPending = $derived(!openingCard && libraryPending && startupCover === undefined);
  $effect(() => { if (android && current && !libraryPending) writeCachedCover(localStorage, playback.currentId, resolvedCover); });
  const inlineVideo = $derived(!openingCard && !nativePlayer && current?.kind === "video");
  let failedCover = $state<string>();
  /** With a cover, the editor button moves onto its corner. */
  const coverShown = $derived(!coverPending && !!playerCover && playerCover !== failedCover && !inlineVideo);
  const currentSleep = $derived(playback.sleep?.mediaId === (android ? playback.currentId : playback.libraryMediaId) ? playback.sleep : undefined);
  const nameCurrentMarkers = $derived.by(() => {
    const mediaId = currentSleep?.mediaId, libraryMediaId = currentLibraryId;
    return mediaId ? (markers: SleepTimelineMarker[], label: string) => nameMarkers(markers, label, mediaId, libraryMediaId) : undefined;
  });
  const pasteCurrentMarkers = $derived.by(() => {
    const mediaId = currentLibraryId;
    return mediaId ? (markers: ClipboardMarker[]) => pasteMarkers(markers, mediaId) : undefined;
  });
  const deleteCurrentMarkers = $derived.by(() => {
    const mediaId = currentSleep?.mediaId, libraryMediaId = currentLibraryId;
    return mediaId ? (markers: SleepTimelineMarker[]) => deleteMarkers(markers, mediaId, libraryMediaId) : undefined;
  });
  const returnTracker = createPlaybackReturn(localStorage);
  let returnPoints = $state.raw<readonly number[]>([]);
  const currentChapters = $derived((savedLibrary?.records ?? []).flatMap(record => record.kind === "chapter" && record.value.mediaId === currentLibraryId ? [{id: record.id, time: record.value.start, end: record.value.end, title: record.value.title}] : []).sort((left, right) => left.time - right.time));
  $effect(() => {
    const id = currentLibraryId ?? playback.currentId;
    returnTracker.sample(id && !playback.loading ? {id, time: playback.time, paused: playback.paused, speed: playback.effectiveSpeed ?? playback.speed, now: performance.now()} : undefined, $returnPointMinutes);
    returnPoints = id ? returnTracker.recent(id) : [];
  });
  const bookmarkMarkers = $derived((nativeLibrary?.library.records ?? []).filter(record => record.kind === "bookmark" && record.value.mediaId === currentLibraryId).map(record => ({ id: `library-${record.id}`, kind: "bookmark", time: record.kind === "bookmark" ? record.value.time : 0, label: record.kind === "bookmark" ? record.value.label : "", createdAt: record.updatedAt }) as SleepTimelineMarker));
  const playbackStatus = $derived(dragging ? text("Drop files here", "Отпустите файлы здесь") : openingCard ? current && !playback.paused ? text("Opening… The previous recording plays until then", "Открывается… Пока звучит прежняя запись") : text("Opening…", "Открывается…") : playback.loading || openingLink ? text("Opening media…", "Открытие медиа…") : playback.videoLoading ? text("Opening video…", "Подключение видео…") : libraryPending ? text("Loading recording data…", "Загрузка данных записи…") : materialsTarget === currentLibraryId && materialsLoading ? text("Loading materials…", "Загрузка материалов…") : current?.temporary ? text("Temporary file access", "Временный доступ к файлу") : "");
  const playbackBusy = $derived(!dragging && (!!openingCard || playback.loading || openingLink || !!playback.videoLoading || libraryPending || materialsTarget === currentLibraryId && materialsLoading));
  $effect(() => {
    const mediaId = currentLibraryId;
    const library = nativeLibrary?.library;
    const language = primarySubtitleLanguage($subtitlePreferences);
    if (!nativePlayer || !$localization.ready || !library || !mediaId || playback.loading || !shouldAutoLoadYouTubeMaterials(library, mediaId, language)) return;
    const key = `${mediaId}:${language}`;
    if (materialAttempts.has(key) || !allowMaterialAttempt(mediaId, language, materialStorage())) return;
    materialAttempts.add(key);
    void loadMaterials(mediaId, language, true);
  });
  const errorText = $derived.by(() => {
    const failure = interfaceError ?? playback.error ?? playback.videoError;
    if (!failure) return "";
    if (failure.code === "audio-processing") return text("The player could not process the audio. Press Play to retry. If it fails again, open Settings → General → Playback diagnostics. Your link and saved position are kept.", "Плеер не смог обработать звук. Нажмите «Воспроизвести» ещё раз. Если ошибка повторяется, откройте «Настройки → Общие → Диагностика плеера». Ссылка и сохранённая позиция останутся.");
    if (failure.code === "offline") return text("Cannot open the offline file. Open Downloads and retry the download. The saved position is kept.", "Не удалось открыть офлайн-файл. Откройте «Загрузки» и скачайте его повторно. Сохранённая позиция останется.");
    const name = failure.name ? ` «${failure.name}»` : "";
    if (failure.code === "video" && android) return text("Cannot open video. Choose a video file or a recorded YouTube video, check the connection, and select Watch again. Audio playback continues.", "Не удалось открыть видео. Выберите видеофайл или записанный ролик YouTube, проверьте соединение и снова выберите «Смотреть». Звук продолжает идти.");
    if (failure.code === "video") return text("Cannot open video.", "Не удалось открыть видео.");
    if (failure.code === "youtube-link") return text(`Cannot open link${name}. Paste an HTTPS link to one YouTube video or one recording page, for example https://www.youtube.com/watch?v=dQw4w9WgXcQ or https://audioveda.ru/audios/1762.`, `Не удалось открыть ссылку${name}. Вставьте HTTPS-ссылку на один ролик YouTube или на страницу одной записи, например https://www.youtube.com/watch?v=dQw4w9WgXcQ или https://audioveda.ru/audios/1762.`);
    if (failure.code.startsWith("site-")) { const [english, russian] = siteMediaErrorText(failure.code.slice(5), `https://${failure.name ?? ""}/`).split(" / "); return text(english, russian ?? english); }
    if (failure.code === "missing-downloader") return text("Cannot open YouTube: yt-dlp was not found. Add a current yt-dlp executable to PATH, or update IINA in Applications, then open the link again.", "Не удалось открыть YouTube: yt-dlp не найден. Добавьте актуальный исполняемый файл yt-dlp в PATH или обновите IINA в папке «Программы», затем откройте ссылку снова.");
    if (failure.code === "youtube" && android) return text(`Cannot open YouTube${name}. Check the connection and that the video plays without signing in, then open the link again. If it still fails, update the Android app.`, `Не удалось открыть YouTube${name}. Проверьте соединение и доступность ролика без входа в аккаунт, затем откройте ссылку снова. Если ошибка остаётся, обновите Android-приложение.`);
    if (failure.code === "youtube") return text(`Cannot open YouTube${name}. Check the connection and that the video plays without signing in. Update yt-dlp (or IINA if using its copy) and ensure a supported JavaScript runtime, for example Deno, is installed, then open the link again.`, `Не удалось открыть YouTube${name}. Проверьте соединение и доступность ролика без входа в аккаунт. Обновите yt-dlp (или IINA, если используется его копия) и проверьте наличие поддерживаемой среды JavaScript, например Deno, затем откройте ссылку снова.`);
    if (failure.code === "youtube-network") return text(`Cannot open YouTube${name}: the phone could not reach YouTube (no internet or no DNS answer). Check that Wi-Fi or mobile data works, then open the link again.`, `Не удалось открыть YouTube${name}: телефон не достучался до YouTube (нет интернета или не отвечает DNS). Проверьте, что работает Wi-Fi или мобильный интернет, и откройте ссылку снова.`);
    if (failure.code === "youtube-refused") return text(`YouTube found the video${name} but refused to send its audio to this network (HTTP 403). Retry later or switch between Wi-Fi and mobile data.`, `YouTube нашёл ролик${name}, но не отдаёт его звук в эту сеть (HTTP 403). Повторите позже или переключитесь между Wi-Fi и мобильным интернетом.`);
    if (failure.code === "youtube-live") return text("Cannot open this live or upcoming stream yet. Open a recorded YouTube video instead.", "Прямой эфир или запланированная трансляция пока не поддерживается. Откройте записанный ролик YouTube.");
    if (failure.code === "format") return text(`Cannot open${name}. Choose a supported audio or video file, for example book.mp3 or chapter.m4b.`, `Не удалось открыть${name}. Выберите аудио или видео поддерживаемого формата, например book.mp3 или chapter.m4b.`);
    if (failure.code === "missing-player") return text("Cannot start playback: no supported player was found. Enter the full path to mpv in Player settings below, apply it, then press Play or open the file again.", "Не удалось начать воспроизведение: плеер не найден. Укажите полный путь к mpv в настройках плеера ниже, примените его и нажмите «Воспроизвести» или откройте файл снова.");
    if (failure.code === "player-settings") return text("Cannot read or save the mpv path. Check free space and access to the application data folder, then apply the path again.", "Не удалось прочитать или сохранить путь к mpv. Проверьте свободное место и доступ к папке данных приложения, затем примените путь снова.");
    if (failure.code === "player-path") return text(`Cannot use mpv${name}. Enter the full path to its executable file, for example ${mpvExample}, without quotes or arguments. Check that it exists and can run, apply the path, then press Play. Clear the field to use automatic search.`, `Не удалось использовать mpv${name}. Укажите полный путь к исполняемому файлу, например ${mpvExample}, без кавычек и параметров. Проверьте, что файл существует и запускается, примените путь и нажмите «Воспроизвести». Очистите поле для автоматического поиска.`);
    if (failure.code === "iina-player") return text("Cannot connect to the IINA player started by Shravanam. Restart Shravanam and open the file again. If this continues, open IINA from Applications to check that macOS allows it to run.", "Не удалось подключиться к IINA, запущенному из Shravanam. Перезапустите Shravanam и откройте файл снова. Если ошибка осталась, откройте IINA из папки «Программы» и проверьте, что macOS разрешает его запуск.");
    if (failure.code === "player-closed") return text("Playback stopped unexpectedly.", "Воспроизведение неожиданно прервалось.");
    if (failure.code === "host") return text("Cannot connect to the local player. Start or restart bun run dev in the terminal, then reload this page.", "Нет связи с локальным плеером. Запустите или перезапустите bun run dev в терминале и обновите страницу.");
    if (failure.code === "picker") return text("Cannot open the system file dialog. Close any existing dialog and try again. On Linux, install zenity or kdialog if neither is available.", "Не удалось открыть системный диалог выбора файла. Закройте уже открытый диалог и повторите попытку. На Linux установите zenity или kdialog, если их нет.");
    if (failure.code === "native-drop") return text("Use Open files to select this file on the computer. A browser drop does not provide its disk path to the local player. File drops are supported in the desktop app window.", "Выберите этот файл через «Открыть файлы». При перетаскивании браузер не передаёт локальному плееру путь на диске. Перетаскивание доступно в окне desktop-приложения.");
    if (failure.code === "android-player") return text("Cannot connect to the Android player. Close and reopen the app. If this continues, install a current app build.", "Не удалось подключиться к плееру Android. Закройте и снова откройте приложение. Если ошибка повторяется, установите свежую сборку приложения.");
    if (failure.code === "access") return text(`Cannot access${name}. Select the file again with Open files and allow read access.`, `Нет доступа к файлу${name}. Выберите его снова через «Открыть файлы» и разрешите чтение.`);
    if (failure.code === "recent-access") return text(`Cannot reopen${name} automatically. Click it in Recent files to allow access, or select it again with Open files.`, `Не удалось автоматически открыть${name}. Нажмите на файл в списке последних, чтобы разрешить доступ, или выберите его снова через «Открыть файлы».`);
    if (failure.code === "changed-file") return text(`File${name} has changed. Select it again with Open files to open the current version.`, `Файл${name} изменился. Выберите его снова через «Открыть файлы», чтобы открыть текущую версию.`);
    if (failure.code === "library-changed") return text("Library data changed in another window. Reload this page, then reopen the media file.", "Данные библиотеки изменены в другом окне. Перезагрузите страницу и откройте медиафайл снова.");
    if (failure.code === "storage") return text("Cannot save playback progress or settings. Check free space and storage access, then try again.", "Не удалось сохранить позицию или настройки. Проверьте свободное место и доступ к хранилищу, затем повторите попытку.");
    if (failure.code === "open") return text(`Cannot read${name}. Check that the file exists and is accessible, then open it again.`, `Не удалось прочитать${name}. Проверьте, что файл существует и доступен, затем откройте его снова.`);
    if (playback.recentLinks?.some(item => item.id === playback.currentId)) return text("Cannot play the YouTube stream. Check the connection and press Play to get a fresh stream address and resume.", "Не удалось воспроизвести поток YouTube. Проверьте соединение и нажмите «Воспроизвести», чтобы получить новый адрес потока и продолжить.");
    return text(`Cannot play${name}. Press Play to retry. If playback still fails, check the file and try another format, for example MP3.`, `Не удалось воспроизвести${name}. Нажмите «Воспроизвести» для повторной попытки. Если ошибка осталась, проверьте файл или попробуйте другой формат, например MP3.`);
  });

  function browserFailure(error: unknown) {
    console.error(error);
    playback = { ...playback, loading: false, error: { code: error instanceof DataError && error.code === "changed" ? "library-changed" : "storage" } };
  }
  async function startBrowser(restore = false) {
    if (!mediaElement) return;
    const version = ++browserVersion;
    ready = false;
    const player = await createBrowserPlayer(mediaElement, next => { if (mounted && version === browserVersion) playback = next; });
    if (!mounted || version !== browserVersion) { await player.dispose(); return; }
    browserPlayer = player;
    if (restore) await player.restoreLast();
    if (!mounted || version !== browserVersion) return;
    ready = true;
    void import("./browser-data-folder").then(({ setExchangePlayer }) => { if (browserPlayer === player) return setExchangePlayer(player); }).catch(error => console.error("Cannot start the exchange with the library folder", error));
  }
  async function stopBrowser() {
    ready = false;
    seeks.cancel();
    browserVersion++;
    const player = browserPlayer;
    browserPlayer = undefined;
    if (player) void import("./browser-data-folder").then(({ setExchangePlayer }) => { if (!browserPlayer) return setExchangePlayer(null); });
    await player?.dispose();
  }
  function beginMediaChange() {
    mediaChanges++;
    playbackRevision++;
    seeks.cancel();
    return () => { mediaChanges--; };
  }
  function addFiles(files: BrowserMediaFile[]) {
    if (!browserPlayer) return;
    const finish = beginMediaChange();
    void browserPlayer.addFiles(files).catch(browserFailure).finally(finish);
  }

  /** With opens, later commands do not wait for this one: the desktop host opens links outside its queue, so Pause must reach it at once. */
  async function updatePlayback(operation: () => Promise<PlaybackState>, accepts = () => true, opens = false) {
    playbackRevision++;
    if (opens) {
      const next = await playbackCommands.then(operation);
      playbackRevision++;
      if (accepts()) playback = next;
      return;
    }
    playbackPending++;
    const pending = playbackCommands.then(operation);
    playbackCommands = pending.catch(() => {});
    try {
      const next = await pending;
      if (accepts()) playback = next;
    } finally { playbackPending--; }
  }

  function seekTo(time: number, resume = false) {
    if (!canSeek || !playback.currentId || !Number.isFinite(time)) return;
    seeks.submit({ recordingId: playback.currentId, time: clampSeek(time, playback.duration), resume });
  }
  function seekBy(seconds: number) { seekTo(displayedTime + seconds); }

  async function commitSeek(target: PlaybackSeek, isLatest: () => boolean) {
    const applies = () => isLatest() && canSeek && playback.currentId === target.recordingId;
    const moved = await sendPlayback({ type: "seek", time: target.time }, applies);
    if (moved && target.resume && playback.paused && applies()) await sendPlayback({ type: "pause", value: false }, applies);
  }

  async function sendPlayback(action: PlaybackCommand, applies = () => true) {
    function prepare() {
      if (!applies()) return false;
      if (action.type === "seek") {
        returnTracker.beforeSeek($returnPointMinutes);
        const id = currentLibraryId ?? playback.currentId;
        returnPoints = id ? returnTracker.recent(id) : [];
      }
      androidBrowserError = "";
      interfaceError = null;
      return true;
    }
    try {
      if (android && action.type === "audio-only" && !action.value && Capacitor.isPluginAvailable("ShravanamMediaTools")) await androidMediaTools.captionPreferences({ languages: $subtitlePreferences.preferred });
      if (["select", "recent", "open-youtube"].includes(action.type)) await markerEditor?.flushNames();
      if (nativePlayer) {
        if (!applies()) return false;
        await updatePlayback(() => {
          if (!prepare()) return Promise.resolve(playback);
          return android ? androidPlayer.playbackCommand({ command: action }) : desktopPlayer()!.playbackCommand(action);
        }, applies, nativeDesktop && ["select", "recent", "open-youtube"].includes(action.type));
        return applies() && !playback.error;
      }
      if (!browserPlayer || !prepare()) return false;
      await browserPlayer.command(action);
      return applies();
    } catch (error) {
      if (!applies()) return false;
      if (!nativePlayer) browserFailure(error);
      else { console.error(error); interfaceError = { code: error instanceof BunPlayerError ? error.code : "player", name: current?.name }; }
      return false;
    }
  }
  async function command(action: PlaybackCommand) {
    if (!validPlaybackCommand(action)) return;
    if (action.type === "seek") { seekTo(action.time); return; }
    if ((action.type === "pause" || action.type === "toggle") && seekPreview) seekPreview.resume = false;
    const replacesMedia = action.type === "select" || action.type === "recent" || action.type === "open-youtube";
    const finish = replacesMedia ? beginMediaChange() : undefined;
    try { await sendPlayback(action); }
    finally { finish?.(); }
  }
  async function refreshLibrary() {
    const request = ++libraryRead;
    if (!nativePlayer) { const state = await (await browserLibrary()).snapshot(); if (request === libraryRead) browserSaved = state; return; }
    if (!nativeDesktop && !(android && playback.librarySupported)) return;
    const target = android ? playback.currentId : playback.libraryMediaId;
    try {
      const state = await requestLibrary({ type: "state" });
      if (request !== libraryRead || target !== (android ? playback.currentId : playback.libraryMediaId)) return;
      nativeLibrary = state; shownLibraryTarget = target; libraryError = "";
    }
    catch (error) { if (request === libraryRead) libraryError = libraryFailure(error).split(" / ")[russian ? 1 : 0] ?? libraryFailure(error); }
  }
  function showPanel(next: string, scroll: number) {
    libraryAdding = false;
    panel = next;
    const revision = ++navigationRevision;
    void tick().then(() => { if (revision === navigationRevision) window.scrollTo(0, scroll); });
    if (next === "saved" || (!nativePlayer && next === "editor")) void refreshLibrary().catch(browserFailure);
  }
  function navigate(next: string, view?: Partial<Pick<NavigationEntry, "savedView" | "settingsPage">>) {
    if (next === panel && (view?.savedView ?? savedView) === savedView && (view?.settingsPage ?? settingsPage) === settingsPage) return;
    navigationHistory = [...navigationHistory.slice(-49), { panel, savedView, settingsPage, scroll: window.scrollY }];
    savedView = view?.savedView ?? savedView;
    settingsPage = view?.settingsPage ?? settingsPage;
    showPanel(next, 0);
  }
  /** Saves the page, search text and scroll position, so a reload or restart opens the same view. */
  function rememberView() { if (!androidDownloadsPreview) saveRememberedView({ panel, savedView, settingsPage, query: libraryQuery, scroll: window.scrollY }, viewStorage); }
  $effect(() => { void panel; void savedView; void settingsPage; void libraryQuery; untrack(rememberView); });
  onMount(() => {
    const stopRestore = rememberedView ? restoreScroll(rememberedView.scroll) : () => {};
    let timer: ReturnType<typeof setTimeout> | undefined;
    const scrolled = () => { clearTimeout(timer); timer = setTimeout(rememberView, 250); };
    addEventListener("scroll", scrolled, { passive: true });
    addEventListener("pagehide", rememberView);
    return () => { stopRestore(); clearTimeout(timer); removeEventListener("scroll", scrolled); removeEventListener("pagehide", rememberView); };
  });
  const pageAvailable = (page: AppPageId) => page === "downloads" ? !!(nativeDesktop || androidDownloadsPreview || android && playback.downloadsSupported) : page === "playlists" ? !!(feedsSupported || savedLibrary?.records.some(record => record.kind === "playlist")) : true;
  const pageSplit = $derived(splitPages($tabPreferences, pageAvailable));
  const downloadProgress = $derived(panel === "saved" && savedView === "downloads" ? undefined : downloadPanel?.downloadProgress());
  // The download banner takes its own place above the mini player. The Add button, the selection bar, Undo, the editor and the log stay above it.
  const bannerSpace = $derived(downloadProgress ? bannerHeight + 10 : 0);
  // All page tabs stay in one row: each one takes its size and a 2px gap between the two 26px side slots.
  const navigationSize = $derived(navigationWidth > 0 ? Math.max(20, Math.min(26, Math.floor((navigationWidth - 50) / Math.max(1, pageSplit.tabs.length)) - 2)) : 26);
  // The Read and Edit buttons move to the title row when the tabs leave no free place beside the menu.
  const modeInHeading = $derived((navigationWidth - pageSplit.tabs.length * (navigationSize + 2)) / 2 < 32 + 2 * (navigationSize + 2));
  const showsMode = $derived(panel === "editor" && !!readerTargetId && !!libraryPanel?.showsModeSwitch());
  const currentPage = $derived(appPageOf(panel, savedView));
  const browserAvailable = $derived(nativeDesktop || (android && !!playback.sourceBrowserSupported));
  let pageMenu = $state<{ openFromTrigger: (trigger: HTMLElement, keyboard: boolean) => boolean }>();
  let tabsDialogOpen = $state(false);
  function openPage(page: AppPageId) { const target = appPageTargets[page]; navigate(target.panel, target.savedView ? { savedView: target.savedView } : undefined); }
  function pageMenuActions() {
    return [
      ...pageSplit.menu.map(page => ({ label: appPageLabel(page, russian), path: iconPaths[page === currentPage ? "check" : appPageIcons[page]], run: () => openPage(page) })),
      ...(browserAvailable ? [{ label: text("Browser", "Браузер"), path: iconPaths.globe, disabled: !ready || browserOpening, run: () => { void openSourceBrowser(); } }] : []),
      { separator: true as const },
      { label: text("Customize tabs", "Настроить вкладки"), path: iconPaths.dashboard, run: () => { tabsDialogOpen = true; } },
    ];
  }
  async function browseAddress(url: string) {
    if (bunPlayer && !desktop) { openSourceTab(url); return; }
    browserOpening = true; androidBrowserError = "";
    try {
      if (android) await androidPlayer.openBrowser({ url });
      else { await sourceBridge()!.command({ type: "open-browser" }); await sourceBridge()!.command({ type: "navigate", address: url }); }
    } catch (error) { androidBrowserError = sourceErrorText(error); }
    finally { browserOpening = false; }
  }
  const currentSourceUrl = $derived(recordingSourceUrl(currentLibraryId) ?? playback.sourceUrl ?? undefined);
  /** Plays a web address in the application player, like a pasted link. With edit, the Editor opens for it once it plays. */
  async function playAddress(url: string, edit = false) {
    await command({ type: "open-youtube", url });
    if (edit) openEditor(); else navigate("player");
  }
  /** Opens the Editor for one recording, or for the current Player recording without an id. */
  function openEditor(mediaId?: string | null) { readerMediaId = mediaId ?? null; focusedRecordId = null; readerRequest++; navigate("editor"); }
  function recordingSourceUrl(mediaId: string | null | undefined) { return mediaId ? libraryCards.get(mediaId)?.sourceUrl ?? recordingCardData(libraryCards, savedLibrary, { mediaId }).sourceUrl : undefined; }
  /** Starts a download from a recording menu without leaving the page. The download banner shows the queue progress. */
  async function downloadAddress(url: string) {
    if (!downloadPanel?.canDownload()) throw new Error("Downloads are busy. Wait for the current download and try again. / Загрузки заняты. Дождитесь текущей загрузки и повторите.");
    await downloadPanel.download(url, readDownloadChoice(localStorage));
  }
  const transfers = $derived.by(() => { const items = downloadPanel?.transferItems(); return items && recordingTransfers(items, playback.cachedStreams); });
  setRecordingCardContext({
    trash: mediaId => trashLibraryItem(mediaId),
    browse: url => browserAvailable ? browseAddress(url) : undefined,
    download: url => (nativeDesktop || android && playback.downloadsSupported) ? downloadAddress(url).catch(problem => { libraryError = libraryFailure(problem).split(" / ")[russian ? 1 : 0] ?? libraryFailure(problem); }) : undefined,
    downloadedFacts: url => downloadPanel?.readyFacts(url),
    opening: mediaId => mediaId === (openingMediaId ?? (playback.loading ? currentLibraryId : undefined)),
    transfer: url => transfers && (transfers.get(url) ?? { state: "online" }),
    edit: mediaId => openEditor(mediaId),
    markListened: (mediaId, listened) => setListened(mediaId, listened),
    external: android ? url => androidPlayer.openInYoutubeApp({ url }).catch(problem => { libraryError = libraryFailure(problem).split(" / ")[russian ? 1 : 0] ?? libraryFailure(problem); }) : undefined,
  });
  $effect(() => { void panel; void savedView; untrack(() => clearRecordingSelection()); });
  async function setAuthors(mediaIds: string[], author: string) {
    if (!nativePlayer) throw new Error("Set authors in the desktop or Android app. / Авторов можно указать в приложении для компьютера или Android.");
    for (const mediaId of mediaIds) {
      const record = savedLibrary?.records.find(item => item.kind === "media" && item.id === mediaId);
      if (record?.kind !== "media" || (record.value.author ?? "") === author) continue;
      const value = { ...record.value };
      delete value.author;
      await libraryCommand({ type: "save", kind: "media", id: mediaId, value: { ...value, ...(author ? { author } : {}) } }, false);
    }
  }
  async function trashSelected(mediaIds: string[]) { for (const mediaId of mediaIds) await setTrashed(mediaId, true); }
  async function restoreSelected(mediaIds: string[]) { for (const mediaId of mediaIds) await restoreRecording(mediaId); }
  async function purgeSelected(mediaIds: string[]) {
    if (currentLibraryId && mediaIds.includes(currentLibraryId)) throw new Error("Open another recording before deleting the current one. / Чтобы удалить текущую запись, откройте другую.");
    const targets = savedLibrary ? trashTargets(savedLibrary).filter(target => mediaIds.includes(target.mediaId)) : [];
    if (targets.length) await purgeRecordings(targets);
  }
  function goBack() {
    const previous = navigationHistory.at(-1);
    if (!previous) return;
    navigationHistory = navigationHistory.slice(0, -1);
    savedView = previous.savedView;
    settingsPage = previous.settingsPage;
    showPanel(previous.panel, previous.scroll);
  }
  function openNoticeSource(event: Event) {
    if (!(event.target instanceof HTMLElement)) return;
    const source = event.target.closest<HTMLElement>("[data-notice-page]");
    const section = event.target.closest<HTMLElement>("[data-notice-settings]");
    if (source?.dataset.noticePage) navigate(source.dataset.noticePage, {settingsPage: section?.dataset.noticeSettings});
  }
  function openPlayerSettings() { navigate("settings", {settingsPage:"player"}); }
  async function repairPlayback() {
    if (playerPathFailure) { openPlayerSettings(); return; }
    if ((interfaceError ?? playback.error)?.code === "offline") { navigate("saved", {savedView:"downloads"}); return; }
    if (!current) { navigate("saved"); return; }
    if (playback.videoError) await command({ type: "audio-only", value: false });
    else await command({ type: "pause", value: false });
  }
  async function openSaved(mediaId: string, time?: number) {
    if (time === undefined) { const action = playbackCardAction(cardPlayback, { mediaId }, savedLibrary); if (action !== "open") { await command({ type: "pause", value: action === "pause" }); return; } }
    if (time !== undefined && mediaId === currentLibraryId && canSeek) seekTo(time, true);
    // The player opens first: it shows the chosen recording while the audio loads.
    else if (nativePlayer) { navigate("player"); await libraryCommand({ type: "play", mediaId, ...(time === undefined ? {} : { time }) }); return; }
    else {
      await command({ type: playback.items.some(item => item.id === mediaId) ? "select" : "recent", id: mediaId });
      if (playback.currentId === mediaId && time !== undefined) await sendPlayback({ type: "seek", time }, () => playback.currentId === mediaId);
    }
    navigate("player");
  }
  async function openSavedPlaylist(id: string) {
    navigate("saved", { savedView: "feeds" });
    await tick();
    await playlistsPanel?.openPlaylist(id);
  }
  async function playSavedPlaylist(playlistId: string, mediaId: string) {
    const operation = playbackCardAction(cardPlayback, { mediaId }, savedLibrary);
    const supportsPlaylist = nativePlayer && (nativeDesktop || playback.playlistQueueSupported);
    if (!supportsPlaylist || operation === "pause" || operation === "resume" && playlistQueue?.id === playlistId) return openSaved(mediaId);
    navigate("player");
    await libraryCommand({ type: "play", mediaId, playlistId, ...(operation === "resume" ? { time: playback.time } : {}) }, false);
  }
  function logicalMediaId(item: import("./playback").MediaItem) { return item.libraryMediaId ?? (android ? androidMediaLibraryId(item.id) : undefined) ?? (item.id === playback.currentId ? currentLibraryId ?? undefined : undefined); }
  function libraryItemTitle(item: import("./playback").MediaItem) { const record = savedLibrary?.records.find(record => record.kind === "media" && record.id === logicalMediaId(item)); return record?.kind === "media" ? record.value.title : item.name; }
  function itemAction(item: import("./playback").MediaItem) { return playbackCardAction(cardPlayback, { currentId: item.id, mediaId: logicalMediaId(item) }, savedLibrary); }
  async function playItem(item: import("./playback").MediaItem, type: "select" | "recent") { const action = itemAction(item); await command(action === "open" ? { type, id: item.id } : { type: "pause", value: action === "pause" }); }
  function setTrashed(mediaId: string, value: boolean) {
    const write = trashWrites.catch(() => {}).then(async () => {
      if (nativePlayer) await requestLibrary({ type: "command", command: trashRecordingCommand(mediaId, value, savedLibrary) });
      else await (await browserLibrary()).setRecordingTrashed(mediaId, value);
      await refreshLibrary();
    });
    trashWrites = write;
    return write;
  }
  /** Serialized with Trash writes, because both save the same recording state record. */
  function setListened(mediaId: string, listened: boolean | null) {
    const write = trashWrites.catch(() => {}).then(async () => {
      if (nativePlayer) await requestLibrary({ type: "command", command: recordingStateCommand(savedLibrary, mediaId, { listened }) });
      else await (await browserLibrary()).setRecordingState(mediaId, { listened });
      await refreshLibrary();
    });
    trashWrites = write;
    return write.catch(problem => { libraryError = libraryFailure(problem).split(" / ")[russian ? 1 : 0] ?? libraryFailure(problem); });
  }
  async function trashRecording(mediaId: string) {
    if (trashBusy || !mediaId) return;
    const { title, cover, video } = recordingCardData(libraryCards, savedLibrary, { mediaId });
    trashBusy = true;
    try { await setTrashed(mediaId, true); lastTrashed = { mediaId, title, cover, video }; }
    finally { trashBusy = false; }
  }
  async function trashLibraryItem(mediaId: string) {
    try { await trashRecording(mediaId); }
    catch (problem) { libraryError = libraryFailure(problem).split(" / ")[russian ? 1 : 0] ?? libraryFailure(problem); }
  }
  function closeTrashUndo(mediaId: string) { if (lastTrashed?.mediaId === mediaId) lastTrashed = null; }
  async function restoreRecording(mediaId: string) { await setTrashed(mediaId, false); closeTrashUndo(mediaId); }
  let trashCheckedAt = 0;
  /** Empties old Trash once an hour while the interface is open and playback is paused. */
  function emptyOldTrash() {
    if (!ready || !savedLibrary || !playback.trashDays || !playback.paused || document.hidden || Date.now() - trashCheckedAt < 3_600_000) return;
    trashCheckedAt = Date.now();
    const targets = expiredTrash(savedLibrary, playback.trashDays, Date.now(), currentLibraryId);
    if (targets.length) void purgeRecordings(targets).catch(error => console.error("Cannot empty old Trash", error));
  }
  function purgeRecordings(targets: TrashTarget[]) {
    const write = trashWrites.catch(() => {}).then(async () => {
      const ids = new Set(targets.map(target => target.mediaId));
      if (nativePlayer) try { await requestLibrary({ type: "command", command: { type: "purge-recordings", targets } }); }
      catch (error) { await refreshLibrary(); throw error; }
      finally { void downloadPanel?.refreshDownloads(); }
      else {
        await purgeBrowserRecordings(targets, currentLibraryId);
        browserPlayer?.forgetRecordings(ids);
      }
      if (lastTrashed && ids.has(lastTrashed.mediaId)) lastTrashed = null;
      if (readerMediaId && ids.has(readerMediaId)) readerMediaId = null;
      await refreshLibrary();
    });
    trashWrites = write;
    return write;
  }
  function editSaved(mediaId: string) { readSaved(mediaId); readerMode = "edit"; }
  function shareSaved(mediaId: string) { return savedItemsPanel?.shareRecording(mediaId); }
  function readSaved(mediaId: string, recordId?: string) { readerMediaId = mediaId; focusedRecordId = recordId ?? null; readerMode = "read"; readerRequest++; navigate("editor"); }
  async function openSourceBrowser() {
    if (bunPlayer && !desktop) { openSourceTab(); return; }
    browserOpening = true;
    androidBrowserError = "";
    try {
      if (android) await openAndroidBrowser();
      else await sourceBridge()!.command({ type: "open-browser" });
    } catch (error) { androidBrowserError = sourceErrorText(error); }
    finally { browserOpening = false; }
  }
  function materialStorage() { try { return localStorage; } catch { return null; } }
  async function loadMaterials(mediaId: string, language: string, automatic = false) {
    const request = ++materialRequest;
    materialsTarget = mediaId;
    materialsLoading = true;
    materialsError = "";
    rememberMaterialAttempt(mediaId, language, materialStorage());
    try { await requestLibrary({ type: "command", command: { type: "import-youtube", mediaId, language } }); await refreshLibrary(); }
    catch (problem) { recordLog("error", "materials.acquire", problem); if (!automatic && request === materialRequest && mediaId === currentLibraryId) materialsError = text("Cannot update materials.", "Не удалось обновить материалы."); }
    finally { if (request === materialRequest) materialsLoading = false; }
  }
  async function sleepCommand(action: SleepCommand) {
    await updatePlayback(() => android ? androidPlayer.sleepCommand({ command: action }) : desktopPlayer()!.sleepCommand(action));
  }
  async function nameMarkers(markers: SleepTimelineMarker[], label: string, mediaId: string | null | undefined, libraryMediaId: string | null) {
    if (!mediaId) return;
    const portable = (nativeLibrary?.library.records ?? []).filter(record => record.kind === "bookmark" && record.value.mediaId === libraryMediaId && markers.some(marker => marker.kind === "bookmark" && Math.abs(marker.time - record.value.time) < 0.1));
    for (const marker of markers.filter(marker => !marker.id.startsWith("library-"))) await sleepCommand({ type: "marker-name", mediaId, id: marker.id, label });
    for (const record of portable) if (record.kind === "bookmark") await libraryCommand({ type: "save", kind: "bookmark", id: record.id, value: { ...record.value, label } });
  }
  async function pasteMarkers(markers: ClipboardMarker[], mediaId: string) {
    if (!mediaId) return;
    const existing = (nativeLibrary?.library.records ?? []).filter(record => record.kind === "bookmark" && record.value.mediaId === mediaId);
    for (const marker of markers) {
      if (existing.some(record => record.kind === "bookmark" && Math.abs(record.value.time - marker.time) < 0.1 && record.value.label === marker.label)) continue;
      await libraryCommand({ type: "save", kind: "bookmark", value: { mediaId, time: marker.time, label: marker.label } });
    }
  }
  async function deleteMarkers(markers: SleepTimelineMarker[], mediaId: string, libraryMediaId: string | null) {
    if (!mediaId) return;
    const bookmarks = markers.filter(marker => marker.kind === "bookmark");
    const portable = (nativeLibrary?.library.records ?? []).filter(record => record.kind === "bookmark" && record.value.mediaId === libraryMediaId && bookmarks.some(marker => marker.id === `library-${record.id}` || !marker.id.startsWith("library-") && Math.abs(marker.time - record.value.time) < 0.1 && (!record.value.label.trim() || record.value.label.trim() === marker.label?.trim())));
    const ids = markers.filter(marker => !marker.id.startsWith("library-")).map(marker => marker.id);
    for (let offset = 0; offset < ids.length; offset += 500) await sleepCommand({ type: "markers-delete", mediaId, ids: ids.slice(offset, offset + 500) });
    for (let offset = 0; offset < portable.length; offset += 500) await libraryCommand({ type: "remove-bookmarks", ids: portable.slice(offset, offset + 500).map(record => record.id) });
  }
  async function browseMpv() {
    savingMpvPath = true;
    try {
      const { path } = await desktopPlayer()!.chooseMpv();
      if (path) { mpvPath = path; interfaceError = null; }
    } catch (error) { console.error(error); interfaceError = { code: error instanceof BunPlayerError ? error.code : "picker" }; }
    finally { savingMpvPath = false; }
  }
  async function backgroundWindow() {
    backgroundError = "";
    try { await window.shravanamDesktop!.backgroundWindow(russian ? "ru" : "en"); }
    catch (error) { const message = error instanceof Error ? error.message : "Cannot enter background mode. Keep the window open and try again. / Не удалось перейти в фон. Оставьте окно открытым и повторите попытку."; backgroundError = message.split(" / ")[russian ? 1 : 0] ?? message; }
  }
  async function openAndroidBrowser() {
    androidBrowserError = "";
    try { await androidPlayer.openBrowser({ url: link.trim() }); }
    catch (error) { console.error(error); androidBrowserError = text("Cannot open the browser. Enter an HTTPS address, for example https://m.youtube.com, or clear the field and try again.", "Не удалось открыть браузер. Введите HTTPS-адрес, например https://m.youtube.com, или очистите поле и повторите попытку."); }
  }
  async function openDiagnostics() {
    diagnosticsError = "";
    try { await androidPlayer.showDiagnostics(); }
    catch (error) { console.error(error); diagnosticsError = text("Cannot open diagnostics. Install a current debug APK and try again.", "Не удалось открыть диагностику. Установите свежий debug APK и повторите попытку."); }
  }
  async function addBookmark() {
    const mediaId = currentLibraryId, time = playback.time;
    if (!mediaId || addingBookmark) return;
    addingBookmark = true; bookmarkError = "";
    try { await libraryCommand({ type: "save", kind: "bookmark", value: { mediaId, time, label: "" } }); }
    catch { bookmarkError = text("Cannot save the bookmark. Try again.", "Не удалось сохранить закладку. Повторите попытку."); }
    finally { addingBookmark = false; }
  }
  async function libraryCommand(action: LibraryCommand, reportError = true) {
    const replacesMedia = action.type === "play" || action.type === "queue-play";
    const finish = replacesMedia ? beginMediaChange() : undefined;
    const request = replacesMedia ? { mediaId: action.mediaId } : null;
    if (request) requestedOpening = request;
    libraryLoading = true;
    try {
      if (replacesMedia) await markerEditor?.flushNames();
      nativeLibrary = await requestLibrary({ type: "command", command: action });
      playback = await (android ? androidPlayer.getPlaybackState() : desktopPlayer()!.getPlaybackState());
      libraryError = "";
    } catch (error) { if (reportError) libraryError = libraryFailure(error).split(" / ")[russian ? 1 : 0] ?? libraryFailure(error); throw error; }
    finally { if (request && requestedOpening === request) requestedOpening = null; libraryLoading = false; finish?.(); }
  }
  async function openFiles() {
    androidBrowserError = "";
    interfaceError = null;
    if (!nativePlayer) {
      try {
        const files = await pickBrowserFiles();
        if (files === null) fileInput.click(); else addFiles(files);
      } catch (error) {
        if (!(error instanceof DOMException && error.name === "AbortError")) { console.error(error); playback = { ...playback, error: { code: "open" } }; }
      }
      return;
    }
    const finish = beginMediaChange();
    try { await markerEditor?.flushNames(); playback = await (android ? androidPlayer.chooseMedia() : desktopPlayer()!.chooseMedia()); }
    catch (error) { console.error(error); interfaceError = { code: error instanceof BunPlayerError ? error.code : "open" }; }
    finally { finish(); }
  }
  async function openLink() {
    if (openingLink || !link.trim()) return;
    openingLink = true;
    libraryAdding = false;
    try {
      if (feedsSupported && isCollectionLink(link)) {
        navigate("saved", {savedView:"feeds"});
        await playlistsPanel?.importLink(link.trim());
      } else {
        navigate("player");
        await command({ type: "open-youtube", url: link.trim() });
      }
    }
    finally { openingLink = false; }
  }
  async function clipboardLink() {
    clipboardFailure = "";
    try { link = await readClipboardLink(); }
    catch (problem) { clipboardFailure = sourceErrorText(problem); return; }
    await openLink();
  }
  async function importPlaylistLink() {
    if (!feedsSupported || openingLink || !playlistLink.trim()) return;
    openingLink = true;
    libraryAdding = false;
    try { await playlistsPanel?.importLink(playlistLink); }
    finally { openingLink = false; }
  }
  function intakeActions() {
    return [{ label: text("Open files", "Открыть файлы"), path: iconPaths.folderOpen, run: () => { void openFiles(); } }, ...(youtubeAvailable ? [{ label: text("Link from clipboard", "Ссылка из буфера"), path: iconPaths.link, run: () => { void clipboardLink(); } }] : []), { label: text("Library", "Библиотека"), path: iconPaths.library, run: () => navigate("saved") }, ...(desktop ? [{ label: text("Continue in tray", "Продолжить в трее"), path: iconPaths.minimize, run: backgroundWindow }] : [])];
  }
  onMount(() => {
    mounted = true;
    let active = true;
    let polling = false;
    let dragDepth = 0;
    let lastActivity = -1000;
    const userActivity = (event: Event) => {
      if (!nativeDesktop || !event.isTrusted || !playback.sleep || performance.now() - lastActivity < 500) return;
      lastActivity = performance.now();
      void sleepCommand({ type: "activity", kind: "button" }).catch(error => console.error("Cannot report timer activity", error));
    };
    if (!nativePlayer) void startBrowser(true).catch(browserFailure);
    const poll = async () => {
      if (!nativePlayer || polling || playbackPending || document.hidden || (nativeDesktop && !desktopPlayer())) return;
      polling = true;
      const revision = playbackRevision;
      try {
        const next = await (android ? androidPlayer.getPlaybackState() : desktopPlayer()!.getPlaybackState());
        if (active && revision === playbackRevision && !playbackPending) {
          playback = next; ready = true;
          if (interfaceError?.code === "host") interfaceError = null;
          const target = android ? next.currentId : next.libraryMediaId;
          const bookmark = android ? next.sleep?.timeline?.filter(mark => mark.kind === "bookmark").at(-1)?.id ?? "" : "";
          if ((nativeDesktop || (android && next.librarySupported)) && (libraryTarget !== target || libraryBookmark !== bookmark)) { libraryTarget = target; libraryBookmark = bookmark; void refreshLibrary(); }
        }
      }
      catch (error) { if (active) { console.error(error); playback = { ...playback, error: { code: android ? "android-player" : bunPlayer ? "host" : "player" } }; } }
      finally { polling = false; }
    };
    void poll();
    const interval = nativePlayer ? setInterval(() => void poll(), 500) : undefined;
    const trashClock = setInterval(emptyOldTrash, 60_000);
    const visibilityChanged = () => { if (!document.hidden) void poll(); };
    document.addEventListener("visibilitychange", visibilityChanged);
    const acceptsFiles = (event: DragEvent) => event.dataTransfer?.types.includes("Files");
    const enter = (event: DragEvent) => { if (acceptsFiles(event)) { event.preventDefault(); dragDepth++; dragging = !bunPlayer; } };
    const over = (event: DragEvent) => { if (acceptsFiles(event)) { event.preventDefault(); if (event.dataTransfer) event.dataTransfer.dropEffect = bunPlayer ? "none" : "copy"; } };
    const leave = () => { dragDepth = Math.max(0, dragDepth - 1); if (!dragDepth) dragging = false; };
    const drop = (event: DragEvent) => {
      if (!acceptsFiles(event)) return;
      event.preventDefault();
      dragging = false;
      dragDepth = 0;
      if (bunPlayer) { interfaceError = { code: "native-drop" }; return; }
      if (!nativePlayer && ready && event.dataTransfer) void droppedBrowserFiles(event.dataTransfer).then(addFiles).catch(browserFailure);
    };
    const nativeDrag = (event: Event) => { dragging = Boolean((event as CustomEvent<boolean>).detail); };
    const keydown = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey || !playback.currentId) return;
      if (document.querySelector('dialog[open], [role="dialog"][aria-modal="true"], [role="menu"], [data-shortcut-recording], .ui-shortcut-editor .shortcut-recording')) return;
      const target = event.target;
      if (target instanceof HTMLElement && (target.isContentEditable || target.closest('input, textarea, select, button, [role="slider"], [role="textbox"], [data-application-menu]'))) return;
      if (!["Space", "ArrowLeft", "ArrowRight"].includes(event.code)) return;
      event.preventDefault();
      event.stopPropagation();
      if (event.code === "Space") { if (!event.repeat) void command({ type: "toggle" }); }
      else seekBy(event.code === "ArrowLeft" ? -playback.backward : playback.forward);
    };
    window.addEventListener("dragenter", enter);
    window.addEventListener("notice-source", openNoticeSource);
    window.addEventListener("dragover", over);
    window.addEventListener("dragleave", leave);
    window.addEventListener("drop", drop);
    window.addEventListener("shravanam-file-drag", nativeDrag);
    window.addEventListener("keydown", keydown, true);
    window.addEventListener("pointerdown", userActivity, true);
    window.addEventListener("keydown", userActivity, true);
    window.addEventListener("wheel", userActivity, { capture: true, passive: true });
    return () => {
      active = false;
      mounted = false;
      seeks.cancel();
      browserVersion++;
      clearInterval(interval);
      clearInterval(trashClock);
      document.removeEventListener("visibilitychange", visibilityChanged);
      void browserPlayer?.dispose().catch(error => console.error(error));
      window.removeEventListener("dragenter", enter);
      window.removeEventListener("notice-source", openNoticeSource);
      window.removeEventListener("dragover", over);
      window.removeEventListener("dragleave", leave);
      window.removeEventListener("drop", drop);
      window.removeEventListener("shravanam-file-drag", nativeDrag);
      window.removeEventListener("keydown", keydown, true);
      window.removeEventListener("pointerdown", userActivity, true);
      window.removeEventListener("keydown", userActivity, true);
      window.removeEventListener("wheel", userActivity, true);
    };
  });
</script>

{#snippet recordingRow(file: RecentFile)}
  {@const item = file.item}
  {@const type = file.target}
  {@const title = libraryItemTitle(item)}{@const mediaId = logicalMediaId(item)}{@const action = itemAction(item)}
  {#snippet accessHint()}<small>{text("Select file to restore access", "Выберите файл для доступа")}</small>{/snippet}
  <RecordingCard data={recordingCardData(libraryCards, savedLibrary, {mediaId, title})} view={libraryView} {russian} query={libraryQuery}
    primary={{label:text(action === "pause" ? "Pause" : "Play", action === "pause" ? "Пауза" : "Воспроизвести") + ": " + title, path:iconPaths[action === "pause" ? "pause" : "play"], disabled:!ready || playback.loading, run:() => playItem(item, type)}}
    edit={mediaId ? {label:text("Edit recording", "Редактировать запись"), path:iconPaths.edit, run:() => editSaved(mediaId)} : undefined}
    share={mediaId ? {label:text("Share texts and links", "Поделиться текстами и ссылками"), path:iconPaths.share, run:() => shareSaved(mediaId)} : undefined}
    ontrash={mediaId ? () => trashLibraryItem(mediaId) : undefined} trashDisabled={trashBusy}
    onqueue={mediaId && queueSupported ? afterCurrent => enqueue([mediaId], afterCurrent) : undefined} queueDisabled={queueBusy} onread={readSaved} details={item.temporary ? accessHint : undefined} />
{/snippet}

{#snippet modeSwitch()}
  <UiSegmentedGroup label={text("Recording mode", "Режим записи")} class="is-compact" hover="color">
    <UiSegmentedButton size={navigationSize} label={text("Read", "Читать")} path={iconPaths.eye} labelMode="icons" active={readerMode === "read"} onclick={() => libraryPanel?.setEditing(false)} />
    <UiSegmentedButton size={navigationSize} label={text("Edit", "Править")} path={iconPaths.edit} labelMode="icons" active={readerMode === "edit"} onclick={() => libraryPanel?.setEditing(true)} />
  </UiSegmentedGroup>
{/snippet}
<nav data-ui-owner="Player" class="page-nav" bind:clientWidth={navigationWidth} bind:clientHeight={navigationHeight} aria-label={text("Pages", "Страницы")}><div class="nav-back"><UiButton label={text("Back in app", "Назад по приложению")} path={iconPaths.back} variant="icon" disabled={!navigationHistory.length} onclick={goBack} /></div>
  <div class="nav-strip"><div class="nav-tabs">
  <UiSegmentedGroup label={text("Pages", "Страницы")} class="is-compact" hover="color">
    {#each pageSplit.tabs as page (page)}
      <UiSegmentedButton label={appPageLabel(page, russian)} text={appPageLabel(page, russian)} path={iconPaths[appPageIcons[page]]} active={currentPage === page} current="page" labelMode="icons" size={navigationSize} onclick={() => openPage(page)} />
    {/each}
  </UiSegmentedGroup>
  </div></div>
  <div class="nav-menu"><UiContextMenu bind:this={pageMenu} label={text("Menu", "Меню")} holdOnControls={false} actionsFor={pageMenuActions}><UiButton label={text("Menu", "Меню")} path={iconPaths.menu} variant="icon" active={!!currentPage && pageSplit.menu.includes(currentPage)} aria-haspopup="menu" onclick={event => pageMenu?.openFromTrigger(event.currentTarget as HTMLElement, event.detail === 0)} /></UiContextMenu></div>
  {#if showsMode && !modeInHeading}<div class="nav-mode">{@render modeSwitch()}</div>{/if}
</nav>

<section data-ui-owner="Player" data-notice-page="player" class="player" class:dragging hidden={panel !== "player"} aria-label={text("Player", "Плеер")}>
  <input bind:this={fileInput} type="file" accept={mediaAccept} multiple hidden onchange={() => { addFiles(Array.from(fileInput.files ?? [], file => ({ file }))); fileInput.value = ""; }} />

  <div class="player-layout" class:with-cover={((!!playerCover && playerCover !== failedCover) || coverPending) && !inlineVideo}>
    {#if coverPending && !inlineVideo}
      <div class="recording-art is-pending"><UiLoading label={text("Loading cover", "Загрузка обложки")} /></div>
    {:else if playerCover && playerCover !== failedCover && !inlineVideo}
      <div class="recording-art"><img src={playerCover} alt="" onerror={event => failedCover = event.currentTarget.getAttribute("src") ?? undefined} />
        {#if current}<span class="cover-editor"><UiButton class="cover-editor-button" label={text("Editor: texts, markers and effects", "Редактор: тексты, маркеры и эффекты")} variant="icon" size={32} iconSize={20} path={iconPaths.edit} disabled={!currentLibraryId} onclick={() => openEditor()} /></span>{/if}</div>
    {/if}
    {#if !nativePlayer}<video bind:this={mediaElement} class:audio-only={!inlineVideo} playsinline preload="metadata"><track kind="captions" /></video>{/if}
    <div class="listening">
  {#if nativePlayer && !ready && !playback.error && !interfaceError}
    <div class="player-loading"><UiLoading label={text("Loading player…", "Загрузка плеера…")} /><span aria-hidden="true">{text("Loading player…", "Загрузка плеера…")}</span></div>
  {:else if ready && !playerShown}
    <div class="player-intake">
      <UiButton label={text("Open files", "Открыть файлы")} text={text("Open files", "Открыть файлы")} path={iconPaths.folderOpen} tone="primary" onclick={openFiles} />
      <UiButton label={text("Choose from library", "Выбрать из библиотеки")} text={text("From library", "Из библиотеки")} path={iconPaths.library} onclick={() => navigate("saved")} />
      {#if queuedCount > 0}<UiButton label={text("Playback queue", "Очередь воспроизведения")} path={iconPaths.playlist} variant="icon" iconSize={22} aria-expanded={queueOpen} onclick={openQueue} />{/if}
    </div>
  {:else}
  {#key current?.id}<PlaybackTimeline bind:this={markerEditor} time={shownTime} previewing={seekPending} duration={shownDuration} navigationDisabled={!canSeek || !!openingCard} paused={playback.paused} timeline={openingCard ? [] : currentSleep?.timeline ?? []} bookmarks={openingCard ? [] : bookmarkMarkers} sleepMarker={openingCard ? undefined : currentSleep?.marker} chapters={openingCard ? [] : currentChapters} returnPoints={openingCard ? [] : returnPoints} abLoop={openingCard ? null : playback.abLoop} stickyTop={navigationHeight || 40} compact={controlsWidth > 0 && controlsWidth < 260} onseek={seekTo} onresume={time => seekTo(time, true)} onname={nameCurrentMarkers} onpaste={nativePlayer ? pasteCurrentMarkers : undefined} ondelete={deleteCurrentMarkers}>
    {#snippet header()}
      <div class="player-header" class:is-tight={controlsWidth > 0 && controlsWidth < 320} bind:clientWidth={controlsWidth}>
        <h2 class:empty={!playerShown} title={currentTitle}>
          {currentTrackTitle ?? (nativeDesktop || android ? text("Open a file or a YouTube link", "Откройте файл или ссылку YouTube") : text("Open a file to start listening", "Откройте файл для воспроизведения"))}
          {#if playerShown && playerPlaylist && playerPlaylistTitle !== currentTrackTitle}<small class="player-album"><UiButton variant="row" class="player-album-link" title={text("Open playlist", "Открыть плейлист")} onclick={() => openSavedPlaylist(playerPlaylist.id)}>{playerPlaylistTitle}</UiButton></small>
          {:else if playerShown && playerAlbum && playerAlbum !== currentTrackTitle}<small class="player-album">{playerAlbum}</small>{/if}
        </h2>
        <div class="source-actions">
          <UiContextMenu bind:this={intakeMenu} label={text("Open recording", "Открыть запись")} holdOnControls={false} actionsFor={intakeActions}><UiButton label={text("Open recording", "Открыть запись")} variant="icon" filled path={iconPaths.folderOpen} onclick={event => intakeMenu?.openFromTrigger(event.currentTarget as HTMLElement, event.detail === 0)} /></UiContextMenu>
          {#if current && !coverShown}<UiButton label={text("Editor: texts, markers and effects", "Редактор: тексты, маркеры и эффекты")} variant="icon" filled path={iconPaths.edit} disabled={!currentLibraryId} onclick={() => openEditor()} />{/if}
          {#if current && browserAvailable && currentSourceUrl}<UiButton label={text("Open in Browser", "Открыть в браузере")} variant="icon" filled path={iconPaths.globe} disabled={!ready || browserOpening} onclick={() => browseAddress(currentSourceUrl)} />{/if}
        </div>
        <div class="resources">
          {#if current && !openingCard}<RecordingStatus bind:this={recordingStatus} library={savedLibrary} mediaId={currentLibraryId} resources={playerCard?.resources ?? []} size={playerCard?.size ?? (currentSourceUrl ? downloadPanel?.readyFacts(currentSourceUrl)?.bytes : undefined)} {playback} active={panel === "player"} platform={android ? "android" : nativeDesktop ? "desktop" : "browser"} {russian} onread={readSaved} onavailability={(state, url, items) => { downloadAvailability = state; currentDownloadUrl = url; currentDownloads = items; }} />{/if}
        </div>
        <div class="mode">
          {#if current && nativePlayer && !openingCard}<PlayerDownload url={currentDownloadUrl} availability={downloadAvailability} downloads={currentDownloads} {russian} onqueued={() => { downloadAvailability = "pending"; recordingStatus?.refreshDownload(); void downloadPanel?.refreshDownloads(); }} />{/if}
          {#if (nativeDesktop || (android && playback.videoSupported)) && typeof playback.audioOnly === "boolean"}<UiSegmentedGroup label={text("Playback mode", "Режим воспроизведения")} class="is-compact" hover="color"><UiSegmentedButton label={text("Listen", "Слушать")} path={iconPaths.volume} labelMode="icons" active={playback.audioOnly} disabled={!ready || playback.loading} onclick={() => command({ type: "audio-only", value: true })} /><UiSegmentedButton label={text("Watch", "Смотреть")} title={nativeDesktop && current?.kind === "video" && playback.videoWindowOpen === false ? text("Open video window", "Открыть окно видео") : undefined} path={iconPaths.watch} labelMode="icons" active={!playback.audioOnly} disabled={!ready || playback.loading || (android && current?.kind !== "video")} onclick={() => command({ type: "audio-only", value: false })} /></UiSegmentedGroup>{/if}
        </div>
        <div class="playback-group">
          <div class="transport-side start"><UiButton label={text("Add bookmark", "Добавить закладку")} variant="icon" filled size={32} iconSize={20} path={iconPaths.bookmarkAdd} disabled={!currentLibraryId || !ready || !!openingCard || playback.loading || libraryLoading || addingBookmark || !(nativeDesktop || (android && playback.librarySupported))} onclick={addBookmark} />
          </div><div class="transport">
            <UiButton class="seek-button back" label={text(`Back ${playback.backward} seconds`, `Назад ${playback.backward} секунд`)} variant="icon" filled size={narrowTransport ? 34 : 38} width={narrowTransport ? 40 : 44} iconSize={28} disabled={!canSeek || !!openingCard} onclick={() => seekBy(-playback.backward)}><SeekIcon seconds={playback.backward} size={28} /></UiButton>
            <UiButton tone="primary" shape="circle" size={narrowTransport ? 48 : 56} iconSize={32} label={playback.paused ? text("Play", "Воспроизвести") : text("Pause", "Пауза")} disabled={!current || playback.loading && !playback.opening && !openingCard} onclick={() => command({ type: "toggle" })} variant="icon" path={iconPaths[playback.paused ? "play" : "pause"]} />
            <UiButton class="seek-button forward" label={text(`Forward ${playback.forward} seconds`, `Вперёд ${playback.forward} секунд`)} variant="icon" filled size={narrowTransport ? 34 : 38} width={narrowTransport ? 40 : 44} iconSize={28} disabled={!canSeek || !!openingCard} onclick={() => seekBy(playback.forward)}><SeekIcon seconds={playback.forward} forward size={28} /></UiButton>
          </div>
          <div class="transport-side end"><span class="speed-control" bind:this={customSpeedAnchor}><UiWheelButton class="is-inline" wheel label={text("Speed", "Скорость")} value={String(playback.speed)} options={speedOptions} disabled={!current || coupledTape} onchange={value => { if (value === "custom") customSpeedOpen = true; else command({ type: "speed", value: Number(value) }); }} /></span>
            <UiMiniPopup bind:open={customSpeedOpen} anchorElement={customSpeedAnchor} label={text("Custom speed", "Своя скорость")} width={200} align="end" initialFocus="input">
              <UiNumberStepper label={text("Speed", "Скорость")} value={playback.speed} min={0.25} max={3} step={0.05} largeStep={0.25} decimalPlaces={2} allowFractionalInput suffix="×" field={{ onchange: event => { if (event.currentTarget.reportValidity()) command({ type: "speed", value: Number(event.currentTarget.value) }); } }} />
            </UiMiniPopup> {#if queueSupported || playlistQueue}<UiButton label={text("Playback queue", "Очередь воспроизведения")} path={iconPaths.playlist} variant="icon" filled size={32} iconSize={20} aria-expanded={queueOpen} onclick={openQueue} />{/if}</div>
        </div>
        <div class="modes-row"><PlaybackModes {playback} {russian} disabled={!ready || !current} oncommand={command} /></div>
      </div>
    {/snippet}
  </PlaybackTimeline>{/key}
  {/if}
  <div class="player-status" role="status" title={playbackStatus}>{#if playbackBusy}<InlineSpinner label={playbackStatus} />{/if}<span>{playbackStatus}</span></div>
    </div>
  </div>
  {#if errorText}<ErrorNotice message={errorText} action={{label: playerPathFailure ? text("Settings", "Настройки") : text("Retry", "Повторить"), run: repairPlayback}} />{/if}
  {#if bookmarkError}<ErrorNotice message={bookmarkError} action={{label: text("Retry", "Повторить"), run: addBookmark}} />{/if}
  {#if playback.insecureSource}<ErrorNotice message={text("This recording plays without encryption (HTTP) because its site has no HTTPS.", "Запись идёт без шифрования (HTTP), потому что у сайта нет HTTPS.")} />{/if}
  {#if diagnosticsError}<ErrorNotice message={diagnosticsError} action={{label: text("Retry", "Повторить"), run: openDiagnostics}} />{/if}
  {#if backgroundError}<ErrorNotice message={backgroundError} action={{label: text("Retry", "Повторить"), run: backgroundWindow}} />{/if}
  {#if androidBrowserError}<ErrorNotice message={androidBrowserError} action={{label: text("Retry", "Повторить"), run: openSourceBrowser}} />{/if}
  {#if materialsTarget === currentLibraryId && materialsError}<ErrorNotice message={materialsError} action={{label: text("Retry", "Повторить"), run: () => currentLibraryId && loadMaterials(currentLibraryId, primarySubtitleLanguage($subtitlePreferences))}} />{/if}
</section>

<section data-ui-owner="Player" class="workspace" class:editor-page={panel === "editor"} hidden={panel === "player"} aria-label={text("Library and tools", "Библиотека и инструменты")}>
  {#if panel === "editor"}<header class="page-heading" class:with-mode={showsMode && modeInHeading} bind:clientHeight={readerHeadingHeight}>
    {#if panel === "editor"}<span class="record-title">{readerTitle?.kind === "media" ? readerTitle.value.title : ""}</span>{#if readerMediaId}<UiButton label={text("Current recording", "Текущая запись")} path={iconPaths.refresh} variant="icon" onclick={() => { readerMediaId = null; focusedRecordId = null; }} />{/if}{#if showsMode && modeInHeading}{@render modeSwitch()}{/if}{/if}
  </header>{/if}
  <div class="workspace-panel reader-content" data-notice-page="editor" hidden={panel !== "editor"}>
    {#if (nativeDesktop || (android && playback.librarySupported)) && nativeLibrary}<div hidden={!readerTargetId}>
      <LibraryPanel bind:this={libraryPanel} playbackState={{...playback, libraryMediaId: currentLibraryId ?? undefined, sleep: currentSleep}} onplaybackcommand={command} headingHeight={readerHeadingHeight} bottomOffset={(playerShown ? miniHeight : 0) + bannerSpace} active={panel === "editor"} bind:mode={readerMode} library={nativeLibrary.library} currentMediaId={readerTargetId} {focusedRecordId} focusRequest={readerRequest} onrefresh={refreshLibrary} time={readerTargetId === currentLibraryId ? playback.time : 0} seekTime={readerTargetId === currentLibraryId ? displayedTime : 0} seekPending={readerTargetId === currentLibraryId && seekPending} seekDisabled={readerTargetId === currentLibraryId ? !canSeek : libraryLoading || mediaChanges > 0} duration={readerTargetId === currentLibraryId ? playback.duration : 0} loading={libraryLoading || playback.loading} oncommand={libraryCommand} onseek={time => readerTargetId === currentLibraryId ? seekTo(time) : openSaved(readerTargetId!, time)} onplay={(mediaId, playlistId, time) => libraryCommand({ type: "play", mediaId, ...(playlistId ? { playlistId } : {}), ...(time === undefined ? {} : { time }) })} />
    </div>
    {:else if !nativePlayer && savedLibrary && readerTargetId}<SavedReader library={savedLibrary} currentMediaId={readerTargetId} {focusedRecordId} {russian} onrefresh={refreshLibrary} onseek={time => openSaved(readerTargetId!, time)} />
    {/if}
    {#if !readerTargetId}<p class="empty-editor">{text("Open a recording or select a saved item.", "Откройте запись или выберите материал в сохранённом.")}</p>{/if}
  </div>
  <div class="workspace-panel" data-notice-page="saved" hidden={panel !== "saved"}
    style:--library-sticky-top={`calc(var(--app-safe-top) + ${navigationHeight}px)`} style:--library-controls-height={`${libraryControlsHeight}px`}>
    <div class="library-controls" bind:clientHeight={libraryControlsHeight}>
    <LibraryHeader {russian} {savedView} bind:query={libraryQuery} bind:searching={librarySearching} view={libraryView} onview={chooseLibraryView} sort={librarySort} onsort={chooseLibrarySort}
      middleAction={savedView === "trash" ? trashPanel?.emptyAction() : undefined} />
    </div>

    <div hidden={savedView !== "materials"}>{#if savedLibrary}<SavedItems sort={librarySort} bind:this={savedItemsPanel} library={savedLibrary} currentMediaId={currentLibraryId} {russian} query={libraryQuery} searching={librarySearching} view={libraryView}
      playback={cardPlayback} ontrash={trashRecording} onqueue={queueSupported ? enqueue : undefined} onopen={openSaved} onread={readSaved} onedit={editSaved} onopenplaylist={openSavedPlaylist} onplayplaylist={playSavedPlaylist} />{/if}</div>
    <div hidden={savedView !== "recent"}>
      <ResumePositions library={savedLibrary ?? emptyHistoryLibrary} files={recentFiles} fileCard={recordingRow} searching={librarySearching}
        visits={browserHistory} onvisit={historySupported ? revisitBrowserMedia : undefined} onvisitplay={youtubeAvailable ? playAddress : undefined} onvisitedit={youtubeAvailable ? address => playAddress(address, true) : undefined} {historyLoading} sort={librarySort}
        onqueue={queueSupported ? enqueue : undefined} cardView={libraryView} playback={cardPlayback} onplay={mediaId => openSaved(mediaId)} onopenplaylist={openSavedPlaylist} onplayplaylist={playSavedPlaylist}
        onread={readSaved} onedit={editSaved} onshare={shareSaved} query={libraryQuery} ontrash={trashRecording} currentMediaId={currentLibraryId}
        currentSeekEnabled={canSeek} loading={!ready || playback.loading} {russian} onopen={(mediaId, time) => openSaved(mediaId, time)} />
    </div>
  </div>
    {#if androidDownloadsPreview}
    <div class="workspace-panel" hidden={panel !== "saved" || savedView !== "downloads"}>
      <AndroidDownloads preview library={previewLibrary} onopenplaylist={() => {}} bind:this={androidDownloadsPanel} sort={librarySort} cardView={libraryView} query={libraryQuery} sourceUrl={previewDownloadUrl} active={panel === "saved" && savedView === "downloads"} onplay={() => {}} />
    </div>
  {:else if android && playback.downloadsSupported}<div class="workspace-panel" hidden={panel !== "saved" || savedView !== "downloads"}><AndroidDownloads bind:this={androidDownloadsPanel} onplayplaylist={playSavedPlaylist} onopenplaylist={openSavedPlaylist} sort={librarySort} onqueue={queueSupported ? enqueue : undefined} onlibraryrefresh={playback.librarySupported ? refreshLibrary : undefined} cardView={libraryView} onread={readSaved} onedit={editSaved} onshare={shareSaved} library={savedLibrary} query={libraryQuery} playback={cardPlayback} onplaybackcommand={command} sourceUrl={playback.sourceUrl ?? ""} active={panel === "saved" && savedView === "downloads"} onplay={state => { playback = state; interfaceError = null; navigate("player"); }} /></div>{/if}
  {#if feedsSupported || savedLibrary?.records.some(record => record.kind === "playlist")}<div class="workspace-panel" hidden={panel !== "saved" || savedView !== "feeds"}><SourceFeedsPanel sort={librarySort} ontrash={trashRecording} cardView={libraryView} onread={readSaved} onedit={editSaved} onshare={shareSaved} query={libraryQuery} playback={cardPlayback} onplaybackcommand={command} bind:this={playlistsPanel} library={savedLibrary} active={panel === "saved" && savedView === "feeds"} {russian} supported={feedsSupported} playlistPlayback={nativeDesktop || playback.playlistQueueSupported} ondownloadplaylist={android && playback.backgroundWorkSupported ? queueAndroidPlaylist : undefined} ondownloadsqueued={() => downloadPanel?.refreshDownloads()} currentMediaId={currentLibraryId} oncommand={nativePlayer ? action => libraryCommand(action, false) : undefined} onrefresh={refreshLibrary} onqueue={queueSupported ? enqueue : undefined} onplay={(mediaId, playlistId, time) => nativePlayer ? libraryCommand({ type: "play", mediaId, ...(playlistId ? { playlistId } : {}), ...(time === undefined ? {} : { time }) }) : openSaved(mediaId, time)} /></div>{/if}
  <div class="workspace-panel" hidden={panel !== "saved" || savedView !== "authors"}><AuthorsPanel library={savedLibrary} {russian} query={libraryQuery} sort={librarySort} cardView={libraryView} playback={cardPlayback} onopen={mediaId => openSaved(mediaId)} onqueue={queueSupported ? enqueue : undefined} onread={readSaved} onedit={editSaved} onshare={shareSaved} /></div>
  <div class="workspace-panel" hidden={panel !== "saved" || savedView !== "trash"}>{#if savedLibrary}<TrashPanel bind:this={trashPanel} sort={librarySort} cardView={libraryView} onread={readSaved} onedit={editSaved} onshare={shareSaved} library={savedLibrary} query={libraryQuery} {russian} currentMediaId={currentLibraryId} files={desktopDownloadsPanel?.trashedFiles()} onfiles={(action, ids) => desktopDownloadsPanel!.changeFiles(action, ids)} onrestore={restoreRecording} onpurge={purgeRecordings} />{/if}</div>
  {#if panel === "saved" && savedView !== "trash"}
    <LibraryAddPopup label={savedView === "downloads" ? text("Download by link", "Скачать по ссылке") : savedView === "feeds" ? text("Add playlist", "Добавить плейлист") : text("Add to library", "Добавить в библиотеку")} bottomOffset={(playerShown ? miniHeight : 0) + bannerSpace} bind:open={libraryAdding}>
      {#if savedView === "downloads"}
        <DownloadIntake bind:url={() => downloadLink ?? (android ? link.trim() || playback.sourceUrl || "" : ""), value => downloadLink = value} {russian} disabled={!downloadPanel?.canDownload()} ondownload={(url, choice) => downloadPanel?.download(url, choice) ?? Promise.resolve(false)} onqueued={() => libraryAdding = false} />
      {:else if savedView === "feeds"}
        {#if feedsSupported}
          <LinkIntake bind:url={playlistLink} {russian} busy={openingLink} placeholder={text("Channel or playlist link", "Ссылка на канал или плейлист")} pasteText={text("Paste and add", "Вставить и добавить")}
            submitLabel={text("Import playlist", "Импортировать плейлист")} submitPath={mdiPlaylistPlus} busyLabel={text("Importing playlist…", "Импорт плейлиста…")} onsubmit={importPlaylistLink} />
        {/if}
        <UiButton label={text("New playlist", "Новый плейлист")} text={text("New playlist", "Новый плейлист")} path={iconPaths.plus} disabled={!nativePlayer} onclick={() => { libraryAdding = false; void playlistsPanel?.openCreate(); }} />
      {:else}
        {#if youtubeAvailable}
          <LinkIntake bind:url={link} {russian} busy={openingLink} disabled={!ready || playback.loading} placeholder={text("Recording or playlist link", "Ссылка на запись или плейлист")} pasteText={text("Paste and open", "Вставить и открыть")}
            submitLabel={text("Open link", "Открыть ссылку")} busyLabel={text("Opening link…", "Открытие ссылки…")} onsubmit={openLink} />
        {/if}
        <UiButton label={text("Open files", "Открыть файлы")} text={text("Open files", "Открыть файлы")} disabled={!ready} path={iconPaths.folderOpen} onclick={() => { libraryAdding = false; void openFiles(); }} />
      {/if}
    </LibraryAddPopup>
  {/if}
  <div class="workspace-panel settings" data-notice-page="settings" hidden={panel !== "settings"} style:--settings-sticky-top={`calc(var(--app-safe-top) + ${navigationHeight}px)`}>
    <div class="settings-nav" class:compact={settingsWidth > 0 && settingsWidth < 300} bind:clientWidth={settingsWidth}><span class="settings-caption" title={settingsSections.find(section => section.value === settingsPage)?.label}>{settingsSections.find(section => section.value === settingsPage)?.label}</span><div class="settings-options"><UiSegmentedGroup label={text("Settings section", "Раздел настроек")} class="is-compact" hover="color">{#each settingsSections as section}<UiSegmentedButton label={section.label} text={section.label} path={iconPaths[section.icon]} active={settingsPage === section.value} labelMode="icons" onclick={() => navigate("settings", {settingsPage:section.value})} />{/each}</UiSegmentedGroup></div></div>

    <div hidden={settingsPage !== "notifications"}>{#if playback.sleep}<NotificationSettings sleepState={playback.sleep} oncommand={sleepCommand} {russian} onvoiceSettings={() => navigate("settings", {settingsPage:"speech"})} />{:else}<p class="hint">{text("Sound alerts are available in the Android and desktop player.", "Звуковые оповещения доступны в Android-приложении и плеере компьютера.")}</p>{/if}</div>
    <div hidden={!["sleep", "speech"].includes(settingsPage)}>{#if playback.sleep}<SleepPanel view={settingsPage === "speech" ? "speech" : "timer"} state={playback.sleep} oncommand={sleepCommand} onseek={canSeek && playback.sleep.marker?.mediaId === (android ? current?.id : playback.libraryMediaId) ? seekTo : undefined} />{:else}<p class="hint">{text("The background sleep timer is available in the Android and desktop player.", "Фоновый таймер сна доступен в Android-приложении и плеере компьютера.")}</p>{/if}</div>
    <div class="general-settings" data-notice-settings="player" hidden={settingsPage !== "player"}>
    <div class="setting-row language-setting"><span>{text("App language", "Язык приложения")}</span><UiSelect label={text("App language", "Язык приложения")} value={$localization.preference} onchange={event => { languageSaveFailed = !setAppLanguage(event.currentTarget.value); if (languageSaveFailed) event.currentTarget.value = $localization.preference; }}><option value="auto">{text("Automatic", "Автоматически")}</option><option value="en" lang="en">English</option><option value="ru" lang="ru">Русский</option></UiSelect></div>
    {#if languageSaveFailed}<ErrorNotice message={text("Cannot save the app language. Allow local storage and try again.", "Не удалось сохранить язык приложения. Разрешите локальное хранилище и повторите попытку.")} />{/if}
    <DateFormatSetting {russian} />
    <div class="setting-row tooltip-delay-setting"><span>{text("Tooltip delay", "Задержка подсказки")}</span><UiSelect label={text("Tooltip delay", "Задержка подсказки")} value={String($tooltipDelay)} onchange={event => setTooltipDelay(Number(event.currentTarget.value))}>{#each TOOLTIP_DELAY_OPTIONS as milliseconds}<option value={String(milliseconds)}>{milliseconds} {text("ms", "мс")}</option>{/each}</UiSelect></div>
    <div class="setting-row"><span>{text("Interface scale", "Масштаб интерфейса")}</span><UiZoomSelect label={text("Interface scale", "Масштаб интерфейса")} value={$uiScale} values={[80, 100, 115, 125, 150, 175]} onchange={setUiScale} /></div>
    <div class="setting-row"><span>{text("Theme", "Тема")}</span><UiThemeSelect label={text("Theme", "Тема")} selection={$appTheme} modes={themeModes(russian)} modeFor={palette => palette} list={themeList} {russian} onChange={setAppTheme} /></div>
    <div class="setting-row"><span>{text("Theme colors", "Цвета темы")}</span><UiButton label={text("Theme editor…", "Редактор тем…")} text={text("Theme editor…", "Редактор тем…")} onclick={() => themeEditorOpen.set(true)} /></div>
    <div class="setting-row"><span>{text("Collection cards", "Карточки коллекций")}</span><UiSegmentedControl fillWidth showLabels hover="color" label={text("Collection card style", "Вид карточек коллекций")} value={$collectionStackStyle} onchange={value => setCollectionStackStyle(value === "fan" ? "fan" : "badge")} options={[{ value: "badge", label: text("Stack", "Стопка") }, { value: "fan", label: text("Fan", "Веер") }]} /></div>
    {#if typeof playback.preloadNext === "boolean"}<div class="setting-row natural"><span title={text("The next recording of the queue is prepared 3 minutes before the current one ends, so it starts without a wait", "Следующая запись очереди готовится за 3 минуты до конца текущей и включается без ожидания")}>{text("Preload the next recording", "Предзагрузка следующей записи")}</span><UiSwitch text="" label={text("Preload the next recording", "Предзагрузка следующей записи")} checked={playback.preloadNext} onchange={value => command({ type: "preload-next", value })} /></div>{/if}
    <div class="setting-row natural"><span>{text("Remember layout per library tab", "Запоминать вид для каждой вкладки библиотеки")}</span><UiSwitch text="" label={text("Remember layout per library tab", "Запоминать вид для каждой вкладки библиотеки")} checked={separateLibraryViews} onchange={setSeparateLibraryViews} /></div>
    {#if android}<div class="device-tools"><UiHelp label={text("Playback help", "Справка о воспроизведении")} sections={[{ title: text("Files and playback", "Файлы и воспроизведение"), text: text("For temporary file access, select the file again with Open files. Downloaded copies share their position with YouTube. Native features require an updated APK; a page reload changes only the interface.", "При временном доступе выберите файл снова через «Открыть файлы». Скачанная копия и YouTube используют общую позицию. Для новых нативных функций нужен обновлённый APK; перезагрузка страницы меняет только интерфейс.") }]} />{#if playback.diagnosticsSupported}<UiButton label={text("Playback diagnostics", "Диагностика плеера")} variant="icon" path={iconPaths.code} onclick={openDiagnostics} />{/if}</div>{/if}
    {#if android}<YouTubeLinkSettings {russian} />{/if}
    {#if nativeDesktop}
      <h3>MPV Player</h3>
      <form class="path-controls" onsubmit={async event => { event.preventDefault(); savingMpvPath = true; try { await command({ type: "mpv-path", value: mpvPath }); } finally { savingMpvPath = false; } }}>
        <UiButton label={String(text("Browse", "Обзор"))} type="button" class="action" disabled={!ready || playback.loading || savingMpvPath} onclick={browseMpv} path={iconPaths["folderOpen"]} variant="icon" />
        <div class="path-field" title={text("Empty: automatic search. Restart the player after changing the path.", "Пусто: автоматический поиск. После смены пути перезапустите плеер.")}><UiTextInput type="text" aria-label={text("Path to mpv", "Путь к mpv")} bind:value={mpvPath} maxlength={32768} placeholder={mpvExample} autocomplete="off" spellcheck="false" /></div>
        <BusyButton busy={savingMpvPath} label={text("Applying mpv path…", "Применение пути mpv…")}><UiButton label={String(text("Apply", "Применить"))} type="submit" class="action" disabled={!ready || playback.loading || savingMpvPath} path={iconPaths["check"]} variant="icon" /></BusyButton>
      </form>
    {/if}
    <CardSwipeSettings {russian} />
    <h3>{text("Seek intervals", "Интервалы перемотки")}</h3>
    <div class="setting-row"><span>{text("Back", "Назад")}</span><UiNumberStepper label={String(text("Back, sec", "Назад, сек"))} value={(playback.backward)} min={1} max={600} step={1} field={{ required: true, onchange: event => { if (event.currentTarget.reportValidity()) void command({ type: "intervals", backward: Number(event.currentTarget.value), forward: playback.forward }); } }} suffix={text("sec", "сек")} /></div>
    <div class="setting-row"><span>{text("Forward", "Вперёд")}</span><UiNumberStepper label={String(text("Forward, sec", "Вперёд, сек"))} value={(playback.forward)} min={1} max={600} step={1} field={{ required: true, onchange: event => { if (event.currentTarget.reportValidity()) void command({ type: "intervals", backward: playback.backward, forward: Number(event.currentTarget.value) }); } }} suffix={text("sec", "сек")} /></div>
    {#if playback.notificationButtons}<NotificationButtonsSettings buttons={playback.notificationButtons} {russian} disabled={!ready} onsave={value => { void command({ type: "notification-buttons", value }); }} />{/if}
    <h3>{text("Listening history", "История прослушивания")}</h3>
    <div class="setting-row"><span>{text("Save a return point after continuous playback of", "Точка возврата после непрерывного прослушивания")}</span><UiNumberStepper label={text("Continuous playback before recording a return point", "Непрерывное воспроизведение до точки возврата")} value={$returnPointMinutes} min={1} max={10} step={1} suffix={text("min", "мин")} field={{ onchange: event => { if (event.currentTarget.reportValidity()) setReturnPointMinutes(Number(event.currentTarget.value)); } }} /></div>
    <div class="setting-row"><span>{text("Group timeline activity within", "Группировать активность на шкале за")}</span><UiNumberStepper label={text("Activity grouping window", "Интервал группировки активности")} value={$activityMergeSeconds} min={1} max={60} step={1} suffix={text("sec", "сек")} field={{ onchange: event => { if (event.currentTarget.reportValidity()) setActivityMergeSeconds(Number(event.currentTarget.value)); } }} /></div>
    {#if playback.systemControls?.supported}
      <SystemControlsSettings state={playback.systemControls} {russian} onsave={async value => { await command({ type: "system-controls", value }); return playback.systemControls?.settings; }} />
    {/if}
    {#if nativeDesktop || (android && playback.sourceScriptsSupported)}<FilenameIdsSettings active={panel === "settings" && settingsPage === "player"} />{/if}
    </div>
    <div data-notice-settings="subtitles" hidden={settingsPage !== "subtitles"}><SubtitlePreferences {russian} /></div>
    <div data-notice-settings="logs" hidden={settingsPage !== "logs"}><LogSettings bottomOffset={(playerShown ? miniHeight : 0) + bannerSpace} active={panel === "settings" && settingsPage === "logs"} nativeDiagnostics={playback.diagnosticsSupported ? openDiagnostics : undefined} /></div>
    <div data-notice-settings="data" hidden={settingsPage !== "data"}>
    <StorageSettings {playback} {russian} {command} />
    <AppDataFolderSettings active={panel === "settings" && settingsPage === "data"} />
    <DataFolderSettings connectionStatus={`${online ? text("Online", "В сети") : text("Offline", "Нет сети")} · ${connectionStatus}`} active={panel === "settings" && settingsPage === "data"} onrefresh={refreshLibrary} />
    {#if (nativeDesktop || (android && playback.librarySupported)) && nativeLibrary}<NativeLibraryTools state={nativeLibrary} playing={!playback.paused || playback.loading} onrefresh={refreshLibrary} />{/if}
    {#if !nativeDesktop && !Capacitor.isNativePlatform()}<LibraryTools enabled={ready} beforeExport={async () => { await browserPlayer?.flush(); }} beforeChange={stopBrowser} afterChange={startBrowser} />{/if}
    </div>
  </div>
  {#if nativeDesktop || android && playback.sourceScriptsSupported}<div class="workspace-panel" class:source-panel={panel === "settings"} hidden={!sourcesVisible}><SourcesPanel bind:this={desktopDownloadsPanel} onplayplaylist={playSavedPlaylist} onopenplaylist={openSavedPlaylist} sort={librarySort} onqueue={queueSupported ? enqueue : undefined} onlibraryrefresh={refreshLibrary} cardView={libraryView} onread={readSaved} onedit={editSaved} onshare={shareSaved} query={libraryQuery} playback={cardPlayback} onplaybackcommand={command} library={savedLibrary} view={panel === "settings" ? "scripts" : "downloads"} active={sourcesVisible} /></div>{/if}
  {#if libraryError}<ErrorNotice message={libraryError} action={{label: text("Retry", "Повторить"), run: refreshLibrary}} />{/if}
  {#if clipboardFailure}<ErrorNotice message={clipboardFailure} action={{label: text("Retry", "Повторить"), run: clipboardLink}} />{/if}
  {#if androidBrowserError}<ErrorNotice message={androidBrowserError} action={{label: text("Retry", "Повторить"), run: openSourceBrowser}} />{/if}
</section>

{#if browserHistoryError}
  <ErrorNotice message={browserHistoryError} action={{ label: text("Retry", "Повторить"), run: () => retryVisitUrl ? revisitBrowserMedia(retryVisitUrl) : refreshBrowserHistory() }} />
{/if}
{#if queueError}<ErrorNotice message={queueError.message} action={{ label: text("Retry", "Повторить"), run: async () => { if (queueError) await queueAction(queueError.action); } }} />{/if}
{#if queueOpen}
  <PlaybackQueueSheet queue={playlistQueue} current={playerShown ? { title: currentTitle ?? current?.name ?? "", album: playerAlbum, cover: playerCover, video: openingCard ? openingCard.video : current?.kind === "video" } : undefined}
    paused={playback.paused} shuffled={playback.shuffle} {russian} editing={!!playback.playlistQueueEditingSupported} disabled={queueBusy || (libraryLoading || playback.loading) && !openingCard}
    hiddenIds={savedLibrary ? tombstonedRecordings(savedLibrary) : undefined}
    describe={queueRecording} onplay={playFromQueue}
    onedit={change => queueAction({ type: "queue-edit", ...change })} onclose={closeQueue} />
{/if}
{#if tabsDialogOpen}<PageTabsDialog {russian} available={pageAvailable} onclose={() => tabsDialogOpen = false} />{/if}
<SelectionBar {russian} library={savedLibrary} trash={panel === "saved" && savedView === "trash"} bottomOffset={(panel !== "player" && playerShown ? miniHeight + 4 : 0) + bannerSpace}
  onqueue={queueSupported ? mediaIds => enqueue(mediaIds, false) : undefined} ontrash={trashSelected} onauthor={setAuthors} onrestore={restoreSelected} onpurge={purgeSelected} />
<DownloadBanner progress={downloadProgress} bind:height={bannerHeight} bottomOffset={panel !== "player" && playerShown ? miniHeight + 4 : 0} {russian} onopen={() => navigate("saved", { savedView: "downloads" })} />
<TrashUndo recording={lastTrashed} bottomOffset={(panel !== "player" && playerShown ? miniHeight + 4 : 0) + bannerSpace} {russian} onundo={restoreRecording} onclose={closeTrashUndo} />

{#if panel === "saved"}<div class="library-add-space" aria-hidden="true"></div>{/if}
{#if panel !== "player" && playerShown}
  <div aria-hidden="true" style:height={`${miniHeight + 6 + bannerSpace}px`}></div>
  <div class="mini-backdrop" aria-hidden="true" style:height={`calc(${miniHeight + 12}px + max(0px, var(--app-safe-bottom)))`}></div>
  <div data-ui-owner="Player" class="mini-player" bind:clientHeight={miniHeight}>
    <div class="mini-artwork">
      <RecordingCover src={playerCover} video={openingCard ? openingCard.video : current?.kind === "video"} />
      <div class="mini-actions">
        <UiButton label={text(`Back ${playback.backward} seconds`, `Назад ${playback.backward} секунд`)} disabled={!canSeek || !!openingCard} onclick={() => seekBy(-playback.backward)} variant="icon"><SeekIcon seconds={playback.backward} /></UiButton>
        <UiButton label={playback.paused ? text("Play", "Воспроизвести") : text("Pause", "Пауза")} disabled={!current || playback.loading && !playback.opening && !openingCard} onclick={() => command({ type: "toggle" })} variant="icon" path={iconPaths[playback.paused ? "play" : "pause"]} />
      </div>
    </div>
    <div class="mini-info">
      <UiButton label={text("Open player", "Открыть плеер")} variant="text" filled={false} onclick={() => navigate("player")}>
        <span class="mini-title" title={currentTitle}>{#if openingCard || playback.loading}<InlineSpinner label={playbackStatus} />{/if} {currentTrackTitle ?? current?.name}</span>
      </UiButton>
    </div>
    {#if queueSupported || playlistQueue}<div class="mini-queue"><UiButton label={text("Playback queue", "Очередь воспроизведения")} path={iconPaths.playlist} variant="icon" iconSize={22} active={queuedCount > 0} aria-expanded={queueOpen} onclick={openQueue} /></div>{/if}
    <div class="mini-timeline">
      {#if openingCard}<small class="mini-position">{text("Opening…", "Открывается…")}</small>
      {:else}<small class="mini-position" class:seek-preview={seekPending}>{formatTime(displayedTime)}</small>{/if}
      {#if !openingCard && playback.duration > 0}
        <progress class="mini-progress" aria-label={text("Playback progress", "Прогресс воспроизведения")} aria-valuetext={`${formatTime(displayedTime)} / ${formatTime(playback.duration)}`} max={playback.duration} value={Math.max(0, Math.min(displayedTime, playback.duration))}></progress>
        <small class="mini-duration">{formatTime(playback.duration)}</small>
      {/if}
    </div>
  </div>
{/if}
<style>
  .player, .workspace { padding: 0; }
  .player-status { display: flex; align-items: center; gap: 4px; height: 20px; line-height: 20px; overflow: hidden; color: var(--karatala-color-muted); font-size: var(--ui-font-small); }
  .player-status > span { min-width: 0; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
  .device-tools { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 6px; margin-bottom: 8px; }
  .player.dragging { background: var(--karatala-color-selection); }
  .player { container-type: inline-size; }
  .player-layout { display: grid; align-items: start; gap: 6px; }
  .recording-art { min-width: 0; aspect-ratio: 16 / 9; overflow: hidden; background: var(--karatala-color-background); }
  .recording-art { position: relative; }
  .recording-art img { display: block; width: 100%; height: 100%; object-fit: contain; }
  /* The editor button sits on the cover corner. A dark diagonal gradient keeps the white pencil visible on any picture. */
  .cover-editor { position: absolute; inset-block-end: 0; inset-inline-end: 0; display: flex; align-items: flex-end; justify-content: flex-end; width: 96px; height: 72px; padding: 6px; box-sizing: border-box; background: linear-gradient(to bottom right, transparent 45%, var(--app-cover-shade)); pointer-events: none; }
  .cover-editor :global(.cover-editor-button) { pointer-events: auto; --karatala-color-text: var(--app-on-cover); color: var(--app-on-cover); }
  .recording-art.is-pending { display: flex; align-items: center; justify-content: center; background: var(--karatala-color-background); }
  .player-loading { display: flex; align-items: center; justify-content: center; gap: 10px; min-height: 160px; color: var(--karatala-color-muted); }
  .listening { min-width: 0; }
  .player-intake { display: flex; flex-wrap: wrap; justify-content: center; gap: 6px; margin: 12px 0; }
  .player-header { display: grid; grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr); align-items: center; gap: 3px 6px; }
  .player-header h2 { grid-column: 1 / -1; margin: 0; font-size: var(--ui-font-heading); line-height: 1.3; font-weight: 600; text-align: center; overflow-wrap: anywhere; }
  .player-header h2.empty { color: var(--karatala-color-muted); font-size: var(--ui-font-normal); font-weight: 500; }
  .player-album { display: block; margin-block-start: 2px; color: var(--karatala-color-muted); font-size: var(--ui-font-small); font-weight: 400; }
  .player-album :global(.player-album-link) { display: inline-flex; max-width: 100%; text-align: start; text-decoration: underline dotted; text-underline-offset: 2px; }
  .player-album :global(.player-album-link:is(:hover:where([data-ui-hover="true"] *), :focus-visible)) { color: var(--karatala-color-text); text-decoration-style: solid; }
  .source-actions, .mode { display: flex; align-items: center; gap: 4px; }
  /* The side columns have equal width, so the status icons stay in the middle of the screen. */
  .resources { min-width: 0; justify-self: center; }
  .mode { justify-content: flex-end; }
  video { display: block; width: 100%; max-height: min(60vh, 640px); background: var(--karatala-color-background); }
  video.audio-only { display: none; }
  @container (min-width: 680px) {
    .player-layout.with-cover { grid-template-columns: minmax(180px, 26%) minmax(0, 1fr); column-gap: 20px; }
    .with-cover .listening { display: contents; }
    .with-cover .listening :global(.player-dock) { grid-column: 2; grid-row: 1; }
    .with-cover .listening :global(.marker-list), .with-cover .player-status { grid-column: 1 / -1; }
  }
  @container (max-width: 540px) { .recording-art, video { width: calc(100% + 2 * var(--app-page-inset)); margin-inline: calc(-1 * var(--app-page-inset)); } }

  .playback-group { grid-column: 1 / -1; display: grid; grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr); align-items: center; gap: 8px; margin-block-start: 4px; }
  .modes-row { grid-column: 1 / -1; }
  .transport { display: flex; align-items: center; justify-content: center; gap: 10px; }
  /* A seek button shows its step in seconds under the arrow, inside the button. */
  .transport :global(.seek-button) { justify-content: center; padding: 0; }
  /* The step number is inside the icon, so it keeps full strength to stay readable. */
  .transport :global(.seek-button.ui-button.is-icon svg) { opacity: 1; }
  /* The two seek buttons frame the play button: the outer side of each one is fully round. */
  .transport :global(.seek-button.back) { border-start-start-radius: 19px; border-end-start-radius: 19px; }
  .transport :global(.seek-button.forward) { border-start-end-radius: 19px; border-end-end-radius: 19px; }
  .transport-side { display: flex; align-items: center; gap: 4px; min-width: 0; }
  .transport-side.end { justify-content: flex-end; }
  .speed-control { --wheel-inline-radius: var(--karatala-radius-control, 5px); }
  /* A narrow or enlarged player has no room for every control at its side: the speed goes above the queue button and the source row gives its free width to the side buttons. */
  .player-header.is-tight { grid-template-columns: auto minmax(0, 1fr) auto; }
  .is-tight .transport-side.end { flex-direction: column; align-items: flex-end; gap: 0; }
  @container (max-width: 210px) { .player-header, .playback-group, .transport { gap: 2px; } }
  .nav-back { position: absolute; left: 0; top: 50%; transform: translateY(-50%); }
  .nav-mode { position: absolute; right: 30px; top: 50%; transform: translateY(-50%); }
  .nav-menu { position: absolute; right: 0; top: 50%; transform: translateY(-50%); }
  /* General settings: every row has the label at the left and the control in one right column of the same width. Child setting components use the same row classes. */
  .general-settings { display: flex; flex-direction: column; gap: 4px; }
  .general-settings[hidden] { display: none; }
  .general-settings h3 { margin: 14px 0 2px; }
  /* Every settings page (also Site scripts, which lives in its own panel) shares the width, the row layout and the section heading style. */
  .workspace-panel.settings, .source-panel { --settings-control-width: min(52%, 200px); }
  .source-panel { max-width: 760px; }
  .workspace-panel.settings :global(.setting-row), .source-panel :global(.setting-row) { display: grid; grid-template-columns: minmax(0, 1fr) var(--settings-control-width); align-items: center; gap: 8px; min-height: 34px; }
  .workspace-panel.settings :global(.setting-row > :last-child), .source-panel :global(.setting-row > :last-child) { width: 100%; min-width: 0; }
  .workspace-panel.settings :global(.setting-row.natural > :last-child), .source-panel :global(.setting-row.natural > :last-child) { width: auto; justify-self: end; }
  .workspace-panel.settings :global(.setting-row.wide), .source-panel :global(.setting-row.wide) { grid-template-columns: minmax(0, auto) minmax(0, 1fr); }
  .workspace-panel.settings :global(.setting-row.wide > :last-child), .source-panel :global(.setting-row.wide > :last-child) { width: auto; max-width: 100%; justify-self: end; }
  .workspace-panel.settings :global(h3), .source-panel :global(h3) { font-size: var(--ui-font-normal); font-weight: 600; color: var(--karatala-color-muted); }
  .path-controls { display: grid; grid-template-columns: auto minmax(0, 1fr) auto; align-items: center; gap: 6px; }
  .path-controls .path-field { min-width: 0; }

  .workspace { margin-top: 6px; }
  .workspace[hidden] { display: none; }
  .editor-page { display: flex; flex-direction: column; }
  .page-heading { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; margin-bottom: 8px; }
  .page-heading.with-mode { flex-wrap: nowrap; }
  .page-heading.with-mode > .record-title { flex: 1; min-width: 0; }
  .record-title { color: var(--karatala-color-muted); font-size: var(--ui-font-normal); min-width: 0; overflow-wrap: anywhere; flex: 1; }
  /* The section caption and icons stay under the page tabs while the settings scroll, as the Library controls do. */
  .settings-nav { display: flex; align-items: center; gap: 8px; width: 100%; margin-bottom: 8px; position: sticky; top: var(--settings-sticky-top); z-index: 23; padding-block: 4px; background: var(--karatala-color-background); box-shadow: 0 -8px 0 var(--karatala-color-background); }
  .settings-nav.compact { flex-wrap: wrap; gap: 4px; }
  .settings-nav.compact .settings-caption { flex-basis: 100%; }
  .settings-nav.compact .settings-options { margin-left: 0; }
  .settings-caption { flex: 1; min-width: 0; text-transform: uppercase; letter-spacing: .04em; font-size: var(--ui-font-small); color: var(--karatala-color-focus); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .settings-options { width: auto; min-width: 0; max-width: 100%; margin-left: auto; }
  .source-panel { margin-top: 6px; }
  .reader-content { flex: 1; min-height: 0; }
  .empty-editor { margin: 12px 0; color: var(--karatala-color-muted); }
  .page-nav { display: flex; align-items: center; gap: 4px; position: sticky; top: var(--app-safe-top); z-index: 25; width: 100%; max-width: 100%; margin-bottom: 6px; padding: 4px 26px; }
  .page-nav::before { content: ""; position: absolute; inset-block: 0; left: calc(-1 * max(var(--app-page-inset), var(--app-safe-left))); right: calc(-1 * max(var(--app-page-inset), var(--app-safe-right))); z-index: -1; background: var(--karatala-color-background); pointer-events: none; }
  .nav-tabs { width: auto; }
  .nav-strip { width: fit-content; min-width: 0; max-width: 100%; margin: 0 auto; }

  .mini-info > :global(.ui-button) { display: grid; width: 100%; justify-items: start; height: auto; gap: 0; padding: 0; white-space: normal; text-align: start; }
  /* Page content scrolls under the floating mini player; this canvas strip keeps it from showing beside the player. */
  .mini-backdrop { position: fixed; z-index: 22; inset-inline: 0; bottom: 0; background: var(--karatala-color-background); pointer-events: none; }
  /* The mini player is a dock: full width, down to the bottom edge (its padding covers the safe area), with a shadow only above it. */
  .mini-player { position: fixed; z-index: 24; bottom: 0; inset-inline: 0; display: grid; grid-template-columns: clamp(52px, 20%, 72px) minmax(0, 1fr) auto; align-items: center; gap: 4px 6px; padding: 6px max(var(--app-page-inset), var(--app-safe-right)) max(6px, var(--app-safe-bottom)) max(var(--app-page-inset), var(--app-safe-left)); background: var(--karatala-color-background); box-shadow: 0 -2px 12px var(--app-shadow-soft); }
  .mini-artwork { position: relative; min-width: 0; }
  .mini-artwork :global(.recording-cover) { width: 100%; }
  /* Without a cover image the buttons stand on a plain surface, not over the media icon. */
  .mini-artwork :global(.recording-cover svg) { display: none; }
  /* The cover buttons are white at full strength, not the muted icon of other ghost buttons. */
  .mini-actions :global(.ui-button.ui-button.is-icon svg) { opacity: 1; }
  .mini-actions { --karatala-color-text: var(--app-on-cover); --karatala-color-muted: var(--app-on-cover); --karatala-color-focus: var(--app-on-cover); --karatala-color-on-neutral: var(--app-on-cover); background: linear-gradient(transparent, var(--app-cover-shade)); position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; gap: 0; filter: drop-shadow(0 1px 2px var(--app-cover-shadow)); }
  .mini-info { min-width: 0; }
  .mini-queue { display: flex; }
  .mini-title { display: block; overflow-wrap: anywhere; font-size: var(--ui-font-small); line-height: 1.3; }
  .mini-position.seek-preview { color: var(--karatala-color-focus); }
  .mini-timeline { grid-column: 1 / -1; display: flex; align-items: center; gap: 6px; min-width: 0; }
  .mini-position, .mini-duration { flex: none; color: var(--karatala-color-text); font-size: var(--ui-font-small); font-variant-numeric: tabular-nums; white-space: nowrap; }
  .mini-duration { color: var(--karatala-color-muted); }
  .mini-progress { flex: 1; display: block; min-width: 0; height: 5px; appearance: none; border: 0; border-radius: 3px; overflow: hidden; background: var(--karatala-color-neutral); accent-color: var(--karatala-color-accent); }
  .mini-progress::-webkit-progress-bar { background: var(--karatala-color-neutral); }
  .mini-progress::-webkit-progress-value { background: var(--karatala-color-accent); }
  .mini-progress::-moz-progress-bar { background: var(--karatala-color-accent); }
  .workspace-panel { min-width: 0; }
  .workspace-panel[data-notice-page="saved"]:not([hidden]) { display: contents; }
  .library-controls { position: sticky; top: var(--library-sticky-top); z-index: 23; display: flow-root; background: var(--karatala-color-background); padding-top: 4px; }
  .library-add-space { height: 42px; }
  .workspace-panel.settings { max-width: 760px; }
  .workspace-panel[hidden] { display: none; }
  h3 { margin: 8px 0 5px; font-size: var(--ui-font-normal); font-weight: 600; color: var(--karatala-color-muted); }
  .path-field { flex: 1; min-width: 180px; }
  .hint { margin: 8px 0 0; color: var(--karatala-color-muted); font-size: var(--ui-font-small); line-height: 1.45; }
  @media (max-width: 300px) { .settings-nav { flex-wrap: wrap; gap: 4px; } .settings-caption { flex-basis: 100%; } .settings-options { margin-left: 0; } .page-nav { gap: 0; } }
</style>
