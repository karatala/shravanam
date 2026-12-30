<script lang="ts">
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
  import VolumeKeysSettings from "./VolumeKeysSettings.svelte";
  import LogSettings from "./LogSettings.svelte";
  import TimingSettings from "./TimingSettings.svelte";
  import UiNumberStepper from "@karatala/ui-rachana/UiNumberStepper.svelte";
  import UiSwitch from "@karatala/ui-rachana/UiSwitch.svelte";
  import UiTextInput from "@karatala/ui-rachana/UiTextInput.svelte";
  import BusyButton from "./BusyButton.svelte";
  import LibraryTools from "./LibraryTools.svelte";
  import NativeLibraryTools from "./NativeLibraryTools.svelte";
  import SleepPanel from "./SleepPanel.svelte";
  import NotificationSettings from "./NotificationSettings.svelte";
  import SettingsLayout from "./SettingsLayout.svelte";
  import MoreSettings from "./MoreSettings.svelte";
  import AppearanceSettings from "./AppearanceSettings.svelte";
  import SettingsGroup from "./SettingsGroup.svelte";
  import ConflictReview from "./ConflictReview.svelte";
  import SubtitlePreferences from "./SubtitlePreferences.svelte";
  import CommentSettings from "./CommentSettings.svelte";
  import UiButton from "@karatala/ui/UiButton.svelte";
  import { tick } from "svelte";
  import { Capacitor } from "@capacitor/core";
  import type { Library } from "./data/model";
  import type { NativeLibraryState } from "./library-client";
  import type { MediaItem, PlaybackCommand, PlaybackState } from "./playback";
  import type { SleepCommand } from "./sleep";
  import { cardSwipes } from "./card-swipes";
  import { iconPaths } from "./icon-paths";
  import { requestLibrary } from "./library-client";
  import { localization } from "./localization";
  import { mpvExample } from "./playback-error-text";
  import { focusSettingsRow, focusSettingsSection, revealSetting, settingsParent, settingsSection, type SettingsEntry, type SettingsPlace, type SettingsSectionId } from "./settings-sections";
  import { settingsSummaries as summarizeSettings } from "./settings-summary";
  import { automaticSubtitlePreferences, subtitlePreferences } from "./subtitle-preferences";
  import { activityMergeSeconds, setActivityMergeSeconds, returnPointMinutes, setReturnPointMinutes } from "./timeline-preferences";
  import { uiScale } from "./ui-scale";

  /** The Settings page: the list of sections and the rows of each section. The Player owns playback and the page history; it gives them here. */
  let { russian, active, settingsPage, previousPage, playback, ready, current, canSeek, desktop, nativeDesktop, android, nativeLibrary, savedLibrary, separateLibraryViews, connectionStatus, online, stickyTop, logOffset, command, sleepCommand, seekTo, onopen, onback, onseparateviews, onbrowsempv, ondiagnostics, refreshLibrary, flushBrowser, stopBrowser, startBrowser }: {
    russian: boolean; active: boolean;
    /** The open section, or "" for the list of sections. */
    settingsPage: string;
    /** The settings section of the page before, when that page was Settings too. */
    previousPage: string | undefined;
    playback: PlaybackState; ready: boolean; current: MediaItem | undefined; canSeek: boolean;
    desktop: boolean; nativeDesktop: boolean; android: boolean;
    nativeLibrary: NativeLibraryState | null; savedLibrary: Library | null; separateLibraryViews: boolean;
    connectionStatus: string; online: boolean; stickyTop: string; logOffset: number;
    command: (action: PlaybackCommand) => Promise<void>; sleepCommand: (action: SleepCommand) => Promise<void>; seekTo: (time: number) => void;
    onopen: (section: string) => void; onback: () => void; onseparateviews: (enabled: boolean) => void;
    /** Opens the file window of the computer; the chosen path, or nothing. */
    onbrowsempv: () => Promise<string | null | undefined>;
    ondiagnostics: () => Promise<void>; refreshLibrary: () => Promise<void>; flushBrowser: () => Promise<void>; stopBrowser: () => Promise<void>; startBrowser: () => Promise<void>;
  } = $props();
  const text = (english: string, translation: string) => russian ? translation : english;
  const savedMpvPath = $derived(playback.mpvPath ?? "");
  let mpvPath = $state("");
  let savingMpvPath = $state(false);
  $effect(() => { mpvPath = savedMpvPath; });
  let settingsWidth = $state(0);
  let settingsQuery = $state("");
  let librarySummary = $state(""), backupSummary = $state("");
  // Settings: a list of sections, and the open section beside it on a wide screen or instead of it on a narrow one.
  const settingsWide = $derived(settingsWidth >= 720);
  const settingsShown = $derived<SettingsSectionId | "">(settingsSection(settingsPage) || (settingsWide ? "view" : ""));
  const settingsPlaces = $derived(new Set<SettingsPlace>(["all", ...(nativeDesktop ? ["desktop", "native"] as const : []), ...(android ? ["android", "native"] as const : [])]));
  const settingsSummaries = $derived(summarizeSettings({ russian, playback, swipes: $cardSwipes, language: $localization.preference, scale: $uiScale, subtitles: $subtitlePreferences.preferred, automaticSubtitles: $automaticSubtitlePreferences, library: librarySummary, backups: backupSummary, scripts: nativeDesktop || android && !!playback.sourceScriptsSupported }));
  /** Opens a section from the list. A setting found by the search is shown and marked for a moment. */
  function openSettingsSection(section: SettingsSectionId, found?: SettingsEntry, keyboard = false) {
    onopen(section);
    void tick().then(() => { if (found) revealSetting(section, russian ? found.ru : found.en); if (keyboard) focusSettingsSection(section); });
  }
  /** Back from a section goes to the list, and from the log or site scripts to More. */
  function closeSettingsSection(keyboard = false) {
    const closed = settingsShown, parent = settingsParent(closed);
    if (previousPage === parent) onback(); else onopen(parent);
    if (keyboard) void tick().then(() => focusSettingsRow(closed));
  }
  async function browseMpv() {
    savingMpvPath = true;
    try { const path = await onbrowsempv(); if (path) mpvPath = path; }
    finally { savingMpvPath = false; }
  }
</script>

<SettingsLayout {russian} hidden={!active} wide={settingsWide} shown={settingsShown} summaries={settingsSummaries} places={settingsPlaces} {stickyTop} bind:width={settingsWidth} bind:query={settingsQuery} onopen={openSettingsSection} onclose={closeSettingsSection}>
  <div class="settings-section" data-settings-section="view" data-notice-settings="view" hidden={settingsShown !== "view"}>
  <AppearanceSettings {russian} separateViews={separateLibraryViews} {onseparateviews} />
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
  {#if playback.volumeKeys}<VolumeKeysSettings keys={playback.volumeKeys} {russian} disabled={!ready} onsave={value => { void command({ type: "volume-keys", value }); }} />{/if}
  {#if android}<YouTubeLinkSettings {russian} />{/if}
  {#if desktop}<AppLinkSettings {russian} />{/if}
  {#if playback.systemControls?.supported}
    <SystemControlsSettings state={playback.systemControls} {russian} onsave={async value => { await command({ type: "system-controls", value }); return playback.systemControls?.settings; }} />
  {/if}
  </div>
  <div class="settings-section" data-settings-section={settingsShown === "speech" ? "speech" : "sleep"} data-notice-settings={settingsShown === "speech" ? "speech" : "sleep"} hidden={settingsShown !== "sleep" && settingsShown !== "speech"}>{#if playback.sleep}<SleepPanel view={settingsShown === "speech" ? "speech" : "timer"} state={playback.sleep} oncommand={sleepCommand} onseek={canSeek && playback.sleep.marker?.mediaId === (android ? current?.id : playback.libraryMediaId) ? seekTo : undefined} />{:else}<p class="hint">{text("The sleep timer and spoken time work in the Android and desktop player, and in Chrome or Edge on a computer. This browser does not tell the page when the screen is locked.", "Таймер сна и озвучивание времени работают в Android-приложении, в плеере компьютера и в Chrome или Edge на компьютере. Этот браузер не сообщает странице о блокировке экрана.")}</p>{/if}</div>
  <div class="settings-section" data-settings-section="notifications" data-notice-settings="notifications" hidden={settingsShown !== "notifications"}>{#if playback.sleep}<NotificationSettings sleepState={playback.sleep} oncommand={sleepCommand} {russian} onvoiceSettings={() => onopen("speech")} />{:else}<p class="hint">{text("Sound alerts are available in the Android and desktop player.", "Звуковые оповещения доступны в Android-приложении и плеере компьютера.")}</p>{/if}</div>
  <div class="settings-section" data-settings-section="subtitles" data-notice-settings="subtitles" hidden={settingsShown !== "subtitles"}><SubtitlePreferences {russian} /><CommentSettings {russian} /></div>
  <div class="settings-section" data-settings-section="library" data-notice-settings="library" hidden={settingsShown !== "library"}>
  <DataFolderSettings connectionStatus={`${online ? text("Online", "В сети") : text("Offline", "Нет сети")} · ${connectionStatus}`} active={active && settingsShown === "library"} onrefresh={refreshLibrary} onsummary={value => { librarySummary = value; }} />
  {#if nativeLibrary && (nativeDesktop || android && playback.librarySupported)}<ConflictReview library={nativeLibrary.library} {russian} onresolve={async (id, index, expected) => { await requestLibrary({ type: "resolve-conflict", id, index, expected }); await refreshLibrary(); }} />{/if}
  </div>
  <div class="settings-section" data-settings-section="backups" data-notice-settings="backups" hidden={settingsShown !== "backups"}>
  {#if (nativeDesktop || (android && playback.librarySupported)) && nativeLibrary}<NativeLibraryTools state={nativeLibrary} onrefresh={refreshLibrary} onsummary={value => { backupSummary = value; }} />{/if}
  {#if !nativeDesktop && !Capacitor.isNativePlatform()}<LibraryTools enabled={ready} beforeExport={flushBrowser} beforeChange={stopBrowser} afterChange={startBrowser} />{/if}
  </div>
  <div class="settings-section" data-settings-section="storage" data-notice-settings="storage" hidden={settingsShown !== "storage"}>
  <StorageUsageSettings active={active && settingsShown === "storage"} {russian} library={savedLibrary} />
  <StorageSettings {playback} {russian} {command} />
  {#if android && playback.downloadsSupported}<DownloadSettings active={active && settingsShown === "storage"} {russian} />{/if}
  <AppDataFolderSettings active={active && settingsShown === "storage"} />
  </div>
  <div class="settings-section" data-settings-section="more" data-notice-settings="more" hidden={settingsShown !== "more"}>
  <MoreSettings {russian} {android} diagnostics={!!playback.diagnosticsSupported} scripts={nativeDesktop || android && !!playback.sourceScriptsSupported} active={active && settingsShown === "more"} {onopen} {ondiagnostics} />
  </div>
  <div class="settings-section" data-settings-section="logs" data-notice-settings="logs" hidden={settingsShown !== "logs"}><LogSettings bottomOffset={logOffset} active={active && settingsShown === "logs"} /></div>
  <div class="settings-section" data-settings-section="timings" hidden={settingsShown !== "timings"}><TimingSettings {russian} active={active && settingsShown === "timings"} /></div>
</SettingsLayout>

<style>
  .path-controls { display: grid; grid-template-columns: auto minmax(0, 1fr) auto; align-items: center; gap: var(--app-space-2); }
  .path-controls .path-field { min-width: 0; }
  .path-field { flex: 1; min-width: 180px; }
  .hint { margin: var(--app-space-2) 0 0; color: var(--karatala-color-muted); font-size: var(--ui-font-small); line-height: 1.45; }
</style>
