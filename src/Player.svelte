<script lang="ts">

  import { localization } from "./localization";
  import AppLinkSettings from "./AppLinkSettings.svelte";
  import YouTubeLinkSettings from "./YouTubeLinkSettings.svelte";
  import AppDataFolderSettings from "./AppDataFolderSettings.svelte";
  import DataFolderSettings from "./DataFolderSettings.svelte";
  import SystemControlsSettings from "./SystemControlsSettings.svelte";
  import CardSwipeSettings from "./CardSwipeSettings.svelte";
  import StorageSettings from "./StorageSettings.svelte";
  import StorageUsageSettings from "./StorageUsageSettings.svelte";
  import DownloadSettings from "./DownloadSettings.svelte";
  import NotificationButtonsSettings from "./NotificationButtonsSettings.svelte";
  import PlaybackModes from "./PlaybackModes.svelte";
  import PlayerStage from "./PlayerStage.svelte";
  import type { PlayerStageMode } from "./player-stage";
  import { nextRepeatMode } from "./playback-modes";
  import { createPlaybackReturn } from "./playback-return";
  import { siteMediaErrorText } from "./sites/resolve";
  import { clampSeek, createPlaybackSeek, type PlaybackSeek } from "./playback-seek";
  import { activityMergeSeconds, setActivityMergeSeconds, returnPointMinutes, setReturnPointMinutes } from "./timeline-preferences";
  import type { ClipboardMarker } from "./marker-clipboard";
  import ErrorNotice from "./ErrorNotice.svelte";
  import UiHelp from "@karatala/ui-rachana/UiHelp.svelte";
  import { uiScale } from "./ui-scale";
  import RecordingCover from "./RecordingCover.svelte";
  import SeekIcon from "./SeekIcon.svelte";
  import { recordingCover } from "./recording-cover";
  import { picturesOff } from "./night-pictures";
  import RecordingCard from "./RecordingCard.svelte";
  import { listeningProgress, recordingCards, recordingCardData, recordingTrackTitle, type LibraryView } from "./recording-card";
  import { recordingPlaylist } from "./playlist-view";
  import { primaryRecords } from "./library";
  import RecordingStatus from "./RecordingStatus.svelte";
  import LogSettings from "./LogSettings.svelte";
  import TimingSettings from "./TimingSettings.svelte";
  import { timed, timedMethods } from "./timing-log";
  import LibraryHeader from "./LibraryHeader.svelte";
  import LibraryAddPopup from "./LibraryAddPopup.svelte";
  import DownloadIntake from "./DownloadIntake.svelte";
  import LinkIntake from "./LinkIntake.svelte";
  import { recordingTransfers } from "./recording-transfer";
  import { mdiPlaylistPlus } from "@mdi/js";
  import { readLibraryView, readSeparateLibraryViews, saveLibraryView, saveSeparateLibraryViews } from "./library-layout";
  import { readLibrarySort, saveLibrarySort, type LibrarySort } from "./library-sort";
  import ResumePositions from "./ResumePositions.svelte";
  import PlayerDownload from "./PlayerDownload.svelte";
  import type { DownloadAvailability, DownloadStatus } from "./offline-downloads";
  import TrashPanel from "./TrashPanel.svelte";
  import TrashUndo from "./TrashUndo.svelte";
  import type { UndoRecording } from "./notices";
  import { recordingStateCommand, tombstonedRecordings, trashRecordingCommand, trashTargets, trashedRecordingIds, expiredTrash, type TrashTarget } from "./recording-trash";
  import { playbackCardAction } from "./playback-target";
  import { androidMediaLibraryId, androidPurgedNativeIds, pauseTranscriptionAudio, resumeTranscriptionAudio } from "./android-library";

  import { iconPaths } from "./icon-paths";
  import { linkInText, noLinkMessage } from "./source-clipboard";
  import { pasteFromClipboard } from "./paste-dialog";
  import PasteDialog from "./PasteDialog.svelte";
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
  import ActionRow from "./ActionRow.svelte";
  import UiSegmentedButton from "@karatala/ui-rachana/UiSegmentedButton.svelte";
  import UiLoading from "@karatala/ui-rachana/UiLoading.svelte";
  import StatusBanner from "./StatusBanner.svelte";
  import { statusMessage, closeStatus } from "./status-banner";
  import MiniPlayerCompact from "./MiniPlayerCompact.svelte";
  import { miniPlayerLook } from "./mini-player-look";
  import DetailsTabsBar from "./DetailsTabsBar.svelte";
  import { combineTimeline, confirmedSleepSignals } from "./timeline";
  import { stripKindOrder } from "./timeline-strip";
  import { chooseDetailsTab, detailsPanelViews, detailsTabForView, readMarkerFilter, saveMarkerFilter, saveDetailsTab, savedDetailsTab, type DetailsOption, type DetailsTab, type MarkerFilterKind } from "./details-tabs";
  import { playerButtons, fittingSide, playerButtonName, playerButtonIcons, playerButtonIds, type PlayerButtonId } from "./player-buttons";
  import { longWaitMs, waitNote } from "./long-wait";
  import MiniPlayer from "./MiniPlayer.svelte";
  import BusyButton from "./BusyButton.svelte";
  import { onMount, tick, untrack } from "svelte";
  import { Capacitor } from "@capacitor/core";
  import { androidPlayer } from "./android-player";
  import { createBrowserPlayer } from "./browser-player";
  import { formatTime, initialPlaybackState, playbackSpeed, mediaAccept, tapeCorrection, validPlaybackCommand, type PlaybackState, type PlaybackCommand, type PlaybackError } from "./playback";
  import { DataError, type Library, type LibraryRecord } from "./data/model";
  import { largeCover } from "./large-cover";
  import { appearAgain, heightMotion, pageMotion, popIcon } from "./expand-motion";
  import { coverSwipeCanStart, coverSwipeCollapses, coverSwipeDirection, coverSwipeOffset, type CoverSwipeStart, type CoverSwipeState } from "./cover-swipe";
  import { browserLibrary } from "./data/browser-store";
  import { purgeBrowserRecordings } from "./browser-data-folder";
  import LibraryTools from "./LibraryTools.svelte";
  import { droppedBrowserFiles, pickBrowserFiles, type BrowserMediaFile } from "./browser-files";
  import { BunPlayerError, createBunPlayer } from "./bun-player";
  import LibraryPanel from "./LibraryPanel.svelte";
  import NativeLibraryTools from "./NativeLibraryTools.svelte";
  import { requestLibrary, libraryFailure, type NativeLibraryState } from "./library-client";
  import type { LibraryCommand } from "./library";
  import { captureRecords } from "./recording-history";
  import { historyKey, notifyRemoval } from "./recording-undo";
  import HistoryButtons from "./HistoryButtons.svelte";
  import type { RecentFile } from "./recent-history";
  import UiSegmentedControl from "@karatala/ui-rachana/UiSegmentedControl.svelte";
  import SleepPanel from "./SleepPanel.svelte";
  import PlaybackTimeline from "./PlaybackTimeline.svelte";
  import type { SleepCommand, SleepTimelineMarker } from "./sleep";
  import SourcesPanel from "./SourcesPanel.svelte";
  import AndroidDownloads from "./AndroidDownloads.svelte";
  import DownloadBanner from "./DownloadBanner.svelte";
  import TranscriptionBanner from "./TranscriptionBanner.svelte";
  import { transcriptionWork } from "./transcription-work";
  import { readRememberedView, restoreScroll, saveRememberedView } from "./view-memory";
  import { previewDownloadUrl, previewLibrary } from "./downloads-preview";
  import SourceFeedsPanel from "./SourceFeedsPanel.svelte";
  import { sourceFeedsAvailable } from "./source-feed-client";
  import { isCollectionLink } from "./source-feeds";
  import { androidMediaTools } from "./android-media-tools";
  import SavedItems from "./SavedItems.svelte";
  import SearchPanel from "./SearchPanel.svelte";
  import RecordingSearchButton from "./RecordingSearchButton.svelte";
  import type { SearchResult } from "./search-results";
  import NotificationSettings from "./NotificationSettings.svelte";
  import SettingsLayout from "./SettingsLayout.svelte";
  import MoreSettings from "./MoreSettings.svelte";
  import AppearanceSettings from "./AppearanceSettings.svelte";
  import SettingsGroup from "./SettingsGroup.svelte";
  import ConflictReview from "./ConflictReview.svelte";
  import { focusSettingsRow, focusSettingsSection, revealSetting, settingsParent, settingsSection, type SettingsEntry, type SettingsPlace, type SettingsSectionId } from "./settings-sections";
  import { settingsSummaries as summarizeSettings } from "./settings-summary";
  import { cardSwipes } from "./card-swipes";
  import { shouldAutoLoadYouTubeMaterials } from "./youtube-library";
  import { shouldAutoLoadSiteMaterials } from "./sites/materials";
  import { allowMaterialAttempt, rememberMaterialAttempt } from "./material-attempts";
  import { recordLog } from "./app-log";
  import SubtitlePreferences from "./SubtitlePreferences.svelte";
  import CommentSettings from "./CommentSettings.svelte";
  import { automaticSubtitlePreferences, subtitlePreferences, primarySubtitleLanguage } from "./subtitle-preferences";
  import { sourceBridge, sourceErrorText } from "./source-client";
  import { readCachedCover, writeCachedCover } from "./player-startup-cache";
  import { appPageIcons, appPageLabel, appPageOf, appPageTargets, splitPages, tabPreferences, type AppPageId } from "./app-pages";
  import PageTabsDialog from "./PageTabsDialog.svelte";
  import SelectionBar from "./SelectionBar.svelte";
  import AuthorsPanel from "./AuthorsPanel.svelte";
  import { closeTopOverlay } from "./system-back";
  import { clearRecordingSelection, recordingSelection, setRecordingCardContext } from "./recording-selection";

  let { connectionStatus = "", online = true }: { connectionStatus?: string; online?: boolean } = $props();

  const russian = $derived($localization.language === "ru");
  const text = (english: string, translation: string) => russian ? translation : english;
  const speedSteps = [0.25, 0.5, 0.75, 0.8, 0.9, 1, 1.1, 1.2, 1.25, 1.5, 1.75, 2, 2.5, 3];
  let customSpeedOpen = $state(false);
  let customSpeedAnchor = $state<HTMLElement>();
  const desktop = Boolean(window.shravanamDesktopHost);
  const bunPlayer = window.shravanamBunHost ? createBunPlayer(window.shravanamBunHost.token) : null;
  const nativeDesktop = desktop || Boolean(bunPlayer);
  const androidDownloadsPreview = !!bunPlayer && location.hostname === "127.0.0.1" && new URLSearchParams(location.search).get("downloads") === "android";
  const hostPlayer = bunPlayer ?? window.shravanamDesktop, timedHostPlayer = hostPlayer && timedMethods("desktop", hostPlayer);
  const desktopPlayer = () => timedHostPlayer;
  const android = Capacitor.isNativePlatform() && Capacitor.getPlatform() === "android";
  const nativePlayer = nativeDesktop || android;
  const feedsSupported = sourceFeedsAvailable();
  $effect(() => { const value = [...$subtitlePreferences.preferred]; if (nativeDesktop && $localization.ready) void desktopPlayer()!.playbackCommand({ type: "caption-languages", value }).catch(problem => recordLog("error", "video.captions", problem)); });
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
  /** The browser version opens direct links to media files. */
  const linksAvailable = $derived(!nativePlayer || nativeDesktop || playback.youtubeSupported === true);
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
  let openingLink = $state(false);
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
  let miniHeight = $state(0), bannerHeight = $state(0), transcriptionHeight = $state(0), statusHeight = $state(0);
  // Floating notices sit above the mini player, so they never cover the page header or its section tabs.
  $effect(() => { document.documentElement.style.setProperty("--app-mini-height", `${playerShown ? miniHeight : 0}px`); });
  // The round Add button sits above the mini player at the right; notices rise above it so it never covers their text or actions.
  $effect(() => { document.documentElement.style.setProperty("--app-add-space", panel === "saved" && savedView !== "trash" ? "48px" : "0px"); });
  let controlsWidth = $state(0);
  let stageMode = $state<PlayerStageMode>("phone"), stageShort = $state(false);
  const stageWide = $derived(stageMode !== "phone");
  /** A button that this host and this recording can use; others are not shown and not offered in More. */
  function buttonAvailable(id: PlayerButtonId) {
    if (id === "repeat" || id === "ab") return playback.repeat !== undefined;
    if (id === "shuffle") return playback.repeat !== undefined && playback.shuffle !== undefined;
    if (id === "queue") return queueSupported || !!playlistQueue;
    if (id === "sleep") return !!playback.sleep;
    if (id === "bookmark") return !android || !!playback.librarySupported;
    return true;
  }
  /** The queue has its own panel beside a wide Player, so its button is not in the Player there. */
  const titleButtons = $derived($playerButtons.title.filter(id => buttonAvailable(id) && !(id === "queue" && stageWide)));
  let rowWidth = $state(0);
  /** One row that never wraps: Back, Play and Forward (about 150 px) in the middle, and as many 44 px side buttons at each edge as fit; the rest go to More. */
  // Transport: two 32 px steps, the 42 px Play and gaps (about 120 px); each side button takes 32 px and a 2 px gap.
  const sideButtons = $derived(fittingSide($playerButtons.side.filter(id => buttonAvailable(id) && !(id === "queue" && stageWide)), rowWidth > 0 ? Math.floor((rowWidth - 152) / 2 / 34) : 2));
  const shownButtons = $derived(new Set<PlayerButtonId>([...titleButtons, ...sideButtons.left, ...sideButtons.right]));
  const shuffleInRow = $derived(shownButtons.has("shuffle"));
  // The mini player shows the same side buttons in the same order as the Player (owner request of 2026-12-29), from the one "side" setting.
  const miniButtons = $derived($playerButtons.side.filter(buttonAvailable));
  // The two-row mini player keeps only the side buttons that fit beside Back, Play and Forward (about 100 px); a side button takes up to 40 px (the speed is wider).
  let miniWidth = $state(0);
  const miniSide = $derived(fittingSide(miniButtons, miniWidth > 0 && miniWidth < 720 ? Math.floor((miniWidth - 116) / 2 / 40) : 2));
  const sleepOn = $derived(!!playback.sleep && !["idle", "expired"].includes(playback.sleep.phase));
  function nextSpeed() { const steps = speedOptions.filter(option => option.value !== "custom").map(option => Number(option.value)); command({ type: "speed", value: steps[(steps.indexOf(speed) + 1) % steps.length] ?? 1 }); }
  /** What a button does when it is in the More popup. */
  function buttonAction(id: PlayerButtonId) {
    const name = playerButtonName(id, russian), path = iconPaths[playerButtonIcons[id]];
    const toggle = (on: boolean) => `${name}: ${on ? text("on", "вкл.") : text("off", "выкл.")}`;
    if (id === "bookmark") return { label: text("Add bookmark", "Добавить закладку"), path, disabled: !currentLibraryId || !ready || !!openingCard || playback.loading || addingBookmark, run: addBookmark };
    if (id === "ab") return { label: toggle(!!playback.abLoop), path, disabled: !ready || !current || !playback.audioAuditionReady, run: () => { if (playback.currentId) command({ type: "ab-loop", id: playback.currentId }); } };
    if (id === "speed") return { label: `${name}: ${speed}×`, path: iconPaths.clock, disabled: !current || coupledTape, run: nextSpeed };
    if (id === "repeat") return { label: toggle(playback.repeat !== "off"), path: iconPaths[playback.repeat === "one" ? "repeatOne" : "repeat"], disabled: !ready || !current, run: () => command({ type: "repeat", value: nextRepeatMode(playback.repeat ?? "off", playback.shuffle !== undefined) }) };
    if (id === "shuffle") return { label: toggle(!!playback.shuffle), path, disabled: !ready || !current, run: () => command({ type: "shuffle", value: !playback.shuffle }) };
    if (id === "queue") return { label: name, path, run: () => { queueOpen = true; } };
    if (id === "sleep") return { label: toggle(sleepOn), path, run: () => sleepCommand({ type: sleepOn ? "stop" : "start" }) };
    return { label: text("Open files", "Открыть файлы"), path, run: () => { void openFiles(); } };
  }
  let navigationWidth = $state(0), navigationHeight = $state(0);
  let settingsWidth = $state(0);
  let readerHeadingHeight = $state(0);
  let markerEditor = $state<{ flushNames: () => Promise<void>; editChapter: (id: string) => void }>();
  const viewStorage = (() => { try { return localStorage; } catch { return null; } })();
  const rememberedView = androidDownloadsPreview ? null : readRememberedView(viewStorage);
  let panel = $state(androidDownloadsPreview ? "saved" : rememberedView && ["player", "saved", "settings", "search"].includes(rememberedView.panel) ? rememberedView.panel : "player");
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
  /** The open settings section, or "" for the list of sections. */
  let settingsPage = $state<string>(settingsSection(rememberedView?.settingsPage));
  let settingsQuery = $state("");
  let librarySummary = $state(""), backupSummary = $state("");
  // Settings: a list of sections, and the open section beside it on a wide screen or instead of it on a narrow one.
  const settingsWide = $derived(settingsWidth >= 720);
  const settingsShown = $derived<SettingsSectionId | "">(settingsSection(settingsPage) || (settingsWide ? "view" : ""));
  const settingsPlaces = $derived(new Set<SettingsPlace>(["all", ...(nativeDesktop ? ["desktop", "native"] as const : []), ...(android ? ["android", "native"] as const : [])]));
  const settingsSummaries = $derived(summarizeSettings({ russian, playback, swipes: $cardSwipes, language: $localization.preference, scale: $uiScale, subtitles: $subtitlePreferences.preferred, automaticSubtitles: $automaticSubtitlePreferences, library: librarySummary, backups: backupSummary, scripts: nativeDesktop || android && !!playback.sourceScriptsSupported }));
  /** Opens a section from the list. A setting found by the search is shown and marked for a moment. */
  function openSettingsSection(section: SettingsSectionId, found?: SettingsEntry, keyboard = false) {
    navigate("settings", { settingsPage: section });
    void tick().then(() => { if (found) revealSetting(section, russian ? found.ru : found.en); if (keyboard) focusSettingsSection(section); });
  }  /** Back from a section goes to the list, and from the log or site scripts to More. */
  function closeSettingsSection(keyboard = false) {
    const closed = settingsShown, parent = settingsParent(closed);
    const previous = navigationHistory.at(-1);
    if (previous?.panel === "settings" && previous.settingsPage === parent) goBack(); else navigate("settings", { settingsPage: parent });
    if (keyboard) void tick().then(() => focusSettingsRow(closed));
  }
  // MainActivity asks here first and leaves the application only on false.
  onMount(() => { window.shravanamBack = systemBack; return () => { delete window.shravanamBack; }; });
  let addingBookmark = $state(false);
  let bookmarkError = $state("");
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
  // The status check runs only on the Player page.
  let recordingStatus = $state<RecordingStatus>();
  let savedItemsPanel = $state<{ shareRecording: (mediaId: string) => Promise<void> }>();
  let playlistsPanel = $state<SourceFeedsPanel>(), authorsPanel = $state<AuthorsPanel>();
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
  const savedLibrary = $derived(nativeLibrary?.library ?? null);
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
  const currentTitle = $derived(openingCard ? openingCard.title : currentRecord?.kind === "media" ? currentRecord.value.title : current?.name);
  const readerTargetId = $derived(readerMediaId ?? currentLibraryId);
  const readerTitle = $derived(savedLibrary?.records.find(record => record.kind === "media" && record.id === readerTargetId));
  const sourcesVisible = $derived((nativeDesktop && !androidDownloadsPreview && panel === "saved" && savedView === "downloads") || ((nativeDesktop || android && playback.sourceScriptsSupported) && panel === "settings" && settingsPage === "scripts"));
  /** Fixed speeds, the current own speed when it is not one of them, and "Custom" at the end, which opens a number field. */
  /** The host speed in the steps of the application, so an Android float 0.8 is the 0.8 entry of the list. */
  const speed = $derived(playbackSpeed(playback.speed));
  const speedOptions = $derived([...new Set([...speedSteps, speed])].sort((first, second) => first - second).map(speed => ({ value: String(speed), label: `${speed}×` })).concat({ value: "custom", label: "…" }));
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
  let largePlayerCover = $state<{ mediaId: string; quality: string; dataUrl: string } | null>(null);
  // At night without pictures (night-pictures.ts) the player has no cover, so it looks like its compact form, and no cover is loaded.
  const playerCover = $derived($picturesOff ? undefined : openingCard ? openingCard.cover : libraryPending ? startupCover ?? undefined : largePlayerCover && largePlayerCover.mediaId === currentLibraryId && largePlayerCover.quality === playback.coverQuality ? largePlayerCover.dataUrl : resolvedCover);
  const coverPending = $derived(!$picturesOff && !openingCard && libraryPending && startupCover === undefined);
  $effect(() => { if (android && current && !libraryPending) writeCachedCover(localStorage, playback.currentId, resolvedCover); });
  const inlineVideo = $derived(!openingCard && !nativePlayer && current?.kind === "video");
  let failedCover = $state<string>();
  /** With a cover, the editor button moves onto its corner. */
  let coverFills = $state(true);
  const currentSleep = $derived(playback.sleep?.mediaId === (android ? playback.currentId : playback.libraryMediaId) ? playback.sleep : undefined);
  /** Names can change in the edit mode also without sleep timer history: library bookmarks and A-B segments have names too. */
  const nameCurrentMarkers = $derived.by(() => {
    const mediaId = currentSleep?.mediaId, libraryMediaId = currentLibraryId;
    return mediaId || libraryMediaId ? (markers: SleepTimelineMarker[], label: string) => markAction(0, () => nameMarkers(markers, label, mediaId, libraryMediaId), "name:" + (markers[0]?.id ?? "")) : undefined;
  });
  /**
   * One action of the person on the marks of the current recording becomes one step of the history of the recording (src/recording-history.ts). Sleep timer marks are not library records: the actions add their own Undo and Redo parts to the open group.
   * A removal without the pencil shows "Deleted: N · Undo" (owner choice of 2026-12-29).
   */
  let markGroup: { undo: (() => unknown)[]; redo: (() => unknown)[] } | null = null;
  async function markAction(count: number, run: () => Promise<unknown>, key = "") {
    const mediaId = currentLibraryId;
    if (!mediaId) { await run(); return; }
    const group = markGroup = { undo: [] as (() => unknown)[], redo: [] as (() => unknown)[] };
    try {
      const step = await captureRecords({ mediaId, tab: "marks", key, records: () => nativeLibrary?.library.records ?? [], apply: action => libraryCommand(action), extra: () => group.undo.length > 0,
        undo: async () => { for (const part of [...group.undo].reverse()) await part(); }, redo: async () => { for (const part of group.redo) await part(); } }, run);
      if (count && !detailsEditing) notifyRemoval(mediaId, step, count, russian, bannerSpace);
    } finally { if (markGroup === group) markGroup = null; }
  }
  const groupMarkers = (count: number, run: () => Promise<void>) => markAction(count, run);
  const renameCurrentChapter = $derived.by(() => {
    const mediaId = currentLibraryId;
    return mediaId ? (id: string, title: string) => markAction(0, async () => { const record = nativeLibrary?.library.records.find(item => item.kind === "chapter" && item.id === id); if (record?.kind === "chapter") await libraryCommand({ type: "save", kind: "chapter", id, value: { ...record.value, title } }); }, "chapter:" + id) : undefined;
  });
  const pasteCurrentMarkers = $derived.by(() => {
    const mediaId = currentLibraryId;
    return mediaId ? (markers: ClipboardMarker[]) => markAction(0, () => pasteMarkers(markers, mediaId)) : undefined;
  });
  const deleteCurrentMarkers = $derived.by(() => {
    const mediaId = currentSleep?.mediaId, libraryMediaId = currentLibraryId;
    // Library bookmarks and A-B segments can be removed also when the recording has no sleep timer history.
    return mediaId || libraryMediaId ? (markers: SleepTimelineMarker[]) => deleteMarkers(markers, mediaId ?? undefined, libraryMediaId) : undefined;
  });
  /** Removes chapters of the current recording by record id. The bookmarks in them stay; the removal mark keeps Auto search from adding them again (data/removed-chapters.ts). */
  const deleteCurrentChapters = $derived.by(() => {
    const mediaId = currentLibraryId;
    return mediaId ? async (ids: string[]) => { const own = new Set(currentChapters.map(chapter => chapter.id)); const targets = ids.filter(id => own.has(id)); for (let offset = 0; offset < targets.length; offset += 500) await libraryCommand({ type: "remove-bookmarks", ids: targets.slice(offset, offset + 500) }); } : undefined;
  });
  const returnTracker = createPlaybackReturn(localStorage);
  let returnPoints = $state.raw<readonly number[]>([]);
  const currentChapters = $derived((savedLibrary?.records ?? []).flatMap(record => record.kind === "chapter" && record.value.mediaId === currentLibraryId ? [{id: record.id, time: record.value.start, end: record.value.end, title: record.value.title}] : []).sort((left, right) => left.time - right.time));
  $effect(() => {
    const id = currentLibraryId ?? playback.currentId;
    returnTracker.sample(id && !playback.loading ? {id, time: playback.time, paused: playback.paused, speed: playback.effectiveSpeed ?? speed, now: performance.now()} : undefined, $returnPointMinutes);
    returnPoints = id ? returnTracker.recent(id) : [];
  });
  const bookmarkMarkers = $derived((nativeLibrary?.library.records ?? []).filter(record => record.kind === "bookmark" && record.value.mediaId === currentLibraryId).map(record => ({ id: `library-${record.id}`, kind: "bookmark", time: record.kind === "bookmark" ? record.value.time : 0, label: record.kind === "bookmark" ? record.value.label : "", createdAt: record.updatedAt }) as SleepTimelineMarker));
  /** Saved A-B segments of the current recording as timeline rows. */
  const segmentMarkers = $derived((nativeLibrary?.library.records ?? []).flatMap(record => record.kind === "segment" && record.value.mediaId === currentLibraryId ? [{ id: `library-${record.id}`, kind: "ab" as const, time: record.value.start, end: record.value.end, label: record.value.label, createdAt: record.updatedAt }] : []));
  const libraryMarkers = $derived([...bookmarkMarkers, ...segmentMarkers]);
  /** The tables keep tenths of a second, so two points are the same when their tenths are equal. */
  const samePoint = (left: number, right: number) => Math.round(left * 10) === Math.round(right * 10);
  /** The saved segment that the active A-B loop changes. A moved point changes the same record; turning the loop off keeps the record. */
  let segmentFollow: { mediaId: string; start: number; end: number } | null = null;
  let segmentSaving = false;
  /** A segment that the person removed while its loop still plays is not saved again until the loop changes. */
  let segmentRemoved: { mediaId: string; start: number; end: number } | null = null;
  let segmentError = $state("");
  $effect(() => {
    const loop = playback.abLoop, mediaId = currentLibraryId, records = nativeLibrary?.library.records;
    if (!loop || !mediaId || segmentFollow?.mediaId !== mediaId) segmentFollow = null;
    if (!loop || loop.end === undefined || !mediaId || !records || openingCard || !(nativeDesktop || (android && playback.librarySupported))) return;
    void saveSegment(mediaId, loop.start, loop.end, records);
  });
  /** Saves a complete A-B loop as a segment: an equal segment is not added again, and the followed one gets the new points. A point A without B is not saved. */
  async function saveSegment(mediaId: string, start: number, end: number, records: readonly LibraryRecord[]) {
    if (segmentSaving || segmentRemoved?.mediaId === mediaId && samePoint(segmentRemoved.start, start) && samePoint(segmentRemoved.end, end)) return;
    segmentRemoved = null;
    const segments = records.flatMap(record => record.kind === "segment" && record.value.mediaId === mediaId ? [record] : []), follow = segmentFollow;
    if (segments.some(record => samePoint(record.value.start, start) && samePoint(record.value.end, end))) { segmentFollow = { mediaId, start, end }; return; }
    const followed = follow ? segments.find(record => samePoint(record.value.start, follow.start) && samePoint(record.value.end, follow.end)) : undefined;
    segmentFollow = { mediaId, start, end }; segmentSaving = true; segmentError = "";
    try { await libraryCommand({ type: "save", kind: "segment", ...(followed ? { id: followed.id } : {}), value: { mediaId, start: Math.round(start * 10) / 10, end: Math.round(end * 10) / 10, label: followed?.value.label ?? "" } }, false); }
    catch (error) { recordLog("error", "segment.save", error); segmentFollow = follow; segmentError = text("Cannot save the A-B segment.", "Не удалось сохранить отрезок A-B."); }
    finally { segmentSaving = false; }
  }
  function retrySegment() {
    const loop = playback.abLoop, mediaId = currentLibraryId, records = nativeLibrary?.library.records;
    segmentError = "";
    if (loop?.end !== undefined && mediaId && records) void saveSegment(mediaId, loop.start, loop.end, records);
  }
  /** A press on a saved segment repeats it from its start. */
  function loopSegment(marker: SleepTimelineMarker) {
    if (!playback.currentId || marker.end === undefined) return;
    if (currentLibraryId) segmentFollow = { mediaId: currentLibraryId, start: marker.time, end: marker.end };
    void command({ type: "ab-loop-set", id: playback.currentId, start: marker.time, end: marker.end });
  }
  const playbackStatus = $derived(dragging ? text("Drop files here", "Отпустите файлы здесь") : openingCard ? current && !playback.paused ? text("Opening… The previous recording plays until then", "Открывается… Пока звучит прежняя запись") : text("Opening…", "Открывается…") : playback.loading || openingLink ? text("Opening media…", "Открытие медиа…") : playback.videoLoading ? text("Opening video…", "Подключение видео…") : libraryPending ? text("Loading recording data…", "Загрузка данных записи…") : materialsTarget === currentLibraryId && materialsLoading ? text("Loading materials…", "Загрузка материалов…") : current?.temporary ? text("Temporary file access", "Временный доступ к файлу") : "");
  const playbackBusy = $derived(!dragging && (!!openingCard || playback.loading || openingLink || !!playback.videoLoading || libraryPending || materialsTarget === currentLibraryId && materialsLoading));
  // After 8 seconds the status line says "Taking longer than usual" and offers what can be done: open again, go back to Listen, load the materials again. Without a network it says so, and the same action runs once by itself when the network returns.
  let longWait = $state(false), wasOnline = true;
  $effect(() => {
    if (!playbackBusy) { longWait = false; return; }
    const timer = setTimeout(() => longWait = true, longWaitMs);
    return () => clearTimeout(timer);
  });
  const waitAction = $derived.by(() => {
    if (!playbackBusy) return undefined;
    if (openingCard && openingMediaId) { const mediaId = openingMediaId; return { label: text("Retry", "Повторить"), run: () => openSaved(mediaId) }; }
    if (playback.loading && currentLibraryId) { const mediaId = currentLibraryId; return { label: text("Retry", "Повторить"), run: () => openSaved(mediaId) }; }
    if (playback.videoLoading) return { label: text("Cancel", "Отмена"), run: () => command({ type: "audio-only", value: true }) };
    if (materialsTarget === currentLibraryId && materialsLoading && currentLibraryId) { const mediaId = currentLibraryId; return { label: text("Retry", "Повторить"), run: () => loadMaterials(mediaId, primarySubtitleLanguage($subtitlePreferences)) }; }
    return undefined;
  });
  const statusNote = $derived(playbackBusy ? waitNote(longWait, online, russian) : "");
  // The Player status shows in the common banner on the Player page (the mini player shows it on other pages); Close hides this text until the status changes.
  let closedStatus = $state("");
  const shownStatus = $derived(panel === "player" && playbackStatus && playbackStatus !== closedStatus ? { text: playbackStatus, facts: statusNote, busy: playbackBusy, action: statusNote ? waitAction : undefined, close: () => { closedStatus = playbackStatus; } } : $statusMessage ? { text: $statusMessage.text, facts: "", busy: false, action: undefined, close: () => closeStatus($statusMessage?.id) } : null);
  $effect(() => { if (!playbackStatus) closedStatus = ""; });
  // Player shows the large cover of the cover cache of this device (src/cover-cache.ts) in place of a smaller automatic YouTube cover; the library keeps the 320 px one.
  // One try per recording, quality and run; an offline try with nothing in the cache is tried again on the next opening.
  const coverTried = new Set<string>();
  $effect(() => {
    const mediaId = currentLibraryId, quality = playback.coverQuality, url = currentSourceUrl, key = `${mediaId}:${quality}`;
    if ($picturesOff || !nativePlayer || !mediaId || !quality || quality === "normal" || !url || !/^https:\/\/www\.youtube\.com\/watch\?v=/.test(url) || coverTried.has(key)) return;
    const cover = untrack(() => savedLibrary)?.records.find((record): record is Extract<LibraryRecord, { kind: "image" }> => record.kind === "image" && record.value.targetId === mediaId && record.value.role === "cover");
    coverTried.add(key);
    void largeCover(cover?.value.dataUrl, quality, async () => (await requestLibrary({ type: "youtube-cover", mediaId }) as { thumbnail: string | null }).thumbnail).then(dataUrl => {
      if (dataUrl) largePlayerCover = { mediaId, quality, dataUrl };
      else if (!untrack(() => online)) coverTried.delete(key);
    });
  });
  $effect(() => {
    const returned = online && !wasOnline;
    wasOnline = online;
    if (returned && untrack(() => playbackBusy)) void untrack(() => waitAction)?.run();
  });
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
  // Android reads the page of a site recording to open it; its description and transcript go to the library one time.
  $effect(() => {
    const mediaId = currentLibraryId, library = nativeLibrary?.library;
    if (!android || !library || !mediaId || playback.loading || !playback.audioAuditionReady || materialAttempts.has(`site:${mediaId}`) || !shouldAutoLoadSiteMaterials(library, mediaId)) return;
    materialAttempts.add(`site:${mediaId}`);
    void requestLibrary({ type: "command", command: { type: "import-site", mediaId } }).then(() => refreshLibrary()).catch(problem => recordLog("error", "site.materials", problem));
  });
  const errorText = $derived.by(() => {
    const failure = interfaceError ?? playback.error ?? playback.videoError;
    if (!failure || failure.code === "library") return ""; // AppDataFolderSettings shows why the library did not open.
    if (failure.code === "audio-processing") return text("The player could not process the audio. Press Play to retry. If it fails again, open Settings → General → Playback diagnostics. Your link and saved position are kept.", "Плеер не смог обработать звук. Нажмите «Воспроизвести» ещё раз. Если ошибка повторяется, откройте «Настройки → Общие → Диагностика плеера». Ссылка и сохранённая позиция останутся.");
    if (failure.code === "offline") return text("Cannot open the offline file. Open Downloads and retry the download. The saved position is kept.", "Не удалось открыть офлайн-файл. Откройте «Загрузки» и скачайте его повторно. Сохранённая позиция останется.");
    const name = failure.name ? ` «${failure.name}»` : "";
    if (failure.code === "video" && android) return text("Cannot open video. Choose a video file or a recorded YouTube video, check the connection, and select Watch again. Audio playback continues.", "Не удалось открыть видео. Выберите видеофайл или записанный ролик YouTube, проверьте соединение и снова выберите «Смотреть». Звук продолжает идти.");
    if (failure.code === "video") return text("Cannot open video.", "Не удалось открыть видео.");
    if (failure.code === "youtube-link") return text(`Cannot open link${name}. Paste an HTTPS link to one YouTube video or one recording page, for example https://www.youtube.com/watch?v=dQw4w9WgXcQ or https://audioveda.ru/audios/1762.`, `Не удалось открыть ссылку${name}. Вставьте HTTPS-ссылку на один ролик YouTube или на страницу одной записи, например https://www.youtube.com/watch?v=dQw4w9WgXcQ или https://audioveda.ru/audios/1762.`);
    if (failure.code.startsWith("site-")) { const [english, russian] = siteMediaErrorText(failure.code.slice(5), `https://${failure.name ?? ""}/`).split(" / "); return text(english, russian ?? english); }
    if (failure.code === "stream-gap") return text("Playback stopped: the next part is not saved on this device, and there is no connection to its site. The position is kept. Check the internet and press Play.", "Воспроизведение остановилось: следующая часть не сохранена на устройстве, а связи с сайтом нет. Позиция сохранена. Проверьте интернет и нажмите «Воспроизвести».");
    if (failure.code === "browser-link") return text("The browser version opens only a direct link to an audio or video file, for example https://example.com/book.mp3. Open YouTube and site pages in the Shravanam application for a computer or Android.", "Версия в браузере открывает только прямую ссылку на аудио или видеофайл, например https://example.com/book.mp3. YouTube и страницы сайтов открывайте в приложении Shravanam для компьютера или Android.");
    if (failure.code === "browser-link-failed") return text(`Cannot play the link${name}. Check the internet and that the address opens in a new tab, then press Play. The position is kept.`, `Не удалось воспроизвести ссылку${name}. Проверьте интернет и открывается ли адрес в новой вкладке, затем нажмите «Воспроизвести». Позиция сохранена.`);
    if (failure.code === "browser-link-effects") return text(`Cannot play the link${name}: sound effects are on in this window, and its site does not allow them. Reload the page and open the link again.`, `Не удалось воспроизвести ссылку${name}: в этом окне включены эффекты звука, а сайт их не разрешает. Обновите страницу и откройте ссылку снова.`);
    if (failure.code === "missing-downloader") return text("Cannot open YouTube: yt-dlp was not found. Add a current yt-dlp executable to PATH, or update IINA in Applications, then open the link again.", "Не удалось открыть YouTube: yt-dlp не найден. Добавьте актуальный исполняемый файл yt-dlp в PATH или обновите IINA в папке «Программы», затем откройте ссылку снова.");
    if (failure.code === "youtube" && android) return text(`Cannot open YouTube${name}. Check the connection and that the video plays without signing in, then open the link again. If it still fails, update the Android app.`, `Не удалось открыть YouTube${name}. Проверьте соединение и доступность ролика без входа в аккаунт, затем откройте ссылку снова. Если ошибка остаётся, обновите Android-приложение.`);
    if (failure.code === "youtube") return text(`Cannot open YouTube${name}. Check the connection and that the video plays without signing in. Update yt-dlp (or IINA if using its copy) and ensure a supported JavaScript runtime, for example Deno, is installed, then open the link again.`, `Не удалось открыть YouTube${name}. Проверьте соединение и доступность ролика без входа в аккаунт. Обновите yt-dlp (или IINA, если используется его копия) и проверьте наличие поддерживаемой среды JavaScript, например Deno, затем откройте ссылку снова.`);
    if (failure.code === "youtube-network") return text(`Cannot open YouTube${name}: the phone could not reach YouTube (no internet or no DNS answer). Check that Wi-Fi or mobile data works, then open the link again.`, `Не удалось открыть YouTube${name}: телефон не достучался до YouTube (нет интернета или не отвечает DNS). Проверьте, что работает Wi-Fi или мобильный интернет, и откройте ссылку снова.`);
    if (failure.code === "youtube-refused") return text(`YouTube found the video${name} but refused to send its audio to this network (HTTP 403). Retry later or switch between Wi-Fi and mobile data.`, `YouTube нашёл ролик${name}, но не отдаёт его звук в эту сеть (HTTP 403). Повторите позже или переключитесь между Wi-Fi и мобильным интернетом.`);
    if (failure.code === "youtube-live") return text("Cannot open this live or upcoming stream yet. Open a recorded YouTube video instead.", "Прямой эфир или запланированная трансляция пока не поддерживается. Откройте записанный ролик YouTube.");
    if (failure.code === "format") return text(`Cannot open${name}. Choose a supported audio or video file, for example book.mp3 or chapter.m4b.`, `Не удалось открыть${name}. Выберите аудио или видео поддерживаемого формата, например book.mp3 или chapter.m4b.`);
    if (failure.code === "missing-player") return text("Cannot start playback: no supported player was found. Enter the full path to mpv in Settings, Playback, apply it, then press Play or open the file again.", "Не удалось начать воспроизведение: плеер не найден. Укажите полный путь к mpv в Настройках, «Воспроизведение», примените его и нажмите «Воспроизвести» или откройте файл снова.");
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
    void timed("player.add-files", () => browserPlayer!.addFiles(files)).catch(browserFailure).finally(finish);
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
          return timed(`player.${action.type}`, () => android ? androidPlayer.playbackCommand({ command: action }) : desktopPlayer()!.playbackCommand(action));
        }, applies, nativeDesktop && ["select", "recent", "open-youtube"].includes(action.type));
        return applies() && !playback.error;
      }
      if (!browserPlayer || !prepare()) return false;
      await timed(`player.${action.type}`, () => browserPlayer!.command(action));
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
    if (action.type === "seek") { seekTo(action.time, action.resume); return; }
    if ((action.type === "pause" || action.type === "toggle") && seekPreview) seekPreview.resume = false;
    const replacesMedia = action.type === "select" || action.type === "recent" || action.type === "open-youtube";
    const finish = replacesMedia ? beginMediaChange() : undefined;
    try { await sendPlayback(action); }
    finally { finish?.(); }
  }
  async function refreshLibrary() {
    const request = ++libraryRead;
    if (!nativePlayer) { const library = await (await browserLibrary()).snapshot(); if (request === libraryRead) nativeLibrary = { library, mediaId: currentLibraryId, recovery: null, playlistId: null }; return; }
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
    const revision = ++navigationRevision;
    const change = () => timed(`page.${next === "saved" ? savedView : next}`, async () => { panel = next; await tick(); if (revision === navigationRevision) window.scrollTo(0, scroll); });
    // Only the change between Player and another page with the mini player moves; other page changes stay immediate.
    if (playerShown && (panel === "player") !== (next === "player")) pageMotion(change); else void change();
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
  const bannerSpace = $derived((downloadProgress ? bannerHeight + 10 : 0) + (transcriptionHeight ? transcriptionHeight + (downloadProgress ? 6 : 10) : 0) + (shownStatus && statusHeight ? statusHeight + (downloadProgress || transcriptionHeight ? 6 : 10) : 0));
  // Local transcription is work of the application (src/transcription-work.ts): one poller and one banner, whatever page or popup is open.
  const { failure: transcriptionFailure, popups: transcriptionPopups } = transcriptionWork;
  const transcriptionAvailable = Boolean(window.shravanamDesktopHost || window.shravanamBunHost) || (Capacitor.getPlatform() === "android" && Capacitor.isPluginAvailable("ShravanamMediaTools"));
  onMount(() => transcriptionAvailable ? transcriptionWork.connect(command => requestLibrary({ type: "transcription", command }), () => refreshLibrary(), mediaId => ({ title: transcriptionTitle(mediaId), duration: libraryCards.get(mediaId)?.duration })) : undefined);
  /** The banner opens the Text tab of its recording: under the Player for the current one, on the recording page for another. A model download opens the current recording. */
  function openTranscriptionText(mediaId: string | null) {
    const target = mediaId ?? currentLibraryId;
    if (!target) { navigate("player"); return; }
    if (target === currentLibraryId && detailsMaterials) { selectDetailsTab("text"); navigate("player"); return; }
    openEditor(target, "text");
  }
  /** Open of a finished transcript: the current recording shows the new track under the Player, another recording opens it on its page. */
  function openTranscript(mediaId: string, recordId: string) {
    if (mediaId !== currentLibraryId || !detailsMaterials) { readSaved(mediaId, recordId); return; }
    selectDetailsTab("text"); navigate("player");
    void tick().then(() => detailsPanel?.openSubtitle(recordId));
  }
  const transcriptionTitle = (mediaId: string) => libraryCards.get(mediaId)?.title ?? recordingCardData(libraryCards, savedLibrary, { mediaId }).title;
  // All page tabs stay in one row: each one takes its size and a 2px gap between the two 26px side slots.
  // Page tabs are medium (26 px) and small (22 px) only when the row has no room for medium tabs.
  const navigationPixels = $derived(navigationWidth > 0 && Math.floor((navigationWidth - 50) / Math.max(1, pageSplit.tabs.length)) - 2 < 26 ? 22 : 26);
  const navigationSize = $derived(navigationPixels === 26 ? "medium" : "small");
  // The Read and Edit buttons move to the title row when the tabs leave no free place beside the menu.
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
  // Recording details under the Player controls (owner choice of 2026-12-28, option 3 "One page"): Markers (the markers list with its own filter), Text and About. The cover pencil turns the edit mode of these pages on and off.
  let detailsPanel = $state<LibraryPanel>();
  let detailsCounts = $state<Record<string, number | undefined>>({});
  let detailsMode = $state<"read" | "edit">("read");
  let detailsTab = $state<DetailsTab>();
  let dockHeight = $state(0), detailsBar = $state(0);
  /**
   * The compact player of a phone (owner request of 2026-12-29): when the cover has scrolled away, or a text field of the details has the keyboard, the sticky part keeps only a one-line title, a thin timeline with its times and the button row.
   * The dock really gets lower: the tabs and the content come up under it with the same motion, so no empty place stays under the buttons (owner note of 2026-12-30; an earlier bottom margin kept the full place and left a gap).
   * The scroll position does not change, because the page has no scroll anchoring here (`overflow-anchor: none`), so the change cannot switch back and forth. Without a cover (no cover, or pictures hidden at night) the player is full at the top and becomes compact after a short scroll.
   */
  let compactDock = $state(false);
  /** The scroll distance after which the player becomes compact: the cover, or a short scroll when there is no cover. */
  const compactLead = 32;
  function updateCompactDock() {
    if (panel !== "player" || stageMode !== "phone") { compactDock = false; return; }
    const lead = Math.max(compactLead, playerSection?.querySelector<HTMLElement>(".recording-art")?.offsetHeight ?? 0), scrolled = window.scrollY, room = document.documentElement.scrollHeight - innerHeight;
    const keyboard = !!window.visualViewport && window.visualViewport.height < innerHeight * 0.75 && !!document.activeElement?.closest(".player .details-body, .player .details");
    const next = keyboard || (compactDock ? scrolled > lead - 24 : room > lead + dockHeight / 2 + 16 && scrolled > lead + 8);
    if (next === compactDock) return;
    // The dock changes its height in the short motion, and its content fades in, so nothing jumps (owner note of 2026-12-30).
    const dock = playerSection?.querySelector<HTMLElement>(".player-dock"), from = dock?.offsetHeight ?? 0;
    void tick().then(() => { heightMotion(dock, from); appearAgain(dock, 0); });
    compactDock = next;
  }
  let playerSection = $state<HTMLElement>();
  // The Play and Pause icon of the round button grows in when it changes.
  let shownPaused: boolean | undefined;
  $effect(() => { const paused = playback.paused; untrack(() => { if (shownPaused !== undefined && shownPaused !== paused) popIcon(playerSection?.querySelector(".play-button svg")); shownPaused = paused; }); });
  $effect(() => { void panel; void stageMode; untrack(updateCompactDock); });
  $effect(() => {
    const viewport = window.visualViewport;
    addEventListener("scroll", updateCompactDock, { passive: true }); addEventListener("resize", updateCompactDock); viewport?.addEventListener("resize", updateCompactDock); addEventListener("focusin", updateCompactDock);
    return () => { removeEventListener("scroll", updateCompactDock); removeEventListener("resize", updateCompactDock); viewport?.removeEventListener("resize", updateCompactDock); removeEventListener("focusin", updateCompactDock); };
  });
  let detailsFor = "", detailsPressed = false;
  /** The materials of a recording can be edited: on the computer, in the browser version and in a current Android application. */
  const materialsEditable = $derived(!android || !!playback.librarySupported);
  // The library of the page is read when the page starts and when another recording opens.
  $effect(() => { if (!nativePlayer && ready) { void currentLibraryId; untrack(() => void refreshLibrary().catch(browserFailure)); } });
  const detailsMaterials = $derived(materialsEditable && !!nativeLibrary && !!currentLibraryId);
  const detailsOptions = $derived.by((): DetailsOption[] => {
    const list: DetailsOption[] = [], add = (value: DetailsTab, count: number | undefined, empty = !count) => list.push({ value, count, empty });
    // Only the signals of a sequence that ended with sleep are rows of the list (owner decision of 2026-12-28), so only they are counted.
    add("marks", currentChapters.length + libraryMarkers.length + (currentSleep?.timeline?.filter(marker => marker.kind !== "signal").length ?? 0) + confirmedSleepSignals(currentSleep?.timeline ?? []).size);
    if (detailsMaterials) { add("text", detailsCounts.subtitles ?? 0); add("about", undefined, false); add("note", undefined, !hasNote); add("fx", undefined, false); }
    return list;
  });
  // The last chosen tab opens for a recording, or the first tab with content when it is empty. Until the person presses a tab, the choice follows counts that arrive later.
  $effect(() => {
    const id = currentLibraryId ?? "", options = detailsOptions;
    untrack(() => {
      if (id !== detailsFor) { detailsFor = id; detailsPressed = false; }
      if (detailsPressed && options.some(option => option.value === detailsTab)) return;
      detailsTab = chooseDetailsTab($savedDetailsTab, options);
    });
  });
  function selectDetailsTab(tab: DetailsTab) { detailsPressed = true; detailsTab = tab; saveDetailsTab(tab); }
  // The kinds of the Marks page, chosen in the colored filter of the details row and kept on this device; an empty choice shows every kind.
  let markerFilter = $state<MarkerFilterKind[]>(readMarkerFilter());
  const detailsEditing = $derived(detailsMode === "edit" && !!detailsPanel);
  /** Ctrl+Z, Ctrl+Shift+Z and Ctrl+Y in the edit mode of the details, for the one history of the recording; the tab of the step opens. */
  function historyShortcut(event: KeyboardEvent) {
    if (panel === "player" && detailsEditing) historyKey(event, currentLibraryId, russian, selectDetailsTab);
    else if (panel === "editor" && readerMode === "edit") historyKey(event, readerTargetId, russian, tab => { recordingTab = tab; });
  }
  // Claim the keys before the Monaco editors take them for their own undo.
  $effect(() => { addEventListener("keydown", historyShortcut, { capture: true }); return () => removeEventListener("keydown", historyShortcut, { capture: true }); });
  /** The one note of the current recording has text (2026-12-28): its tab is not empty. */
  const hasNote = $derived((nativeLibrary?.library.records ?? []).some(record => record.kind === "note" && record.value.targetId === currentLibraryId && !!record.value.text.trim()));
  /** The cover pencil: the edit mode of the details pages, or the Editor page where this Player has no details. */
  function toggleDetailsEdit() { if (detailsPanel) detailsPanel.setEditing(detailsMode !== "edit"); else openEditor(); }
  /** The selected markers of the Player list and of the recording page: their bar replaces the details tabs. */
  let markerSelection = $state<{ count: number; removable: boolean } | null>(null), pageMarkSelection = $state<{ count: number } | null>(null);
  function openDetailsLink(url: string) { if (browserAvailable) void browseAddress(url); else window.open(url, "_blank", "noopener,noreferrer"); }
  /**
   * The recording page (owner choice of 2026-12-28, "the same page without the player"; it replaces the Editor page): the tabs Marks, Text, Description, Note and FX for a recording that does not play.
   * The current recording keeps playing in the mini player. The current recording itself opens its details under the Player instead. The internal page id stays "editor".
   */
  let recordingTab = $state<DetailsTab>("marks");
  let recordingCounts = $state<Record<string, number | undefined>>({});
  const recordingCard = $derived(readerTargetId ? recordingCardData(libraryCards, savedLibrary, { mediaId: readerTargetId }) : undefined);
  /** The listening ring around the round Play button of the recording page, as on the recording cards. */
  const recordingProgress = $derived(recordingCard ? listeningProgress(recordingCard, recordingCard.duration) : { state: "none" as const, share: 0 });
  const recordingOptions = $derived<DetailsOption[]>([{ value: "marks", count: (recordingCounts.chapters ?? 0) + (recordingCounts.bookmarks ?? 0), empty: !((recordingCounts.chapters ?? 0) + (recordingCounts.bookmarks ?? 0)) }, { value: "text", count: recordingCounts.subtitles ?? 0, empty: !recordingCounts.subtitles }, { value: "about", empty: false }, { value: "note", empty: recordingCounts.note === 0 }, { value: "fx", empty: false }]);
  function openEditor(mediaId?: string | null, tab?: DetailsTab) {
    if (!mediaId || openDetailsFor(mediaId)) { if (!mediaId) navigate("player"); return; }
    readerMediaId = mediaId; focusedRecordId = null; readerRequest++; if (tab) recordingTab = tab; navigate("editor");
  }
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
    current: mediaId => mediaId === currentLibraryId || mediaId === playback.currentId ? { paused: playback.paused, position: playback.time } : undefined,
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
  // A swipe down on the phone cover collapses the Player into the mini player (src/cover-swipe.ts). The whole Player page follows the finger as one layer (a transform of its section, owner request of 2026-12-29);
  // a release before the threshold, a cancelled touch or a second finger returns it. After a collapse the shift stays until the page is hidden, so the page motion starts from the place under the finger.
  let coverShift = $state(0), coverReturning = $state(false);
  $effect(() => { if (panel !== "player") untrack(() => { coverShift = 0; coverReturning = false; }); });
  /** On the header the gesture works only when the Player shows no cover (no cover, or pictures hidden at night). */
  function coverSwipeArea(node: HTMLElement, onlyWithoutCover = false) {
    let drag: { start: CoverSwipeStart; state: CoverSwipeState } | null = null;
    const start = (event: TouchEvent) => {
      const touch = event.touches[0];
      drag = !(onlyWithoutCover && playerSection?.querySelector(".recording-art")) && event.touches.length === 1 && touch && stageMode === "phone" && !(event.target instanceof Element && event.target.closest("button")) && coverSwipeCanStart({ x: touch.clientX }, innerWidth, window.scrollY) ? { start: { x: touch.clientX, y: touch.clientY, time: event.timeStamp }, state: "waiting" } : null;
    };
    const move = (event: TouchEvent) => {
      const touch = event.touches[0];
      if (!drag || !touch) return;
      if (event.touches.length > 1) { const dragged = drag.state === "dragging"; drag = null; if (dragged) { coverReturning = true; coverShift = 0; } return; }
      if (drag.state === "waiting") drag.state = coverSwipeDirection(drag.start, { x: touch.clientX, y: touch.clientY });
      if (drag.state !== "dragging") return;
      event.preventDefault();
      coverReturning = false; coverShift = coverSwipeOffset(drag.start, { y: touch.clientY }, node.offsetHeight);
    };
    const end = (event: TouchEvent) => {
      const current = drag, touch = event.changedTouches[0];
      drag = null;
      if (!current || current.state !== "dragging") return;
      if (event.type === "touchend" && touch && coverSwipeCollapses(current.start, { x: touch.clientX, y: touch.clientY, time: event.timeStamp }, node.offsetHeight)) { collapsePlayer(); return; }
      coverReturning = true; coverShift = 0;
    };
    node.addEventListener("touchstart", start, { passive: true });
    node.addEventListener("touchmove", move, { passive: false });
    node.addEventListener("touchend", end);
    node.addEventListener("touchcancel", end);
    return { destroy() { node.removeEventListener("touchstart", start); node.removeEventListener("touchmove", move); node.removeEventListener("touchend", end); node.removeEventListener("touchcancel", end); } };
  }
  /** The Player goes back to the page it came from, or to the Library; the mini player stays at the bottom. */
  function collapsePlayer() { if (navigationHistory.length) goBack(); else navigate("saved"); }
  function goBack() {
    const previous = navigationHistory.at(-1);
    if (!previous) return;
    navigationHistory = navigationHistory.slice(0, -1);
    savedView = previous.savedView;
    settingsPage = previous.settingsPage;
    showPanel(previous.panel, previous.scroll);
  }
  /** The Android system Back button (owner request of 2026-12-30): one press takes back one visible step. The order: the top popup or window, the queue, a selection, the edit mode, the search or the open author, then the page before. Without a page before it goes to the Library, and only the Library leaves the application. */
  function systemBack(): boolean {
    if (closeTopOverlay()) return true;
    if (queueOpen && !(panel === "player" && stageWide)) { closeQueue(); return true; }
    if ($recordingSelection.active) { clearRecordingSelection(); return true; }
    if (panel === "player" && markerSelection && detailsTab === "marks") { (markerEditor as unknown as { clearSelection: () => void }).clearSelection(); return true; }
    if (panel === "player" && detailsEditing) { toggleDetailsEdit(); return true; }
    if (panel === "editor" && pageMarkSelection && recordingTab === "marks") { libraryPanel?.clearRowSelection(); return true; }
    if (panel === "editor" && readerMode === "edit" && libraryPanel) { libraryPanel.setEditing(false); return true; }
    if (panel === "saved" && librarySearching) { libraryQuery = ""; librarySearching = false; return true; }
    if (panel === "saved" && savedView === "authors" && authorsPanel?.closeAuthor()) return true;
    if (navigationHistory.length) { goBack(); return true; }
    // After a start there is no page before. These steps add no history entry, so the next press goes on and does not return here.
    if (panel === "settings" && settingsPage) { settingsPage = settingsParent(settingsShown); showPanel("settings", 0); return true; }
    if (panel === "saved" && savedView === "materials") return false;
    savedView = "materials"; showPanel("saved", 0);
    return true;
  }
  function openNoticeSource(event: Event) {
    if (!(event.target instanceof HTMLElement)) return;
    const source = event.target.closest<HTMLElement>("[data-notice-page]");
    const section = event.target.closest<HTMLElement>("[data-notice-settings]");
    if (source?.dataset.noticePage) navigate(source.dataset.noticePage, {settingsPage: section?.dataset.noticeSettings});
  }
  function openPlayerSettings() { navigate("settings", {settingsPage:"playback"}); }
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
      const link = playback.items.some(item => item.id === mediaId) || playback.recent?.some(item => item.id === mediaId) ? undefined : recordingSourceUrl(mediaId);
      await command(link ? { type: "open-youtube", url: link } : { type: playback.items.some(item => item.id === mediaId) ? "select" : "recent", id: mediaId });
      if (playback.currentId === mediaId && time !== undefined) await sendPlayback({ type: "seek", time }, () => playback.currentId === mediaId);
    }
    navigate("player");
  }
  /** A search result opens its place: a playlist, the recording at the found time, or the found material in the recording details. */
  function openSearchResult(result: SearchResult) {
    if (result.playlistId) return openSavedPlaylist(result.playlistId);
    if (!result.mediaId) return;
    if (result.time !== undefined) return openSaved(result.mediaId, result.time);
    return readSaved(result.mediaId, result.recordId);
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
  function editSaved(mediaId: string) { if (openDetailsFor(mediaId)) { void tick().then(() => detailsPanel?.setEditing(true)); return; } readSaved(mediaId); readerMode = "edit"; }
  /** The current recording opens its materials in the Player details (option 3) and not in the Editor: the tab that holds the record. Other recordings keep the Editor page. */
  function openDetailsFor(mediaId: string, recordId?: string) {
    if (mediaId !== currentLibraryId || !detailsPanel || !detailsOptions.length) return false;
    const record = recordId ? nativeLibrary?.library.records.find(item => item.id === recordId) : undefined;
    const kind = record?.kind === "text" && (record.value.role === "subtitle" || record.value.role === "transcript") ? "subtitles" : record?.kind === "bookmark" || record?.kind === "chapter" ? "bookmarks" : record?.kind === "note" ? "note" : undefined;
    selectDetailsTab(detailsTabForView(kind));
    navigate("player");
    return true;
  }
  function shareSaved(mediaId: string) { return savedItemsPanel?.shareRecording(mediaId); }
  function readSaved(mediaId: string, recordId?: string) {
    if (openDetailsFor(mediaId, recordId)) return;
    const record = recordId ? savedLibrary?.records.find(item => item.id === recordId) : undefined;
    const kind = record?.kind === "text" && (record.value.role === "subtitle" || record.value.role === "transcript") ? "subtitles" : record?.kind === "bookmark" || record?.kind === "chapter" ? "bookmarks" : record ? "notes" : undefined;
    readerMediaId = mediaId; focusedRecordId = recordId ?? null; readerMode = "read"; readerRequest++; if (kind) recordingTab = detailsTabForView(kind); navigate("editor");
  }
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
  let subtitlesFailedFor = $state<string | null>(null);
  async function loadMaterials(mediaId: string, language: string, automatic = false) {
    const request = ++materialRequest;
    materialsTarget = mediaId;
    materialsLoading = true;
    materialsError = "";
    rememberMaterialAttempt(mediaId, language, materialStorage());
    try {
      const result = await requestLibrary({ type: "command", command: { type: "import-youtube", mediaId, language } }) as { materials?: { subtitles?: string } } | undefined;
      // Failed subtitles (for example HTTP 429) leave no materials marker, so the automatic import repeats later; until then the Text tab shows a short notice with Retry.
      if (request === materialRequest) subtitlesFailedFor = result?.materials?.subtitles === "failed" ? mediaId : subtitlesFailedFor === mediaId ? null : subtitlesFailedFor;
      await refreshLibrary();
    }
    catch (problem) { recordLog("error", "materials.acquire", problem); if (!automatic && request === materialRequest && mediaId === currentLibraryId) materialsError = text("Cannot update materials.", "Не удалось обновить материалы."); }
    finally { if (request === materialRequest) materialsLoading = false; }
  }
  async function sleepCommand(action: SleepCommand) {
    if (!nativePlayer) {
      await browserPlayer?.sleepCommand(action);
      // Settings show the failure beside the timer; the button in the player has no place for it.
      if (panel !== "settings" && playback.sleep?.error) libraryError = playback.sleep.error.split(" / ")[russian ? 1 : 0];
      return;
    }
    await updatePlayback(() => timed(`sleep.${action.type}`, () => android ? androidPlayer.sleepCommand({ command: action }) : desktopPlayer()!.sleepCommand(action)));
  }
  async function nameMarkers(markers: SleepTimelineMarker[], label: string, mediaId: string | null | undefined, libraryMediaId: string | null) {
    if (!mediaId && !libraryMediaId) return;
    const portable = (nativeLibrary?.library.records ?? []).filter(record => record.kind === "bookmark" && record.value.mediaId === libraryMediaId && markers.some(marker => marker.id === `library-${record.id}` || marker.kind === "bookmark" && !marker.id.startsWith("library-") && Math.abs(marker.time - record.value.time) < 0.1));
    const timerMarkers = mediaId ? markers.filter(marker => !marker.id.startsWith("library-")) : [];
    for (const marker of timerMarkers) await sleepCommand({ type: "marker-name", mediaId: mediaId!, id: marker.id, label });
    // Undo puts the earlier names of the sleep timer marks back; the library records come back through the history of the recording.
    if (timerMarkers.length && markGroup) { const sleepId = mediaId!; markGroup.undo.push(async () => { for (const marker of timerMarkers) await sleepCommand({ type: "marker-name", mediaId: sleepId, id: marker.id, label: marker.label ?? "" }); }); markGroup.redo.push(async () => { for (const marker of timerMarkers) await sleepCommand({ type: "marker-name", mediaId: sleepId, id: marker.id, label }); }); }
    for (const record of portable) if (record.kind === "bookmark") await libraryCommand({ type: "save", kind: "bookmark", id: record.id, value: { ...record.value, label } });
    for (const record of nativeLibrary?.library.records ?? []) if (record.kind === "segment" && markers.some(marker => marker.kind === "ab" && marker.id === `library-${record.id}`)) await libraryCommand({ type: "save", kind: "segment", id: record.id, value: { ...record.value, label } });
  }
  async function pasteMarkers(markers: ClipboardMarker[], mediaId: string) {
    if (!mediaId) return;
    const existing = (nativeLibrary?.library.records ?? []).filter(record => record.kind === "bookmark" && record.value.mediaId === mediaId);
    for (const marker of markers) {
      if (existing.some(record => record.kind === "bookmark" && Math.abs(record.value.time - marker.time) < 0.1 && record.value.label === marker.label)) continue;
      await libraryCommand({ type: "save", kind: "bookmark", value: { mediaId, time: marker.time, label: marker.label } });
    }
  }
  async function deleteMarkers(markers: SleepTimelineMarker[], mediaId: string | undefined, libraryMediaId: string | null) {
    if (!mediaId && !libraryMediaId) return;
    const bookmarks = markers.filter(marker => marker.kind === "bookmark");
    const portable = (nativeLibrary?.library.records ?? []).filter(record => record.kind === "bookmark" && record.value.mediaId === libraryMediaId && bookmarks.some(marker => marker.id === `library-${record.id}` || !marker.id.startsWith("library-") && Math.abs(marker.time - record.value.time) < 0.1 && (!record.value.label.trim() || record.value.label.trim() === marker.label?.trim())));
    const ids = markers.filter(marker => !marker.id.startsWith("library-")).map(marker => marker.id);
    if (mediaId) for (let offset = 0; offset < ids.length; offset += 500) await sleepCommand({ type: "markers-delete", mediaId, ids: ids.slice(offset, offset + 500) });
    // Undo gives the removed sleep timer marks back as they were (sleep command markers-restore).
    const timerMarkers = markers.filter(marker => !marker.id.startsWith("library-"));
    if (mediaId && timerMarkers.length && markGroup) {
      const sleepId = mediaId, saved = timerMarkers.map(marker => ({ ...marker }));
      markGroup.undo.push(async () => { for (let offset = 0; offset < saved.length; offset += 1000) await sleepCommand({ type: "markers-restore", mediaId: sleepId, markers: saved.slice(offset, offset + 1000) }); });
      markGroup.redo.push(async () => { for (let offset = 0; offset < saved.length; offset += 500) await sleepCommand({ type: "markers-delete", mediaId: sleepId, ids: saved.slice(offset, offset + 500).map(marker => marker.id) }); });
    }
    const segments = (nativeLibrary?.library.records ?? []).filter(record => record.kind === "segment" && markers.some(marker => marker.kind === "ab" && marker.id === `library-${record.id}`)), removed = [...portable, ...segments];
    const loop = playback.abLoop;
    if (loop?.end !== undefined && libraryMediaId) for (const record of segments) if (record.kind === "segment" && samePoint(record.value.start, loop.start) && samePoint(record.value.end, loop.end)) segmentRemoved = { mediaId: libraryMediaId, start: loop.start, end: loop.end };
    for (let offset = 0; offset < removed.length; offset += 500) await libraryCommand({ type: "remove-bookmarks", ids: removed.slice(offset, offset + 500).map(record => record.id) });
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
    try { await markAction(0, () => libraryCommand({ type: "save", kind: "bookmark", value: { mediaId, time, label: "" } })); }
    catch { bookmarkError = text("Cannot save the bookmark. Try again.", "Не удалось сохранить закладку. Повторите попытку."); }
    finally { addingBookmark = false; }
  }
  /** The browser version saves the edits in the library of the page. */
  async function browserLibraryCommand(action: LibraryCommand) {
    if (action.type === "play") { await openSaved(action.mediaId, action.time); return; }
    if (action.type !== "save" && action.type !== "save-marks" && action.type !== "remove-bookmarks") throw new Error("The browser version cannot do this. Open the recording in the Shravanam application for a computer or Android. / Версия в браузере этого не умеет. Откройте запись в приложении Shravanam для компьютера или Android.");
    if (action.type === "save" && action.kind === "audio-effects" && action.value.mediaId === currentLibraryId) await command({ type: "audio-effects", id: playback.currentId!, value: action.value.settings });
    else await (await browserLibrary()).saveRecords(action);
    if (action.type === "save" && action.kind === "bookmark" && action.value.mediaId === currentLibraryId) await browserPlayer?.sleepCommand({ type: "activity", kind: "bookmark", recordMarker: false });
    await refreshLibrary();
  }
  async function libraryCommand(action: LibraryCommand, reportError = true) {
    if (!nativePlayer) {
      try { await browserLibraryCommand(action); libraryError = ""; }
      catch (error) { if (reportError) libraryError = libraryFailure(error).split(" / ")[russian ? 1 : 0] ?? libraryFailure(error); throw error; }
      return;
    }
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
  /** Returns the failure text for the Add popup: the popup stays open with the link and the failure, and closes only after success. */
  async function openLink(): Promise<string> {
    if (openingLink || !link.trim()) return "";
    openingLink = true;
    try {
      if (feedsSupported && isCollectionLink(link)) {
        const problem = await playlistsPanel?.importLink(link.trim(), false, true) ?? "";
        if (problem) return problem;
        libraryAdding = false;
        navigate("saved", {savedView:"feeds"});
      } else {
        libraryAdding = false;
        navigate("player");
        await command({ type: "open-youtube", url: link.trim() });
      }
      return "";
    }
    finally { openingLink = false; }
  }
  /** Link from clipboard: a failed read or a text without a link opens the paste window, which keeps a failure of the opening too. */
  function clipboardLink() {
    return pasteFromClipboard({ title: ["Paste a link", "Вставить ссылку"], multiline: false, placeholder: ["https://youtu.be/…", "https://youtu.be/…"], apply: async copied => {
      const found = linkInText(copied);
      if (!found) return noLinkMessage;
      link = found;
      return await openLink();
    } });
  }
  async function importPlaylistLink(): Promise<string> {
    if (!feedsSupported || openingLink || !playlistLink.trim()) return "";
    openingLink = true;
    try {
      const problem = await playlistsPanel?.importLink(playlistLink, false, true) ?? "";
      if (!problem) libraryAdding = false;
      return problem;
    }
    finally { openingLink = false; }
  }
  function intakeActions() {
    return [{ label: text("Open files", "Открыть файлы"), path: iconPaths.folderOpen, run: () => { void openFiles(); } }, ...(linksAvailable ? [{ label: text("Link from clipboard", "Ссылка из буфера"), path: iconPaths.link, run: () => { void clipboardLink(); } }] : []), ...(desktop ? [{ label: text("Continue in tray", "Продолжить в трее"), path: iconPaths.minimize, run: backgroundWindow }] : [])];
  }
  /** The wide Player keeps Listen/Watch, the ways to open a recording and the editor in one "More" popup, as one flat list without submenus. */
  function moreActions() {
    // A phone has no room for the Browser button in the header, so the popup offers it.
    const browser = !stageWide && current && browserAvailable && currentSourceUrl ? [{ label: text("Open in Browser", "Открыть в браузере"), path: iconPaths.globe, disabled: !ready || browserOpening, run: () => browseAddress(currentSourceUrl) }] : [];
    const hidden = playerButtonIds.filter(id => buttonAvailable(id) && !shownButtons.has(id)).map(buttonAction);
    const intake = intakeActions().filter(action => action.path !== iconPaths.folderOpen);
    // Only actions that can run now (owner rule of 2026-12-29).
    return [...hidden, ...intake, ...browser].filter(action => !("disabled" in action && action.disabled));
  }
  let moreOpen = $state(false);
  const modeSupported = $derived((nativeDesktop || (android && playback.videoSupported)) && typeof playback.audioOnly === "boolean");
  function runMore(action: { run: () => unknown }) { moreOpen = false; action.run(); }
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
      catch (error) { if (active) { console.error(error); playback = { ...playback, error: { code: android ? "android-player" : error instanceof BunPlayerError ? error.code : nativeDesktop && error instanceof Error && error.message.includes(" / ") ? "library" : "player" } }; } }
      finally { polling = false; }
    };
    void poll();
    // A paused recording changes only by a command, which answers with the new state, or by a headset or notification button, so Android reads it every two seconds.
    let polledAt = 0;
    const interval = nativePlayer ? setInterval(() => { if (android && ready && playback.paused && !playback.loading && performance.now() - polledAt < 1900) return; polledAt = performance.now(); void poll(); }, 500) : undefined;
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

<nav data-ui-owner="Player" class="page-nav" bind:clientWidth={navigationWidth} bind:clientHeight={navigationHeight} aria-label={text("Pages", "Страницы")}><div class="nav-back"><UiButton size="medium" label={text("Back in app", "Назад по приложению")} path={iconPaths.back} variant="icon" disabled={!navigationHistory.length} onclick={goBack} /></div>
  <div class="nav-strip"><div class="nav-tabs">
  <UiSegmentedGroup label={text("Pages", "Страницы")} class="is-compact" hover="color">
    {#each pageSplit.tabs as page (page)}
      <UiSegmentedButton label={appPageLabel(page, russian)} text={appPageLabel(page, russian)} path={iconPaths[appPageIcons[page]]} active={currentPage === page} current="page" labelMode="icons" size={navigationSize} onclick={() => openPage(page)} />
    {/each}
  </UiSegmentedGroup>
  </div></div>
  <div class="nav-menu"><UiContextMenu bind:this={pageMenu} label={text("Menu", "Меню")} holdOnControls={false} actionsFor={pageMenuActions}><UiButton size="medium" label={text("Menu", "Меню")} path={iconPaths.menu} variant="icon" active={!!currentPage && pageSplit.menu.includes(currentPage)} aria-haspopup="menu" onclick={event => pageMenu?.openFromTrigger(event.currentTarget as HTMLElement, event.detail === 0)} /></UiContextMenu></div>
</nav>

<section data-ui-owner="Player" data-notice-page="player" bind:this={playerSection} class="player" class:dragging class:swipe-returning={coverReturning} class:compact-dock={compactDock} style:--dock-height={`${dockHeight}px`} hidden={panel !== "player"} aria-label={text("Player", "Плеер")} style:transform={coverShift ? `translateY(${coverShift}px)` : undefined} ontransitionend={event => { if (event.target === event.currentTarget) coverReturning = false; }}>
  <input bind:this={fileInput} type="file" accept={mediaAccept} multiple hidden onchange={() => { addFiles(Array.from(fileInput.files ?? [], file => ({ file }))); fileInput.value = ""; }} />

  <PlayerStage {russian} enabled={panel === "player" && !(nativePlayer && !ready && !playback.error && !interfaceError) && !(ready && !playerShown)} withCover={((!!playerCover && playerCover !== failedCover) || coverPending) && !inlineVideo} video={inlineVideo} bind:mode={stageMode} bind:short={stageShort} queue={queueSupported || playlistQueue ? dockedQueue : undefined}
    options={current ? detailsOptions : []} tab={detailsTab} ontab={selectDetailsTab} details={detailsMaterials ? detailsContent : undefined} menu={detailsMenuButton} selectionBar={markerSelection && detailsTab === "marks" ? markerSelectionBar : undefined} detailsTop={(navigationHeight || 40) + dockHeight} bind:barHeight={detailsBar}>
    {#if coverPending && !inlineVideo}
      <!-- A calm placeholder: the status line already shows the one spinner of the opening. -->
      <div class="recording-art is-pending" aria-hidden="true"></div>
    {:else if playerCover && playerCover !== failedCover && !inlineVideo}
      <!-- A wide picture (4:3 with bars inside, as YouTube previews have, or wider) fills the 16:9 frame; a square or tall cover is shown whole. The same rule applies while it loads and after. -->
      <div class="recording-art" class:fills={coverFills} use:coverSwipeArea><img src={playerCover} alt="" onload={event => { const image = event.currentTarget as HTMLImageElement; coverFills = image.naturalWidth >= image.naturalHeight * 1.3; }} onerror={event => failedCover = event.currentTarget.getAttribute("src") ?? undefined} /></div>
    {/if}
    {#if !nativePlayer}<video bind:this={mediaElement} class:audio-only={!inlineVideo} playsinline preload="metadata"><track kind="captions" /></video>{/if}
    <div class="listening">
  {#if nativePlayer && !ready && !playback.error && !interfaceError}
    <div class="player-loading"><UiLoading label={text("Loading player…", "Загрузка плеера…")} /><span aria-hidden="true">{text("Loading player…", "Загрузка плеера…")}</span></div>
  {:else if ready && !playerShown}
    <div class="player-intake">
      <UiButton size="medium" label={text("Open files", "Открыть файлы")} text={text("Open files", "Открыть файлы")} path={iconPaths.folderOpen} tone="primary" onclick={openFiles} />
      <UiButton size="medium" label={text("Choose from library", "Выбрать из библиотеки")} text={text("From library", "Из библиотеки")} path={iconPaths.library} onclick={() => navigate("saved")} />
      {#if queuedCount > 0}<UiButton size="large" label={text("Playback queue", "Очередь воспроизведения")} path={iconPaths.playlist} variant="icon" aria-expanded={queueOpen} onclick={openQueue} />{/if}
    </div>
  {:else}
  {#key current?.id}<PlaybackTimeline bind:this={markerEditor} time={openingCard ? 0 : displayedTime} previewing={seekPending} duration={openingCard ? openingCard.duration ?? 0 : playback.duration} navigationDisabled={!canSeek || !!openingCard} paused={playback.paused} timeline={openingCard ? [] : currentSleep?.timeline ?? []} bookmarks={openingCard ? [] : libraryMarkers} sleepMarker={openingCard ? undefined : currentSleep?.marker} chapters={openingCard ? [] : currentChapters} returnPoints={openingCard ? [] : returnPoints} abLoop={openingCard ? null : playback.abLoop} stickyTop={navigationHeight || 40} kinds={markerFilter.length ? markerFilter : undefined} onkinds={kinds => { markerFilter = saveMarkerFilter(kinds); }} editMode={detailsEditing} bind:selection={markerSelection} listTools={detailsEditing && detailsPanel ? markerEditTools : undefined} bind:dockHeight listOffset={stageMode === "phone" ? detailsBar : 0} compactStrip={compactDock} compact={controlsWidth > 0 && controlsWidth < 260} onseek={seekTo} onresume={time => seekTo(time, true)} onloop={loopSegment} onname={nameCurrentMarkers} onpaste={nativePlayer ? pasteCurrentMarkers : undefined} ondelete={deleteCurrentMarkers} ondeletechapters={deleteCurrentChapters} onchaptername={renameCurrentChapter} ongroup={groupMarkers} footer={controls}>
    {#snippet header()}
      <!-- Block E on every layout (owner choice of 2026-12-27): the title at the left with the album and the state under it, the tools at the right; the control capsules go under the timeline. A phone has no separate markup. -->
      <div class="player-header is-wide" bind:clientWidth={controlsWidth} use:coverSwipeArea={true}>
        <!-- The title row (owner note of 2026-12-29): the edit pencil at the right of the first title line; the compact player also shows the times here instead of beside its strip. -->
        <div class="title-row">{@render playerTitle(false)}{#if compactDock && playerShown}<span class="compact-time" class:seek-preview={seekPending}>{formatTime(displayedTime)}</span>{/if}{#if current && (!compactDock || detailsEditing)}<UiButton class="edit-toggle" size="medium" variant="icon" active={detailsEditing} label={detailsEditing ? text("Finish editing", "Закончить правку") : text("Edit the recording", "Править запись")} aria-pressed={detailsPanel ? detailsEditing : undefined} path={iconPaths.edit} disabled={!currentLibraryId} onclick={toggleDetailsEdit} />{/if}</div>
        <div class="player-meta-row"><div class="player-meta">{@render album()}{@render status()}</div>
        <div class="header-tools flat-tools">
          {@render downloadTool()}
          {#each titleButtons as id (id)}{@render playerButton(id, true, false)}{/each}
          {#if stageWide && current && browserAvailable && currentSourceUrl}<UiButton size="medium" label={text("Open in Browser", "Открыть в браузере")} variant="icon" filled path={iconPaths.globe} disabled={!ready || browserOpening} onclick={() => browseAddress(currentSourceUrl)} />{/if}
          <UiMiniPopup bind:open={moreOpen} label={text("More", "Ещё")} width={240} align="end" class="more-popup">
            {#snippet trigger(props)}<UiButton size="medium" class="more-trigger" label={text("More", "Ещё")} variant="icon" path={iconPaths.more} {...props} />{/snippet}
            {#if modeSupported}<div class="more-mode">{@render playModeSwitch(true)}</div>{/if}
            <div class="more-list" role="group" aria-label={text("More", "Ещё")}>{#each moreActions() as action (action.label)}<UiButton class="more-item" label={action.label} text={action.label} path={action.path} iconSize={20} variant="text" filled={false} disabled={"disabled" in action && !!action.disabled} onclick={() => runMore(action)} />{/each}</div>
          </UiMiniPopup>
        </div></div>
      </div>
    {/snippet}
  </PlaybackTimeline>{/key}
  {/if}
    </div>
  </PlayerStage>
  {#if errorText}<ErrorNotice message={errorText} action={{label: playerPathFailure ? text("Settings", "Настройки") : text("Retry", "Повторить"), run: repairPlayback}} />{/if}
  {#if bookmarkError}<ErrorNotice message={bookmarkError} action={{label: text("Retry", "Повторить"), run: addBookmark}} />{/if}
  {#if segmentError}<ErrorNotice message={segmentError} action={{label: text("Retry", "Повторить"), run: retrySegment}} />{/if}
  {#if playback.insecureSource}<ErrorNotice message={text("This recording plays without encryption (HTTP) because its site has no HTTPS.", "Запись идёт без шифрования (HTTP), потому что у сайта нет HTTPS.")} />{/if}
  {#if diagnosticsError}<ErrorNotice message={diagnosticsError} action={{label: text("Retry", "Повторить"), run: openDiagnostics}} />{/if}
  {#if backgroundError}<ErrorNotice message={backgroundError} action={{label: text("Retry", "Повторить"), run: backgroundWindow}} />{/if}
  {#if androidBrowserError}<ErrorNotice message={androidBrowserError} action={{label: text("Retry", "Повторить"), run: openSourceBrowser}} />{/if}
  {#if subtitlesFailedFor && subtitlesFailedFor === currentLibraryId && panel === "player" && detailsTab === "text" && !materialsLoading && !detailsCounts.subtitles}<ErrorNotice message={text("YouTube did not give the subtitles for now.", "YouTube временно не дал субтитры.")} action={{label: text("Retry", "Повторить"), run: () => currentLibraryId && loadMaterials(currentLibraryId, primarySubtitleLanguage($subtitlePreferences))}} />{/if}
  {#if materialsTarget === currentLibraryId && materialsError}<ErrorNotice message={materialsError} action={{label: text("Retry", "Повторить"), run: () => currentLibraryId && loadMaterials(currentLibraryId, primarySubtitleLanguage($subtitlePreferences))}} />{/if}
</section>

<section data-ui-owner="Player" class="workspace" class:editor-page={panel === "editor"} hidden={panel === "player"} aria-label={text("Library and tools", "Библиотека и инструменты")}>
  {#if panel === "editor"}<header class="recording-heading" bind:clientHeight={readerHeadingHeight}>
    <div class="recording-title"><span class="recording-cover" class:empty-cover={!recordingCard?.cover || $picturesOff}>{#if recordingCard?.cover && !$picturesOff}<img src={recordingCard.cover} alt="" />{/if}</span><span class="record-title" title={recordingCard?.title}>{recordingCard?.title ?? (readerTitle?.kind === "media" ? readerTitle.value.title : "")}</span>
      <!-- The same round Play button as on the recording cards and in the player, with its listening ring (owner request of 2026-12-29: no "Play" text). -->
      {#if nativeLibrary}<UiButton class="edit-toggle" size="medium" variant="icon" active={readerMode === "edit"} label={readerMode === "edit" ? text("Finish editing", "Закончить правку") : text("Edit the recording", "Править запись")} aria-pressed={readerMode === "edit"} path={iconPaths.edit} disabled={!readerTargetId} onclick={() => libraryPanel?.setEditing(readerMode !== "edit")} />{/if}
      <span class="recording-play">{#if recordingProgress.state !== "none"}<svg class="listening-ring" class:done={recordingProgress.state === "listened"} viewBox="0 0 24 24" aria-hidden="true"><circle class="ring-track" cx="12" cy="12" r="11" /><circle class="ring-share" cx="12" cy="12" r="11" pathLength="100" stroke-dasharray={`${recordingProgress.share * 100} 100`} /></svg>{/if}<UiButton label={text("Play this recording", "Играть эту запись")} variant="icon" shape="circle" tone="primary" size="large" path={iconPaths.play} disabled={!readerTargetId || !nativePlayer && !savedLibrary} onclick={() => { if (readerTargetId) void openSaved(readerTargetId); }} /></span></div>
    {#if nativeLibrary}<div class="details-head">{#if pageMarkSelection && recordingTab === "marks"}{@render selectionBar(pageMarkSelection.count, () => libraryPanel?.copySelectedRows(), () => libraryPanel?.deleteSelectedRows(), () => libraryPanel?.clearRowSelection())}{:else}<DetailsTabsBar {russian} options={recordingOptions} value={recordingTab} onchange={tab => { if (tab === recordingTab) return; recordingTab = tab; void tick().then(() => appearAgain(document.querySelector(".reader-content > div"))); }} />{/if}<span class="details-menu" hidden={!!pageMarkSelection && recordingTab === "marks"}><RecordingSearchButton library={savedLibrary} mediaId={readerTargetId} {russian} onopen={openSearchResult} /></span></div>{/if}
  </header>{/if}
  <div class="workspace-panel reader-content" data-notice-page="editor" hidden={panel !== "editor"}>
    {#if materialsEditable && nativeLibrary}<div hidden={!readerTargetId}>
      <LibraryPanel bind:this={libraryPanel} bind:selection={pageMarkSelection} embedded ownMarks ontab={tab => { recordingTab = tab; }} shownView={recordingTab === "marks" ? "marks" : detailsPanelViews[recordingTab]} bind:counts={recordingCounts} onopenlink={openDetailsLink} playbackState={{...playback, libraryMediaId: currentLibraryId ?? undefined, sleep: currentSleep}} onplaybackcommand={command} headingHeight={readerHeadingHeight} bottomOffset={(playerShown ? miniHeight : 0) + bannerSpace} active={panel === "editor"} bind:mode={readerMode} library={nativeLibrary.library} currentMediaId={readerTargetId} {focusedRecordId} focusRequest={readerRequest} onrefresh={refreshLibrary} time={readerTargetId === currentLibraryId ? playback.time : 0} seekTime={readerTargetId === currentLibraryId ? displayedTime : 0} seekPending={readerTargetId === currentLibraryId && seekPending} seekDisabled={readerTargetId === currentLibraryId ? !canSeek : libraryLoading || mediaChanges > 0} duration={readerTargetId === currentLibraryId ? playback.duration : recordingCard?.duration ?? 0} loading={libraryLoading || playback.loading} oncommand={libraryCommand} onseek={time => readerTargetId === currentLibraryId ? seekTo(time) : openSaved(readerTargetId!, time)} onplay={(mediaId, playlistId, time) => libraryCommand({ type: "play", mediaId, ...(playlistId ? { playlistId } : {}), ...(time === undefined ? {} : { time }) })} />
    </div>
    {/if}
    {#if !readerTargetId}<p class="empty-editor">{text("Open a recording or select a saved item.", "Откройте запись или выберите материал в сохранённом.")}</p>{/if}
  </div>
  <div class="workspace-panel" data-notice-page="search" hidden={panel !== "search"} style:--search-sticky-top={`calc(var(--app-safe-top) + ${navigationHeight}px)`}><SearchPanel library={savedLibrary} active={panel === "search"} {russian} onopen={openSearchResult} /></div>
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
  {:else if android && playback.downloadsSupported}<div class="workspace-panel" hidden={panel !== "saved" || savedView !== "downloads"}><AndroidDownloads bind:this={androidDownloadsPanel} onsettings={() => navigate("settings", {settingsPage:"storage"})} onplayplaylist={playSavedPlaylist} onopenplaylist={openSavedPlaylist} sort={librarySort} onqueue={queueSupported ? enqueue : undefined} onlibraryrefresh={playback.librarySupported ? refreshLibrary : undefined} cardView={libraryView} onread={readSaved} onedit={editSaved} onshare={shareSaved} library={savedLibrary} query={libraryQuery} playback={cardPlayback} onplaybackcommand={command} sourceUrl={playback.sourceUrl ?? ""} active={panel === "saved" && savedView === "downloads"} onplay={state => { playback = state; interfaceError = null; navigate("player"); }} /></div>{/if}
  {#if feedsSupported || savedLibrary?.records.some(record => record.kind === "playlist")}<div class="workspace-panel" hidden={panel !== "saved" || savedView !== "feeds"}><SourceFeedsPanel sort={librarySort} onopenlink={openDetailsLink} ontrash={trashRecording} cardView={libraryView} onread={readSaved} onedit={editSaved} onshare={shareSaved} query={libraryQuery} playback={cardPlayback} onplaybackcommand={command} bind:this={playlistsPanel} library={savedLibrary} active={panel === "saved" && savedView === "feeds"} {russian} supported={feedsSupported} playlistPlayback={nativeDesktop || playback.playlistQueueSupported} ondownloadplaylist={android && playback.backgroundWorkSupported ? queueAndroidPlaylist : undefined} ondownloadsqueued={() => downloadPanel?.refreshDownloads()} currentMediaId={currentLibraryId} oncommand={nativePlayer ? action => libraryCommand(action, false) : undefined} onrefresh={refreshLibrary} onqueue={queueSupported ? enqueue : undefined} onplay={(mediaId, playlistId, time) => nativePlayer ? libraryCommand({ type: "play", mediaId, ...(playlistId ? { playlistId } : {}), ...(time === undefined ? {} : { time }) }) : openSaved(mediaId, time)} /></div>{/if}
  <div class="workspace-panel" hidden={panel !== "saved" || savedView !== "authors"}><AuthorsPanel bind:this={authorsPanel} library={savedLibrary} {russian} query={libraryQuery} sort={librarySort} cardView={libraryView} playback={cardPlayback} onopen={mediaId => openSaved(mediaId)} onqueue={queueSupported ? enqueue : undefined} onread={readSaved} onedit={editSaved} onshare={shareSaved} /></div>
  <div class="workspace-panel" hidden={panel !== "saved" || savedView !== "trash"}>{#if savedLibrary}<TrashPanel bind:this={trashPanel} sort={librarySort} cardView={libraryView} onread={readSaved} onedit={editSaved} onshare={shareSaved} library={savedLibrary} query={libraryQuery} {russian} currentMediaId={currentLibraryId} files={downloadPanel?.trashedFiles()} onfiles={(action, ids) => downloadPanel!.changeFiles(action, ids)} onrestore={restoreRecording} onpurge={purgeRecordings} />{/if}</div>
  {#if panel === "saved" && savedView !== "trash"}
    <LibraryAddPopup label={savedView === "downloads" ? text("Download by link", "Скачать по ссылке") : savedView === "feeds" ? text("Add playlist", "Добавить плейлист") : text("Add to library", "Добавить в библиотеку")} bottomOffset={(playerShown ? miniHeight : 0) + bannerSpace} pending={openingLink} bind:open={libraryAdding}>
      {#if savedView === "downloads"}
        <DownloadIntake bind:url={() => downloadLink ?? (android ? link.trim() || playback.sourceUrl || "" : ""), value => downloadLink = value} {russian} disabled={!downloadPanel?.canDownload()} ondownload={(url, choice) => downloadPanel?.download(url, choice) ?? Promise.resolve(false)} onqueued={() => libraryAdding = false} />
      {:else if savedView === "feeds"}
        {#if feedsSupported}
          <LinkIntake bind:url={playlistLink} {russian} busy={openingLink} placeholder={text("Channel or playlist link", "Ссылка на канал или плейлист")} pasteText={text("Paste and add", "Вставить и добавить")}
            submitLabel={text("Import playlist", "Импортировать плейлист")} submitPath={mdiPlaylistPlus} busyLabel={text("Importing playlist…", "Импорт плейлиста…")} onsubmit={importPlaylistLink} />
        {/if}
        <UiButton size="medium" label={text("New playlist", "Новый плейлист")} text={text("New playlist", "Новый плейлист")} path={iconPaths.plus} disabled={!nativePlayer} onclick={() => { libraryAdding = false; void playlistsPanel?.openCreate(); }} />
      {:else}
        {#if linksAvailable}
          <LinkIntake bind:url={link} {russian} busy={openingLink} disabled={!ready || playback.loading} placeholder={nativePlayer ? text("Recording or playlist link", "Ссылка на запись или плейлист") : text("Audio or video file link", "Ссылка на аудио или видеофайл")} pasteText={text("Paste and open", "Вставить и открыть")}
            submitLabel={text("Open link", "Открыть ссылку")} busyLabel={text("Opening link…", "Открытие ссылки…")} onsubmit={openLink} />
        {/if}
        <UiButton size="medium" label={text("Open files", "Открыть файлы")} text={text("Open files", "Открыть файлы")} disabled={!ready} path={iconPaths.folderOpen} onclick={() => { libraryAdding = false; void openFiles(); }} />
      {/if}
    </LibraryAddPopup>
  {/if}
  <SettingsLayout {russian} hidden={panel !== "settings"} wide={settingsWide} shown={settingsShown} summaries={settingsSummaries} places={settingsPlaces} stickyTop={`calc(var(--app-safe-top) + ${navigationHeight}px)`} bind:width={settingsWidth} bind:query={settingsQuery} onopen={openSettingsSection} onclose={closeSettingsSection}>
    <div class="settings-section" data-settings-section="view" data-notice-settings="view" hidden={settingsShown !== "view"}>
    <AppearanceSettings {russian} separateViews={separateLibraryViews} onseparateviews={setSeparateLibraryViews} />
    </div>
    <div class="settings-section" data-settings-section="playback" data-notice-settings="playback" hidden={settingsShown !== "playback"}>
    <SettingsGroup title={text("Seek steps", "Шаги перемотки")}>
    <div class="setting-row"><span>{text("Back", "Назад")}</span><UiNumberStepper label={String(text("Back, sec", "Назад, сек"))} value={(playback.backward)} min={1} max={600} step={1} field={{ required: true, onchange: event => { if (event.currentTarget.reportValidity()) void command({ type: "intervals", backward: Number(event.currentTarget.value), forward: playback.forward }); } }} suffix={text("sec", "сек")} /></div>
    <div class="setting-row"><span>{text("Forward", "Вперёд")}</span><UiNumberStepper label={String(text("Forward, sec", "Вперёд, сек"))} value={(playback.forward)} min={1} max={600} step={1} field={{ required: true, onchange: event => { if (event.currentTarget.reportValidity()) void command({ type: "intervals", backward: playback.backward, forward: Number(event.currentTarget.value) }); } }} suffix={text("sec", "сек")} /></div>
    </SettingsGroup>
    <SettingsGroup title={text("Queue and history", "Очередь и история")}>
    {#if typeof playback.preloadNext === "boolean"}<div class="setting-row natural"><span title={text("The next recording of the queue is prepared 3 minutes before the current one ends, so it starts without a wait", "Следующая запись очереди готовится за 3 минуты до конца текущей и включается без ожидания")}>{text("Preload the next recording", "Предзагрузка следующей записи")}</span><UiSwitch text="" label={text("Preload the next recording", "Предзагрузка следующей записи")} checked={playback.preloadNext} onchange={value => command({ type: "preload-next", value })} /></div>{/if}
    <div class="setting-row"><span>{text("Save a return point after continuous playback of", "Точка возврата после непрерывного прослушивания")}</span><UiNumberStepper label={text("Continuous playback before recording a return point", "Непрерывное воспроизведение до точки возврата")} value={$returnPointMinutes} min={1} max={10} step={1} suffix={text("min", "мин")} field={{ onchange: event => { if (event.currentTarget.reportValidity()) setReturnPointMinutes(Number(event.currentTarget.value)); } }} /></div>
    <div class="setting-row"><span>{text("Group timeline activity within", "Группировать активность на шкале за")}</span><UiNumberStepper label={text("Activity grouping window", "Интервал группировки активности")} value={$activityMergeSeconds} min={1} max={60} step={1} suffix={text("sec", "сек")} field={{ onchange: event => { if (event.currentTarget.reportValidity()) setActivityMergeSeconds(Number(event.currentTarget.value)); } }} /></div>
    </SettingsGroup>
    {#if nativeDesktop}
    <SettingsGroup title={text("Path to mpv", "Путь к mpv")}>
          <form class="path-controls" onsubmit={async event => { event.preventDefault(); savingMpvPath = true; try { await command({ type: "mpv-path", value: mpvPath }); } finally { savingMpvPath = false; } }}>
            <UiButton size="medium" label={String(text("Browse", "Обзор"))} type="button" class="action" disabled={!ready || playback.loading || savingMpvPath} onclick={browseMpv} path={iconPaths["folderOpen"]} variant="icon" />
            <div class="path-field" title={text("Empty: automatic search. Restart the player after changing the path.", "Пусто: автоматический поиск. После смены пути перезапустите плеер.")}><UiTextInput type="text" aria-label={text("Path to mpv", "Путь к mpv")} bind:value={mpvPath} maxlength={32768} placeholder={mpvExample} autocomplete="off" spellcheck="false" /></div>
            <BusyButton busy={savingMpvPath} label={text("Applying mpv path…", "Применение пути mpv…")}><UiButton size="medium" label={String(text("Apply", "Применить"))} type="submit" class="action" disabled={!ready || playback.loading || savingMpvPath} path={iconPaths["check"]} variant="icon" /></BusyButton>
          </form>
    </SettingsGroup>
    {/if}
    </div>
    <div class="settings-section" data-settings-section="controls" data-notice-settings="controls" hidden={settingsShown !== "controls"}>
    <CardSwipeSettings {russian} />
    {#if playback.notificationButtons}<NotificationButtonsSettings buttons={playback.notificationButtons} {russian} disabled={!ready} onsave={value => { void command({ type: "notification-buttons", value }); }} />{/if}
    {#if android}<YouTubeLinkSettings {russian} />{/if}
    {#if desktop}<AppLinkSettings {russian} />{/if}
    {#if playback.systemControls?.supported}
      <SystemControlsSettings state={playback.systemControls} {russian} onsave={async value => { await command({ type: "system-controls", value }); return playback.systemControls?.settings; }} />
    {/if}
    </div>
    <div class="settings-section" data-settings-section={settingsShown === "speech" ? "speech" : "sleep"} data-notice-settings={settingsShown === "speech" ? "speech" : "sleep"} hidden={settingsShown !== "sleep" && settingsShown !== "speech"}>{#if playback.sleep}<SleepPanel view={settingsShown === "speech" ? "speech" : "timer"} state={playback.sleep} oncommand={sleepCommand} onseek={canSeek && playback.sleep.marker?.mediaId === (android ? current?.id : playback.libraryMediaId) ? seekTo : undefined} />{:else}<p class="hint">{text("The sleep timer and spoken time work in the Android and desktop player, and in Chrome or Edge on a computer. This browser does not tell the page when the screen is locked.", "Таймер сна и озвучивание времени работают в Android-приложении, в плеере компьютера и в Chrome или Edge на компьютере. Этот браузер не сообщает странице о блокировке экрана.")}</p>{/if}</div>
    <div class="settings-section" data-settings-section="notifications" data-notice-settings="notifications" hidden={settingsShown !== "notifications"}>{#if playback.sleep}<NotificationSettings sleepState={playback.sleep} oncommand={sleepCommand} {russian} onvoiceSettings={() => navigate("settings", {settingsPage:"speech"})} />{:else}<p class="hint">{text("Sound alerts are available in the Android and desktop player.", "Звуковые оповещения доступны в Android-приложении и плеере компьютера.")}</p>{/if}</div>
    <div class="settings-section" data-settings-section="subtitles" data-notice-settings="subtitles" hidden={settingsShown !== "subtitles"}><SubtitlePreferences {russian} /><CommentSettings {russian} /></div>
    <div class="settings-section" data-settings-section="library" data-notice-settings="library" hidden={settingsShown !== "library"}>
    <DataFolderSettings connectionStatus={`${online ? text("Online", "В сети") : text("Offline", "Нет сети")} · ${connectionStatus}`} active={panel === "settings" && settingsShown === "library"} onrefresh={refreshLibrary} onsummary={value => { librarySummary = value; }} />
    {#if nativeLibrary && (nativeDesktop || android && playback.librarySupported)}<ConflictReview library={nativeLibrary.library} {russian} onresolve={async (id, index, expected) => { await requestLibrary({ type: "resolve-conflict", id, index, expected }); await refreshLibrary(); }} />{/if}
    </div>
    <div class="settings-section" data-settings-section="backups" data-notice-settings="backups" hidden={settingsShown !== "backups"}>
    {#if (nativeDesktop || (android && playback.librarySupported)) && nativeLibrary}<NativeLibraryTools state={nativeLibrary} onrefresh={refreshLibrary} onsummary={value => { backupSummary = value; }} />{/if}
    {#if !nativeDesktop && !Capacitor.isNativePlatform()}<LibraryTools enabled={ready} beforeExport={async () => { await browserPlayer?.flush(); }} beforeChange={stopBrowser} afterChange={startBrowser} />{/if}
    </div>
    <div class="settings-section" data-settings-section="storage" data-notice-settings="storage" hidden={settingsShown !== "storage"}>
    <StorageUsageSettings active={panel === "settings" && settingsShown === "storage"} {russian} library={savedLibrary} />
    <StorageSettings {playback} {russian} {command} />
    {#if android && playback.downloadsSupported}<DownloadSettings active={panel === "settings" && settingsShown === "storage"} {russian} />{/if}
    <AppDataFolderSettings active={panel === "settings" && settingsShown === "storage"} />
    </div>
    <div class="settings-section" data-settings-section="more" data-notice-settings="more" hidden={settingsShown !== "more"}>
    <MoreSettings {russian} {android} diagnostics={!!playback.diagnosticsSupported} scripts={nativeDesktop || android && !!playback.sourceScriptsSupported} active={panel === "settings" && settingsShown === "more"} onopen={section => navigate("settings", { settingsPage: section })} ondiagnostics={openDiagnostics} />
    </div>
    <div class="settings-section" data-settings-section="logs" data-notice-settings="logs" hidden={settingsShown !== "logs"}><LogSettings bottomOffset={(playerShown ? miniHeight : 0) + bannerSpace} active={panel === "settings" && settingsShown === "logs"} /></div>
    <div class="settings-section" data-settings-section="timings" hidden={settingsShown !== "timings"}><TimingSettings {russian} active={panel === "settings" && settingsShown === "timings"} /></div>
  </SettingsLayout>
  {#if nativeDesktop || android && playback.sourceScriptsSupported}<div class="workspace-panel" class:source-panel={panel === "settings"} hidden={!sourcesVisible}><SourcesPanel bind:this={desktopDownloadsPanel} onplayplaylist={playSavedPlaylist} onopenplaylist={openSavedPlaylist} sort={librarySort} onqueue={queueSupported ? enqueue : undefined} onlibraryrefresh={refreshLibrary} cardView={libraryView} onread={readSaved} onedit={editSaved} onshare={shareSaved} query={libraryQuery} playback={cardPlayback} onplaybackcommand={command} library={savedLibrary} view={panel === "settings" ? "scripts" : "downloads"} active={sourcesVisible} /></div>{/if}
  {#if libraryError}<ErrorNotice message={libraryError} action={{label: text("Retry", "Повторить"), run: refreshLibrary}} />{/if}
  {#if androidBrowserError}<ErrorNotice message={androidBrowserError} action={{label: text("Retry", "Повторить"), run: openSourceBrowser}} />{/if}
</section>

<PasteDialog {russian} />
{#if browserHistoryError}
  <ErrorNotice message={browserHistoryError} action={{ label: text("Retry", "Повторить"), run: () => retryVisitUrl ? revisitBrowserMedia(retryVisitUrl) : refreshBrowserHistory() }} />
{/if}
{#if queueError}<ErrorNotice message={queueError.message} action={{ label: text("Retry", "Повторить"), run: async () => { if (queueError) await queueAction(queueError.action); } }} />{/if}
{#snippet dockedQueue()}{@render queueSheet(true)}{/snippet}
<!-- "Selected: N" with Copy, Delete and Clear in place of the details tabs (owner choice of 2026-12-29, menu 3). -->
{#snippet selectionBar(count: number, oncopy: () => void, ondelete: (() => void) | undefined, onclear: () => void)}<div class="selection-bar" role="toolbar" aria-label={text("Selected markers", "Выбранные метки")}><span class="selection-text" role="status">{text(`Selected: ${count}`, `Выбрано: ${count}`)}</span>{#if count}<UiButton size="medium" variant="icon" label={text("Copy", "Копировать")} path={iconPaths.copy} onclick={oncopy} />{#if ondelete}<UiButton size="medium" variant="icon" label={text("Delete", "Удалить")} path={iconPaths.delete} onclick={ondelete} />{/if}{/if}<UiButton size="medium" variant="icon" label={text("Clear selection", "Снять выбор")} path={iconPaths.close} onclick={onclear} /></div>{/snippet}
{#snippet markerSelectionBar()}{#if markerSelection}{@const timeline = markerEditor as unknown as { copySelected: () => void; deleteSelected: () => void; clearSelection: () => void }}{@render selectionBar(markerSelection.count, () => timeline.copySelected(), markerSelection.removable ? () => timeline.deleteSelected() : undefined, () => timeline.clearSelection())}{/if}{/snippet}
{#snippet markHistory()}<HistoryButtons mediaId={currentLibraryId} {russian} disabled={detailsPanel?.busyNow()} ontab={selectDetailsTab} />{/snippet}
<!-- The edit row of the Markers tab (owner choice of 2026-12-29, variant 1): it stands in place of the Select check and the filter. Chapter opens the name field of the new or existing chapter in this list. -->
{#snippet markerEditTools()}<ActionRow label={text("Marker actions", "Действия с метками")} items={detailsPanel?.markEditActions(id => markerEditor?.editChapter(id)) ?? []} disabled={detailsPanel?.busyNow()} end={markHistory} />{/snippet}
<!-- The tabs have no More menu (owner notes of 2026-12-29): the search stands at their right edge on every tab, and the actions of a tab are in its row above the content (ActionRow). -->
{#snippet detailsMenuButton()}<RecordingSearchButton library={savedLibrary} mediaId={currentLibraryId} {russian} onopen={openSearchResult} />{/snippet}
{#snippet detailsContent()}{#if nativeLibrary && currentLibraryId}
  <LibraryPanel bind:this={detailsPanel} embedded ontab={selectDetailsTab} bottomOffset={bannerSpace} shownView={detailsTab && detailsTab !== "marks" ? detailsPanelViews[detailsTab] : undefined} bind:counts={detailsCounts} onopenlink={openDetailsLink} playbackState={{...playback, libraryMediaId: currentLibraryId, sleep: currentSleep}} onplaybackcommand={command}
    active={panel === "player" && (detailsTab === "text" || detailsTab === "about" || detailsTab === "note" || detailsTab === "fx")} bind:mode={detailsMode} library={nativeLibrary.library} currentMediaId={currentLibraryId} onrefresh={refreshLibrary} time={playback.time} seekTime={displayedTime} {seekPending} seekDisabled={!canSeek}
    duration={playback.duration} loading={libraryLoading || playback.loading} oncommand={libraryCommand} onseek={time => seekTo(time)} onplay={(mediaId, playlistId, time) => libraryCommand({ type: "play", mediaId, ...(playlistId ? { playlistId } : {}), ...(time === undefined ? {} : { time }) })} />
{/if}{/snippet}
<!-- The control row (owner request of 2026-12-29): each side and Back, Play and Forward are a shared segment group, as in the style guide; the mini player shows the same buttons without groups. -->
{#snippet controls()}<div class="control-row" bind:clientWidth={rowWidth}>
  <div class="row-side start">{#if sideButtons.left.length}<UiSegmentedGroup class="player-side" label={text("Player buttons", "Кнопки плеера")} shape="pill" even hover="color" size="large">{#each sideButtons.left as id (id)}{@render playerButton(id, true, true)}{/each}</UiSegmentedGroup>{/if}</div>
  <UiSegmentedGroup class="transport" label={text("Playback", "Воспроизведение")} shape="pill" hover="color" size="large">
    <UiButton class="seek-button back" label={text(`Back ${playback.backward} seconds`, `Назад ${playback.backward} секунд`)} variant="icon" size="large" disabled={!canSeek || !!openingCard} onclick={() => seekBy(-playback.backward)}><SeekIcon seconds={playback.backward} size={compactDock ? 20 : 28} /></UiButton>
    <UiButton class="play-button" tone="primary" shape="circle" size={42} iconSize={20} label={playback.paused ? text("Play", "Воспроизвести") : text("Pause", "Пауза")} disabled={!current || playback.loading && !playback.opening && !openingCard} onclick={() => command({ type: "toggle" })} variant="icon" path={iconPaths[playback.paused ? "play" : "pause"]} />
    <UiButton class="seek-button forward" label={text(`Forward ${playback.forward} seconds`, `Вперёд ${playback.forward} секунд`)} variant="icon" size="large" disabled={!canSeek || !!openingCard} onclick={() => seekBy(playback.forward)}><SeekIcon seconds={playback.forward} forward size={compactDock ? 20 : 28} /></UiButton>
  </UiSegmentedGroup>
  <div class="row-side end">{#if sideButtons.right.length}<UiSegmentedGroup class="player-side" label={text("Player buttons", "Кнопки плеера")} shape="pill" even hover="color" size="large">{#each sideButtons.right as id (id)}{@render playerButton(id, true, true)}{/each}</UiSegmentedGroup>{/if}</div>
</div>{/snippet}
<!-- One button of the set in Settings, View, "Player buttons". inPlayer: the speed offers its own value, and only the Player has the custom speed popup. grouped: in a segment group the button has the segment surface; else it is flat and gets the accent fill only while it is on (shared toggle rule). -->
{#snippet playerButton(id: PlayerButtonId, inPlayer: boolean, grouped: boolean)}
  {#if id === "bookmark"}<UiButton label={text("Add bookmark", "Добавить закладку")} variant="icon" size="large" filled={grouped} path={iconPaths.bookmarkAdd} disabled={!currentLibraryId || !ready || !!openingCard || playback.loading || libraryLoading || addingBookmark} onclick={addBookmark} />
  {:else if id === "ab" || id === "repeat" || id === "shuffle"}<PlaybackModes only={[id]} filled={grouped} bare={grouped} {playback} {russian} disabled={!ready || !current} oncommand={command} />
  {:else if id === "speed"}
    {#if inPlayer && panel === "player"}<span class="speed-control" class:ui-segment-part={grouped} bind:this={customSpeedAnchor}><UiWheelButton class="is-inline" wheel label={text("Speed", "Скорость")} value={String(speed)} options={speedOptions} disabled={!current || coupledTape} onchange={value => { if (value === "custom") customSpeedOpen = true; else command({ type: "speed", value: Number(value) }); }} /></span>
    <UiMiniPopup bind:open={customSpeedOpen} anchorElement={customSpeedAnchor} label={text("Custom speed", "Своя скорость")} width={200} align="end" initialFocus="input">
      <UiNumberStepper label={text("Speed", "Скорость")} value={speed} min={0.25} max={3} step={0.05} largeStep={0.25} decimalPlaces={2} allowFractionalInput suffix="×" field={{ onchange: event => { if (event.currentTarget.reportValidity()) command({ type: "speed", value: Number(event.currentTarget.value) }); } }} />
    </UiMiniPopup>
    {:else}<span class="speed-control" class:ui-segment-part={grouped}><UiWheelButton class="is-inline" wheel label={text("Speed", "Скорость")} value={String(speed)} options={speedOptions.filter(option => option.value !== "custom")} disabled={!current || coupledTape} onchange={value => command({ type: "speed", value: Number(value) })} /></span>{/if}
  {:else if id === "queue"}<UiButton label={text("Playback queue", "Очередь воспроизведения")} path={iconPaths.playlist} variant="icon" filled={grouped || queuedCount > 0} size="large" active={queuedCount > 0} aria-expanded={queueOpen} onclick={openQueue} />
  {:else if id === "sleep"}<UiButton label={sleepOn ? text("Sleep timer: on", "Таймер сна: включён") : text("Sleep timer: off", "Таймер сна: выключен")} path={iconPaths.moon} variant="icon" filled={grouped || sleepOn} size="large" active={sleepOn} onclick={() => sleepCommand({ type: sleepOn ? "stop" : "start" })} />
  {:else}<UiButton label={text("Open files", "Открыть файлы")} path={iconPaths.folderOpen} variant="icon" filled={grouped} size="large" onclick={() => void openFiles()} />{/if}
{/snippet}
{#snippet playerTitle(withAlbum: boolean)}<h2 class:empty={!playerShown} title={currentTitle}>
  {currentTrackTitle ?? (nativeDesktop || android ? text("Open a file or a YouTube link", "Откройте файл или ссылку YouTube") : text("Open a file to start listening", "Откройте файл для воспроизведения"))}
  {#if withAlbum}{@render album()}{/if}
</h2>{/snippet}
{#snippet album()}{#if playerShown && playerPlaylist && playerPlaylistTitle !== currentTrackTitle}<small class="player-album"><UiButton variant="row" class="player-album-link" title={text("Open playlist", "Открыть плейлист")} onclick={() => openSavedPlaylist(playerPlaylist.id)}>{playerPlaylistTitle}</UiButton></small>
  {:else if playerShown && playerAlbum && playerAlbum !== currentTrackTitle}<small class="player-album">{playerAlbum}</small>{/if}{/snippet}
{#snippet status()}{#if current && !openingCard}<RecordingStatus bind:this={recordingStatus} library={savedLibrary} mediaId={currentLibraryId} size={playerCard?.size ?? (currentSourceUrl ? downloadPanel?.readyFacts(currentSourceUrl)?.bytes : undefined)} {playback} active={panel === "player"} platform={android ? "android" : nativeDesktop ? "desktop" : "browser"} {russian} onavailability={(state, url, items) => { downloadAvailability = state; currentDownloadUrl = url; currentDownloads = items; }} />{/if}{/snippet}
{#snippet downloadTool()}
  {#if current && nativePlayer && !openingCard}<PlayerDownload url={currentDownloadUrl} availability={downloadAvailability} downloads={currentDownloads} {russian} onqueued={() => { downloadAvailability = "pending"; recordingStatus?.refreshDownload(); void downloadPanel?.refreshDownloads(); }} />{/if}
{/snippet}
<!-- Listen/Watch. In the More popup it shows its labels and fills the width; a choice also closes the popup. -->
{#snippet playModeSwitch(inPopup: boolean)}<UiSegmentedGroup label={text("Playback mode", "Режим воспроизведения")} class={inPopup ? "more-mode-group" : "is-compact"} hover="color"><UiSegmentedButton label={text("Listen", "Слушать")} text={text("Listen", "Слушать")} size={inPopup ? "large" : navigationSize} fillWidth={inPopup} path={iconPaths.volume} labelMode={inPopup ? "all" : "icons"} active={playback.audioOnly} disabled={!ready || playback.loading} onclick={() => { moreOpen = false; command({ type: "audio-only", value: true }); }} /><UiSegmentedButton label={text("Watch", "Смотреть")} title={nativeDesktop && current?.kind === "video" && playback.videoWindowOpen === false ? text("Open video window", "Открыть окно видео") : undefined} text={text("Watch", "Смотреть")} size={inPopup ? "large" : navigationSize} fillWidth={inPopup} path={iconPaths.watch} labelMode={inPopup ? "all" : "icons"} active={!playback.audioOnly} disabled={!ready || playback.loading || (android && current?.kind !== "video")} onclick={() => { moreOpen = false; command({ type: "audio-only", value: false }); }} /></UiSegmentedGroup>{/snippet}
{#snippet miniLeft()}{#each miniSide.left as id (id)}{@render playerButton(id, false, false)}{/each}{/snippet}
{#snippet miniRight()}{#each miniSide.right as id (id)}{@render playerButton(id, false, false)}{/each}{/snippet}
{#snippet miniCompact()}{#each miniButtons.slice(-2) as id (id)}{@render playerButton(id, false, false)}{/each}{/snippet}
{#snippet shuffleAction()}<PlaybackModes only={["shuffle"]} {playback} {russian} disabled={!ready || !current} oncommand={command} />{/snippet}
{#if queueOpen && !(panel === "player" && stageWide)}{@render queueSheet(false)}{/if}
{#snippet queueSheet(docked: boolean)}
  <PlaybackQueueSheet {docked} actions={docked && !shuffleInRow ? shuffleAction : undefined} queue={playlistQueue} current={playerShown ? { title: currentTitle ?? current?.name ?? "", album: playerAlbum, cover: playerCover, video: openingCard ? openingCard.video : current?.kind === "video" } : undefined}
    paused={playback.paused} shuffled={playback.shuffle} {russian} editing={!!playback.playlistQueueEditingSupported} disabled={queueBusy || (libraryLoading || playback.loading) && !openingCard}
    hiddenIds={savedLibrary ? tombstonedRecordings(savedLibrary) : undefined}
    describe={queueRecording} onplay={playFromQueue}
    onedit={change => queueAction({ type: "queue-edit", ...change })} onclose={closeQueue} />
{/snippet}
{#if tabsDialogOpen}<PageTabsDialog {russian} available={pageAvailable} onclose={() => tabsDialogOpen = false} />{/if}
<SelectionBar {russian} library={savedLibrary} trash={panel === "saved" && savedView === "trash"} bottomOffset={(panel !== "player" && playerShown ? miniHeight + 4 : 0) + bannerSpace}
  onqueue={queueSupported ? mediaIds => enqueue(mediaIds, false) : undefined} ontrash={trashSelected} onauthor={setAuthors} onrestore={restoreSelected} onpurge={purgeSelected} />
<DownloadBanner progress={downloadProgress} bind:height={bannerHeight} bottomOffset={panel !== "player" && playerShown ? miniHeight + 4 : 0} {russian} onopen={() => navigate("saved", { savedView: "downloads" })} />
{#if transcriptionAvailable}<TranscriptionBanner {russian} titleOf={transcriptionTitle} bind:height={transcriptionHeight} bottomOffset={(panel !== "player" && playerShown ? miniHeight + 4 : 0) + (downloadProgress ? bannerHeight + 6 : 0)} onopen={openTranscriptionText} onopenrecord={openTranscript} onresume={android ? async () => { await resumeTranscriptionAudio(); await androidDownloadsPanel?.refreshDownloads(); } : undefined} onpause={android ? async () => { await pauseTranscriptionAudio(); await androidDownloadsPanel?.refreshDownloads(); } : undefined} />
  {#if !$transcriptionPopups}<ErrorNotice message={$transcriptionFailure.split(" / ")[russian ? 1 : 0] ?? $transcriptionFailure} />{/if}{/if}
{#if shownStatus}<StatusBanner text={shownStatus.text} facts={shownStatus.facts} busy={shownStatus.busy} action={shownStatus.action} closeLabel={text("Close", "Закрыть")} bind:height={statusHeight} bottomOffset={(panel !== "player" && playerShown ? miniHeight + 4 : 0) + (downloadProgress ? bannerHeight + 6 : 0) + (transcriptionHeight ? transcriptionHeight + 6 : 0)} onclose={shownStatus.close} />{/if}
<TrashUndo recording={lastTrashed} bottomOffset={(panel !== "player" && playerShown ? miniHeight + 4 : 0) + bannerSpace} {russian} onundo={restoreRecording} onclose={closeTrashUndo} />

{#if panel === "saved"}<div class="library-add-space" aria-hidden="true"></div>{/if}
<!-- The visible page ends above the bottom stack (mini player, banners, notices, selection bar; bottom-stack.ts): the backdrop hides and blocks the content under the stack and between its strips, and the space at the end lets the last row scroll fully above it. The document still scrolls, so a touch on the backdrop scrolls the page. -->
<div class="bottom-stack-space" aria-hidden="true"></div>
<div class="bottom-stack-backdrop" aria-hidden="true"></div>
{#if panel !== "player" && playerShown}
  {#if $miniPlayerLook === "compact"}<MiniPlayerCompact bind:height={miniHeight} {russian} {playback} title={currentTitle} trackTitle={currentTrackTitle ?? current?.name} hasRecording={!!current} opening={!!openingCard} status={playbackStatus} time={displayedTime} {seekPending}
    ontoggle={() => command({ type: "toggle" })} onopen={() => navigate("player")} buttons={miniCompact} />
  {:else}
  <MiniPlayer bind:height={miniHeight} bind:width={miniWidth} {russian} {playback} title={currentTitle} trackTitle={currentTrackTitle ?? current?.name} hasRecording={!!current} opening={!!openingCard} status={playbackStatus} {canSeek} time={displayedTime} {seekPending}
    onseek={seekBy} ontoggle={() => command({ type: "toggle" })} onopen={() => navigate("player")} left={miniLeft} right={miniRight} marks={openingCard ? [] : combineTimeline(currentSleep?.timeline ?? [], libraryMarkers)} chapters={openingCard ? [] : currentChapters} shown={markerFilter.length ? markerFilter : stripKindOrder} onseekto={time => seekTo(time)} />
  {/if}
{/if}
<style>
  .player, .workspace { padding: 0; }
  .player.dragging { background: var(--karatala-color-selection); }
  .player { container-type: inline-size; view-transition-name: player-sheet; }
  :global(.mini-player) { view-transition-name: player-sheet; }
  :global(::view-transition-group(player-sheet)), :global(::view-transition-old(root)), :global(::view-transition-new(root)) { animation-duration: 200ms; }
  .recording-art { min-width: 0; aspect-ratio: 16 / 9; overflow: hidden; background: var(--karatala-color-background); }
  .recording-art { position: relative; }
  .player.swipe-returning { transition: transform 180ms ease-out; }
  @media (prefers-reduced-motion: reduce) { .player.swipe-returning { transition: none; } }
  .recording-art img { display: block; width: 100%; height: 100%; object-fit: contain; }
  .recording-art.fills img { object-fit: cover; }
  .recording-art.is-pending { display: flex; align-items: center; justify-content: center; background: var(--karatala-color-background); }
  .player-loading { display: flex; align-items: center; justify-content: center; gap: var(--app-space-2); min-height: 160px; color: var(--karatala-color-muted); }
  .listening { min-width: 0; }
  .player-intake { display: flex; flex-wrap: wrap; justify-content: center; gap: var(--app-space-2); margin: var(--app-space-3) 0; }
  .player-header { display: grid; grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr); align-items: center; gap: var(--app-space-1) var(--app-space-2); }
  .player-header h2 { margin: 0; font-size: var(--ui-font-heading); line-height: 1.3; font-weight: 600; text-align: center; overflow-wrap: anywhere; }
  .player-header h2.empty { color: var(--karatala-color-muted); font-size: var(--ui-font-normal); font-weight: 400; }
  .player-album { display: block; margin-block-start: var(--app-space-half); color: var(--karatala-color-muted); font-size: var(--ui-font-small); font-weight: 400; }
  .player-album :global(.player-album-link) { display: inline-flex; max-width: 100%; text-align: start; text-decoration: underline dotted; text-underline-offset: 2px; }
  .player-album :global(.player-album-link:is(:hover:where([data-ui-hover="true"] *), :focus-visible)) { color: var(--karatala-color-text); text-decoration-style: solid; }
  video { display: block; width: 100%; max-height: min(60vh, 640px); background: var(--karatala-color-background); }
  video.audio-only { display: none; }
  @container (max-width: 540px) { .recording-art, video { width: calc(100% + 2 * var(--app-page-inset)); margin-inline: calc(-1 * var(--app-page-inset)); } }

  /* One control row under the timeline (owner choice of 2026-12-27, "all controls in one row"): side buttons at each edge and Back, round Play and Forward exactly in the middle. It never wraps; buttons that do not fit are in More. */
  .control-row { display: grid; grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr); align-items: center; gap: var(--app-space-1); margin-block-start: var(--app-space-2); }
  /* The groups are shared segment groups in the pill shape (owner request of 2026-12-29): the look of the earlier player groups, with the shared accent fill of an on button. Only the variables of the shape are set here. */
  /* The side groups are mirror images (owner note of 2026-12-29): equal 40 px cells without gaps, so an on button fills its cell up to the group edge. */
  .control-row :global(.player-side) { --ui-segment-pill-cell: 40px; --ui-segment-pill-height: calc(var(--karatala-control-large) + 4px); max-width: 100%; }
  .compact-dock .control-row :global(.player-side) { --ui-segment-pill-cell: 32px; --ui-segment-pill-height: calc(var(--karatala-control-medium) + 2px); }
  .control-row > :global(.transport) { --ui-segment-pill-padding: 2px 8px; --ui-segment-pill-gap: var(--app-space-1); --ui-segment-pill-surface: color-mix(in srgb, var(--karatala-color-accent) 45%, var(--karatala-color-background)); justify-self: center; }
  /* A seek button shows its step in seconds under the arrow, inside the button. The step number is inside the icon, so it keeps full strength to stay readable. */
  .control-row :global(.seek-button) { justify-content: center; padding: 0; }
  .control-row :global(.seek-button.ui-button.is-icon svg) { opacity: 1; }
  .row-side { display: flex; align-items: center; min-width: 0; }
  .row-side.end { justify-content: flex-end; }
  .header-tools :global(.play-modes) { gap: var(--app-space-half); }
  /* Flat buttons near the title: no surface at rest and icons at full strength. A button that is on keeps its accent fill from the shared toggle rule. */
  .flat-tools :global(.ui-button.is-icon:not(.is-primary, [aria-pressed="true"])) { background: transparent; box-shadow: none; color: var(--karatala-color-text); }
  .flat-tools :global(.ui-button.is-icon:not(.is-primary) svg) { opacity: 1; }
  .speed-control { --wheel-inline-radius: var(--karatala-radius-control, 5px); }
  .speed-control :global(.ui-button) { font-weight: 600; }
  /* One fixed width for every speed, also a custom one such as 1.25×, so the buttons beside it never move. */
  .speed-control :global(.ui-wheel-button.is-inline .ui-combo-trigger.ui-button.ui-combo-trigger) { box-sizing: border-box; width: 48px; min-width: 48px; justify-content: center; }
  @container (max-width: 210px) { .player-header, .control-row { gap: var(--app-space-half); } }
  /* Wide Player: the title starts at the left, with the album and the state under it; the tools stay at the top right. */
  .player-header.is-wide { display: flex; flex-direction: column; align-items: stretch; gap: var(--app-space-1); margin-block-end: var(--app-space-2); }
  /* Under the full-width title: the playlist, size and counts at the left, the flat buttons and More at the right. */
  /* The title takes the free width and wraps before the pencil; the pencil stays at the level of the first line. */
  .selection-bar { display: flex; flex: 1; align-items: center; gap: var(--app-space-1); min-width: 0; min-height: var(--karatala-control-medium); animation: app-appear var(--app-motion) var(--app-motion-ease); }
  .selection-text { flex: 1; min-width: 0; font-weight: 600; }
  .title-row { display: flex; align-items: flex-start; gap: var(--app-space-2); min-width: 0; }
  .title-row h2 { flex: 1; min-width: 0; }
  /* The edit pencil: a flat icon; while the edit mode is on it has the pressed surface, which only gets lighter on hover (hover rule). */
  .player-meta-row { display: flex; align-items: center; justify-content: space-between; gap: var(--app-space-2); min-width: 0; }
  /* The compact phone player: see compactDock. Only the title line, the thin timeline with its times and the buttons stay; the buttons take the normal size. */
  /* No scroll anchoring on the Player page: a change of the dock height moves the content under it and keeps the scroll position (see compactDock). */
  .player { overflow-anchor: none; }
  .compact-dock .player-meta-row { display: none; }
  .compact-dock .is-wide h2 { -webkit-line-clamp: 1; line-clamp: 1; }
  /* The times of the compact player: tabular digits that never shrink. */
  .compact-time { flex: none; align-self: center; color: var(--karatala-color-text); font-size: var(--ui-font-small); font-variant-numeric: tabular-nums; white-space: nowrap; }
  .compact-time.seek-preview { color: var(--karatala-color-focus); }
  .compact-dock .control-row { margin-block-start: var(--app-space-1); }
  .compact-dock .control-row :global(.ui-button.ui-size-large) { width: var(--karatala-control-medium) !important; min-width: var(--karatala-control-medium) !important; height: var(--karatala-control-medium) !important; min-height: var(--karatala-control-medium) !important; }
  .compact-dock .control-row :global(.play-button.ui-button) { width: var(--karatala-control-large) !important; min-width: var(--karatala-control-large) !important; height: var(--karatala-control-large) !important; min-height: var(--karatala-control-large) !important; }
  /* The title is always one standard size smaller and at most two lines (owner request of 2026-12-29); its tooltip has the full title. */
  .is-wide h2 { text-align: start; font-size: var(--ui-font-heading); font-weight: 600; line-height: 1.3; display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; line-clamp: 2; overflow: hidden; }
  .is-wide .player-meta { gap: var(--app-space-half) var(--app-space-2); }
  .player-meta { display: flex; flex-wrap: wrap; align-items: center; gap: var(--app-space-half) var(--app-space-2); min-width: 0; }
  .player-meta .player-album { margin: 0; }
  /* -4px puts the More icon at the content edge. -8px put the button box at the screen edge, and its 4px wider content made the page scroll on a phone (owner note of 2026-12-28). */
  .header-tools { display: flex; align-items: center; gap: var(--app-space-half); flex: none; margin-inline-end: -4px; }
  /* The More popup of the wide Player: Listen/Watch as the first row with labels, then one flat list of actions, 44 px each. */
  .more-mode { padding: var(--app-space-half) var(--app-space-half) var(--app-space-2); }
  .more-mode :global(.ui-segmented-group) { display: flex; width: 100%; }
  .more-mode :global(.ui-segmented-group .ui-button) { flex: 1 1 0 !important; width: auto !important; min-width: 0 !important; max-width: none !important; height: var(--karatala-control-large) !important; white-space: nowrap; writing-mode: horizontal-tb; }
  .more-list { display: flex; flex-direction: column; }
  .more-list :global(.more-item) { justify-content: flex-start; width: 100%; height: var(--karatala-row-double); padding: 0 var(--app-space-4) 0 var(--app-space-3); gap: var(--app-space-2); white-space: nowrap; }
  /* A touch screen keeps the usual touch size of the application buttons. */
  .nav-back { position: absolute; left: 0; top: 50%; transform: translateY(-50%); }
  .nav-menu { position: absolute; right: 0; top: 50%; transform: translateY(-50%); }
  /* Site scripts lives in its own panel; SettingsLayout gives it the same row layout as the Settings sections. */
  .source-panel :global(h3) { font-size: var(--ui-font-normal); font-weight: 600; color: var(--karatala-color-muted); }
  .path-controls { display: grid; grid-template-columns: auto minmax(0, 1fr) auto; align-items: center; gap: var(--app-space-2); }
  .path-controls .path-field { min-width: 0; }

  .workspace { margin-top: var(--app-space-2); }
  .workspace[hidden] { display: none; }
  .editor-page { display: flex; flex-direction: column; }
  /* One column that never grows wider than the page: a long title or the tabs must not widen the document (2026-12-29). */
  .recording-heading { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--app-space-2); margin-bottom: var(--app-space-2); }
  .recording-title { display: flex; align-items: center; gap: var(--app-space-2); min-width: 0; }
  /* The small cover of the recording page; without a picture a control surface holds its place. */
  .recording-cover { position: relative; display: block; width: 48px; height: 48px; overflow: hidden; border-radius: var(--karatala-radius-small, 6px); flex: none; }
  .recording-cover > img { width: 100%; height: 100%; object-fit: cover; }
  .recording-cover.empty-cover { background: var(--karatala-color-surface); }
  /* The ring of RecordingCard.svelte around the round Play button. */
  /* A More button without items is not shown, but keeps its place, so the search button beside it does not move (2026-12-29). */
  .recording-play { position: relative; display: inline-grid; place-items: center; flex: none; }
  .recording-play .listening-ring { position: absolute; inset: -3px; width: calc(100% + 6px); height: calc(100% + 6px); pointer-events: none; overflow: visible; }
  .recording-play .ring-track, .recording-play .ring-share { fill: none; stroke-width: 1.5; }
  .recording-play .ring-track { stroke: color-mix(in srgb, var(--karatala-color-neutral) 80%, var(--karatala-color-background)); }
  .recording-play .ring-share { stroke: var(--karatala-color-focus); stroke-linecap: round; transform: rotate(-90deg); transform-origin: 12px 12px; }
  .record-title { font-size: var(--ui-font-normal); font-weight: 600; min-width: 0; overflow-wrap: anywhere; flex: 1; }
  .recording-heading .details-head { display: flex; align-items: center; gap: var(--app-space-2); min-width: 0; }
  .recording-heading .details-menu { display: flex; flex: none; }
  /* The section caption and icons stay under the page tabs while the settings scroll, as the Library controls do. */
  .source-panel { margin-top: var(--app-space-2); max-width: 760px; }
  .reader-content { flex: 1; min-height: 0; }
  .empty-editor { margin: var(--app-space-3) 0; color: var(--karatala-color-muted); }
  .page-nav { display: flex; align-items: center; gap: var(--app-space-1); position: sticky; top: var(--app-safe-top); z-index: 25; width: 100%; max-width: 100%; margin-bottom: var(--app-space-2); padding: var(--app-space-1) var(--karatala-control-medium); }
  .page-nav::before { content: ""; position: absolute; inset-block: 0; left: calc(-1 * max(var(--app-page-inset), var(--app-safe-left))); right: calc(-1 * max(var(--app-page-inset), var(--app-safe-right))); z-index: -1; background: var(--karatala-color-background); pointer-events: none; }
  .nav-tabs { width: auto; }
  .nav-strip { width: fit-content; min-width: 0; max-width: 100%; margin: 0 auto; }
  .workspace-panel { min-width: 0; }
  .workspace-panel[data-notice-page="saved"]:not([hidden]) { display: contents; }
  .library-controls { position: sticky; top: var(--library-sticky-top); z-index: 23; display: flow-root; background: var(--karatala-color-background); padding-top: var(--app-space-1); }
  /* Room under the last card for the floating Add button (32 px) and its gap above the mini player, so it never covers content at the end of a list. */
  .library-add-space { height: calc(var(--karatala-control-large) + 3 * var(--app-space-2)); }
  .bottom-stack-space { height: calc(var(--app-bottom-stack, 0px) + var(--app-space-2)); transition: height var(--app-motion) var(--app-motion-ease); }
  /* Under the strips of the stack (z-index 23 and more) and over the page content; the background of the page, so nothing shows between the strips. */
  .bottom-stack-backdrop { position: fixed; z-index: 22; inset-inline: 0; bottom: 0; height: var(--app-bottom-stack, 0px); background: var(--karatala-color-background); transition: height var(--app-motion) var(--app-motion-ease); }
  .workspace-panel[hidden] { display: none; }
  .path-field { flex: 1; min-width: 180px; }
  .hint { margin: var(--app-space-2) 0 0; color: var(--karatala-color-muted); font-size: var(--ui-font-small); line-height: 1.45; }
  @media (max-width: 300px) { .page-nav { gap: 0; } }
</style>
