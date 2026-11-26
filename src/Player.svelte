<script lang="ts">
  import { onMount } from "svelte";
  import { Capacitor } from "@capacitor/core";
  import { androidPlayer } from "./android-player";
  import { createBrowserPlayer } from "./browser-player";
  import { formatTime, initialPlaybackState, mediaAccept, tapeCorrection, validPlaybackCommand, type PlaybackState, type PlaybackCommand, type PlaybackError } from "./playback";
  import { releasePointerFocus } from "@karatala/dom-input";
  import { DataError, type Library } from "./data/model";
  import { browserLibrary } from "./data/browser-store";
  import LibraryTools from "./LibraryTools.svelte";
  import { droppedBrowserFiles, pickBrowserFiles, type BrowserMediaFile } from "./browser-files";
  import { BunPlayerError, createBunPlayer } from "./bun-player";
  import LibraryPanel from "./LibraryPanel.svelte";
  import NativeLibraryTools from "./NativeLibraryTools.svelte";
  import { requestLibrary, libraryFailure, type NativeLibraryState } from "./library-client";
  import type { LibraryCommand } from "./library";
  import Icon from "./Icon.svelte";
  import SegmentedControl from "./SegmentedControl.svelte";
  import SleepPanel from "./SleepPanel.svelte";
  import PlaybackTimeline from "./PlaybackTimeline.svelte";
  import type { SleepCommand, SleepTimelineMarker } from "./sleep";
  import SourcesPanel from "./SourcesPanel.svelte";
  import AndroidDownloads from "./AndroidDownloads.svelte";
  import SavedItems from "./SavedItems.svelte";
  import SavedReader from "./SavedReader.svelte";
  import NotificationSettings from "./NotificationSettings.svelte";
  import { shouldAutoLoadYouTubeMaterials } from "./youtube-library";

  let { connectionStatus = "", online = true }: { connectionStatus?: string; online?: boolean } = $props();

  const russian = document.documentElement.lang === "ru";
  const text = (english: string, translation: string) => russian ? translation : english;
  const desktop = Boolean(window.shravanamDesktopHost);
  const bunPlayer = window.shravanamBunHost ? createBunPlayer(window.shravanamBunHost.token) : null;
  const nativeDesktop = desktop || Boolean(bunPlayer);
  const desktopPlayer = () => bunPlayer ?? window.shravanamDesktop;
  const android = Capacitor.isNativePlatform() && Capacitor.getPlatform() === "android";
  const nativePlayer = nativeDesktop || android;
  let playback: PlaybackState = $state(initialPlaybackState());
  let playbackRevision = 0;
  let playbackPending = 0;
  let playbackCommands: Promise<unknown> = Promise.resolve();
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
  let link = $state("");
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
  let panel = $state("player");
  let settingsPage = $state("notifications");
  let browserSaved = $state.raw<Library | null>(null);
  let readerMediaId = $state<string | null>(null);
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
  $effect(() => { if (playerPathFailure) { panel = "settings"; settingsPage = "player"; } });
  const current = $derived(playback.items.find(item => item.id === playback.currentId));
  const currentLibraryId = $derived(android ? shownLibraryTarget === playback.currentId ? nativeLibrary?.mediaId ?? null : null : nativeDesktop ? playback.libraryMediaId ?? null : playback.currentId);
  const savedLibrary = $derived(nativeLibrary?.library ?? browserSaved);
  const readerTargetId = $derived(readerMediaId ?? currentLibraryId);
  const readerTitle = $derived(savedLibrary?.records.find(record => record.kind === "media" && record.id === readerMediaId));
  const cover = $derived(nativeLibrary?.library.records.find(record => record.kind === "image" && record.value.targetId === currentLibraryId && record.value.role === "cover"));
  const currentSleep = $derived(playback.sleep?.mediaId === (android ? playback.currentId : playback.libraryMediaId) ? playback.sleep : undefined);
  const bookmarkMarkers = $derived((nativeLibrary?.library.records ?? []).filter(record => record.kind === "bookmark" && record.value.mediaId === currentLibraryId).map(record => ({ id: `library-${record.id}`, kind: "bookmark", time: record.kind === "bookmark" ? record.value.time : 0, label: record.kind === "bookmark" ? record.value.label : "", createdAt: record.updatedAt }) as SleepTimelineMarker));
  $effect(() => {
    const mediaId = currentLibraryId;
    const library = nativeLibrary?.library;
    const language = russian ? "ru" : "en";
    if (!nativePlayer || !library || !mediaId || playback.loading || !shouldAutoLoadYouTubeMaterials(library, mediaId, language)) return;
    const key = `${mediaId}:${language}`;
    if (materialAttempts.has(key)) return;
    materialAttempts.add(key);
    void loadMaterials(mediaId, language);
  });
  const errorText = $derived.by(() => {
    const failure = interfaceError ?? playback.error ?? playback.videoError;
    if (!failure) return "";
    if (failure.code === "offline") return text("Cannot open the offline file. Open Downloads and retry the download. The saved position is kept.", "Не удалось открыть офлайн-файл. Откройте «Загрузки» и скачайте его повторно. Сохранённая позиция останется.");
    const name = failure.name ? ` «${failure.name}»` : "";
    if (failure.code === "video" && android) return text("Cannot open video. Choose a video file or a recorded YouTube video, check the connection, and select Watch again. Audio playback continues.", "Не удалось открыть видео. Выберите видеофайл или записанный ролик YouTube, проверьте соединение и снова выберите «Смотреть». Звук продолжает идти.");
    if (failure.code === "video") return text("Cannot open video. Audio playback continues. Check the connection and yt-dlp, then select Listen and Watch to retry.", "Не удалось подключить видео. Звук продолжает воспроизводиться. Проверьте соединение и yt-dlp, затем переключите «Слушать» и «Смотреть» для повторной попытки.");
    if (failure.code === "youtube-link") return text(`Cannot open link${name}. Paste an HTTPS link to one YouTube video, for example https://www.youtube.com/watch?v=dQw4w9WgXcQ. Playlist-only links and other sites are not supported yet.`, `Не удалось открыть ссылку${name}. Вставьте HTTPS-ссылку на один ролик YouTube, например https://www.youtube.com/watch?v=dQw4w9WgXcQ. Ссылки только на плейлист и другие сайты пока не поддерживаются.`);
    if (failure.code === "missing-downloader") return text("Cannot open YouTube: yt-dlp was not found. Add a current yt-dlp executable to PATH, or update IINA in Applications, then open the link again.", "Не удалось открыть YouTube: yt-dlp не найден. Добавьте актуальный исполняемый файл yt-dlp в PATH или обновите IINA в папке «Программы», затем откройте ссылку снова.");
    if (failure.code === "youtube" && android) return text(`Cannot open YouTube${name}. Check the connection and that the video plays without signing in, then open the link again. If it still fails, update the Android app.`, `Не удалось открыть YouTube${name}. Проверьте соединение и доступность ролика без входа в аккаунт, затем откройте ссылку снова. Если ошибка остаётся, обновите Android-приложение.`);
    if (failure.code === "youtube") return text(`Cannot open YouTube${name}. Check the connection and that the video plays without signing in. Update yt-dlp (or IINA if using its copy) and ensure a supported JavaScript runtime, for example Deno, is installed, then open the link again.`, `Не удалось открыть YouTube${name}. Проверьте соединение и доступность ролика без входа в аккаунт. Обновите yt-dlp (или IINA, если используется его копия) и проверьте наличие поддерживаемой среды JavaScript, например Deno, затем откройте ссылку снова.`);
    if (failure.code === "youtube-live") return text("Cannot open this live or upcoming stream yet. Open a recorded YouTube video instead.", "Прямой эфир или запланированная трансляция пока не поддерживается. Откройте записанный ролик YouTube.");
    if (failure.code === "format") return text(`Cannot open${name}. Choose a supported audio or video file, for example book.mp3 or chapter.m4b.`, `Не удалось открыть${name}. Выберите аудио или видео поддерживаемого формата, например book.mp3 или chapter.m4b.`);
    if (failure.code === "missing-player") return text("Cannot start playback: no supported player was found. Enter the full path to mpv in Player settings below, apply it, then press Play or open the file again.", "Не удалось начать воспроизведение: плеер не найден. Укажите полный путь к mpv в настройках плеера ниже, примените его и нажмите «Воспроизвести» или откройте файл снова.");
    if (failure.code === "player-settings") return text("Cannot read or save the mpv path. Check free space and access to the application data folder, then apply the path again.", "Не удалось прочитать или сохранить путь к mpv. Проверьте свободное место и доступ к папке данных приложения, затем примените путь снова.");
    if (failure.code === "player-path") return text(`Cannot use mpv${name}. Enter the full path to its executable file, for example ${mpvExample}, without quotes or arguments. Check that it exists and can run, apply the path, then press Play. Clear the field to use automatic search.`, `Не удалось использовать mpv${name}. Укажите полный путь к исполняемому файлу, например ${mpvExample}, без кавычек и параметров. Проверьте, что файл существует и запускается, примените путь и нажмите «Воспроизвести». Очистите поле для автоматического поиска.`);
    if (failure.code === "iina-player") return text("Cannot connect to the IINA player started by Shravanam. Restart Shravanam and open the file again. If this continues, open IINA from Applications to check that macOS allows it to run.", "Не удалось подключиться к IINA, запущенному из Shravanam. Перезапустите Shravanam и откройте файл снова. Если ошибка осталась, откройте IINA из папки «Программы» и проверьте, что macOS разрешает его запуск.");
    if (failure.code === "player-closed") return text("Playback stopped or the player closed. Press Play to reopen the file at the last saved position.", "Воспроизведение остановлено или плеер закрыт. Нажмите «Воспроизвести», чтобы открыть файл с последней сохранённой позиции.");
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
  }
  async function stopBrowser() {
    ready = false;
    browserVersion++;
    const player = browserPlayer;
    browserPlayer = undefined;
    await player?.dispose();
  }
  function addFiles(files: BrowserMediaFile[]) { void browserPlayer?.addFiles(files).catch(browserFailure); }

  async function updatePlayback(operation: () => Promise<PlaybackState>) {
    playbackRevision++;
    playbackPending++;
    const pending = playbackCommands.then(operation);
    playbackCommands = pending.catch(() => {});
    try {
      const next = await pending;
      playback = next;
    } finally { playbackPending--; }
  }

  async function command(action: PlaybackCommand) {
    if (!validPlaybackCommand(action)) return;
    androidBrowserError = "";
    interfaceError = null;
    try {
      if (nativeDesktop) await updatePlayback(() => desktopPlayer()!.playbackCommand(action));
      else if (android) await updatePlayback(() => androidPlayer.playbackCommand({ command: action }));
      else await browserPlayer?.command(action);
    } catch (error) {
      if (!nativePlayer) browserFailure(error);
      else { console.error(error); interfaceError = { code: error instanceof BunPlayerError ? error.code : "player", name: current?.name }; }
    }
  }
  async function refreshLibrary() {
    if (!nativePlayer) { browserSaved = await (await browserLibrary()).snapshot(); return; }
    if (!nativeDesktop && !(android && playback.librarySupported)) return;
    const target = android ? playback.currentId : playback.libraryMediaId;
    try {
      const state = await requestLibrary({ type: "state" });
      if (target !== (android ? playback.currentId : playback.libraryMediaId)) return;
      nativeLibrary = state; shownLibraryTarget = target; libraryError = "";
    }
    catch (error) { libraryError = libraryFailure(error).split(" / ")[russian ? 1 : 0] ?? libraryFailure(error); }
  }
  function navigate(next: string) {
    panel = next;
    if (next === "player") { readerMediaId = null; focusedRecordId = null; }
    if (next === "saved") void refreshLibrary().catch(browserFailure);
  }
  async function openSaved(mediaId: string, time?: number) {
    if (nativePlayer) await libraryCommand({ type: "play", mediaId, ...(time === undefined ? {} : { time }) });
    else {
      await command({ type: playback.items.some(item => item.id === mediaId) ? "select" : "recent", id: mediaId });
      if (playback.currentId === mediaId && time !== undefined) await command({ type: "seek", time });
    }
    navigate("player");
  }
  function readSaved(mediaId: string, recordId?: string) { readerMediaId = mediaId; focusedRecordId = recordId ?? null; }
  async function loadMaterials(mediaId: string, language: string) {
    const request = ++materialRequest;
    materialsTarget = mediaId;
    materialsLoading = true;
    materialsError = "";
    try { await requestLibrary({ type: "command", command: { type: "import-youtube", mediaId, language } }); await refreshLibrary(); }
    catch { if (request === materialRequest && mediaId === currentLibraryId) materialsError = text("Cannot load subtitles and cover. Retry in the recording tools.", "Не удалось загрузить субтитры и обложку. Повторите в материалах записи."); }
    finally { if (request === materialRequest) materialsLoading = false; }
  }
  async function sleepCommand(action: SleepCommand) {
    await updatePlayback(() => android ? androidPlayer.sleepCommand({ command: action }) : desktopPlayer()!.sleepCommand(action));
  }
  async function nameMarkers(markers: SleepTimelineMarker[], label: string) {
    const mediaId = currentSleep?.mediaId;
    if (!mediaId) return;
    const portable = (nativeLibrary?.library.records ?? []).filter(record => record.kind === "bookmark" && record.value.mediaId === currentLibraryId && markers.some(marker => marker.kind === "bookmark" && Math.abs(marker.time - record.value.time) < 0.1));
    for (const marker of markers.filter(marker => !marker.id.startsWith("library-"))) await sleepCommand({ type: "marker-name", mediaId, id: marker.id, label });
    for (const record of portable) if (record.kind === "bookmark") await libraryCommand({ type: "save", kind: "bookmark", id: record.id, value: { ...record.value, label } });
  }
  async function deleteMarkers(markers: SleepTimelineMarker[]) {
    const mediaId = currentSleep?.mediaId;
    if (!mediaId) return;
    const unnamed = markers.filter(marker => !marker.label?.trim());
    const portable = (nativeLibrary?.library.records ?? []).filter(record => record.kind === "bookmark" && record.value.mediaId === currentLibraryId && !record.value.label.trim() && unnamed.some(marker => marker.kind === "bookmark" && Math.abs(marker.time - record.value.time) < 0.1));
    const ids = unnamed.filter(marker => !marker.id.startsWith("library-")).map(marker => marker.id);
    for (let offset = 0; offset < ids.length; offset += 500) await sleepCommand({ type: "markers-delete", mediaId, ids: ids.slice(offset, offset + 500) });
    for (let offset = 0; offset < portable.length; offset += 500) await libraryCommand({ type: "remove-bookmarks", ids: portable.slice(offset, offset + 500).map(record => record.id) });
  }
  async function resumeAt(time: number) {
    await command({ type: "seek", time });
    if (!interfaceError) await command({ type: "pause", value: false });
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
    catch (error) { console.error(error); diagnosticsError = text("Cannot open diagnostics. Use Server → Playback diagnostics in a current debug APK.", "Не удалось открыть диагностику. Откройте «Сервер → Диагностика плеера» в свежем debug APK."); }
  }
  async function libraryCommand(action: LibraryCommand) {
    libraryLoading = true;
    try {
      nativeLibrary = await requestLibrary({ type: "command", command: action });
      playback = await (android ? androidPlayer.getPlaybackState() : desktopPlayer()!.getPlaybackState());
      libraryError = "";
    } catch (error) { libraryError = libraryFailure(error).split(" / ")[russian ? 1 : 0] ?? libraryFailure(error); throw error; }
    finally { libraryLoading = false; }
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
    try { playback = await (android ? androidPlayer.chooseMedia() : desktopPlayer()!.chooseMedia()); }
    catch (error) { console.error(error); interfaceError = { code: error instanceof BunPlayerError ? error.code : "open" }; }
  }
  async function openLink(event: SubmitEvent) {
    event.preventDefault();
    if (openingLink) return;
    openingLink = true;
    try { await command({ type: "open-youtube", url: link.trim() }); }
    finally { openingLink = false; }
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
      if (document.querySelector('dialog[open], [role="dialog"][aria-modal="true"], [role="menu"]')) return;
      const target = event.target;
      if (target instanceof HTMLElement && (target.isContentEditable || target.closest('input, textarea, select, [role="slider"], [role="textbox"], .ui-segmented-control'))) return;
      if (!["Space", "ArrowLeft", "ArrowRight"].includes(event.code)) return;
      event.preventDefault();
      event.stopPropagation();
      if (event.code === "Space") { if (!event.repeat) void command({ type: "toggle" }); }
      else void command({ type: "seek", time: Math.max(0, playback.time + (event.code === "ArrowLeft" ? -playback.backward : playback.forward)) });
    };
    window.addEventListener("dragenter", enter);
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
      browserVersion++;
      clearInterval(interval);
      document.removeEventListener("visibilitychange", visibilityChanged);
      void browserPlayer?.dispose().catch(error => console.error(error));
      window.removeEventListener("dragenter", enter);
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

<section class="player" class:dragging hidden={panel !== "player"} aria-label={text("Player", "Плеер")}>
  <div class="source-row">
    <button type="button" class="action" data-icon-action aria-label={text("Open files", "Открыть файлы")} title={text("Open files", "Открыть файлы")} disabled={!ready} onclick={openFiles} onpointerup={releasePointerFocus}><Icon name="folderOpen" /></button>
    {#if android && playback.sourceBrowserSupported}<button type="button" class="action" data-icon-action aria-label={text("Browser", "Браузер")} title={text("Browser", "Браузер")} disabled={!ready} onclick={openAndroidBrowser} onpointerup={releasePointerFocus}><Icon name="globe" /></button>{/if}
    {#if nativeDesktop || android}
      <form class="link-form" onsubmit={openLink}>
        <input type="url" aria-label={text("YouTube link", "Ссылка YouTube")} bind:value={link} required maxlength="2048" placeholder={text("YouTube link", "Ссылка YouTube")} />
        <button type="submit" class="action" data-icon-action aria-label={text("Open link", "Открыть ссылку")} title={text("Open link", "Открыть ссылку")} disabled={!ready || !youtubeAvailable || playback.loading || openingLink} onpointerup={releasePointerFocus}><Icon name="link" /></button>
      </form>
    {:else if !android}<span class="hint intake-hint">{text("or drop files here", "или перетащите файлы сюда")}</span>{/if}
    {#if (nativeDesktop || (android && playback.videoSupported)) && typeof playback.audioOnly === "boolean"}
      <div class="mode"><SegmentedControl label={text("Playback mode", "Режим воспроизведения")} value={playback.audioOnly} disabled={!ready || playback.loading} options={[{ value: true, label: text("Listen", "Слушать"), icon: "volume" }, { value: false, label: text("Watch", "Смотреть"), icon: "watch", disabled: android && current?.kind !== "video" }]} onchange={value => command({ type: "audio-only", value })} /></div>
    {/if}
  </div>
  <input bind:this={fileInput} type="file" accept={mediaAccept} multiple hidden onchange={() => { addFiles(Array.from(fileInput.files ?? [], file => ({ file }))); fileInput.value = ""; }} />

  <div class="track-heading">
    {#if current}<div class="cover">{#if cover?.kind === "image"}<img src={cover.value.dataUrl} alt="" />{:else}<Icon name={current.kind === "video" ? "watch" : "volume"} />{/if}</div>{/if}
    <h2 class:empty={!current} title={current?.name}>{current?.name ?? (nativeDesktop || android ? text("Open a file or a YouTube link", "Откройте файл или ссылку YouTube") : text("Open a file to start listening", "Откройте файл для воспроизведения"))}</h2>
    {#if playback.backend}<span class="backend">{playback.backend === "iina" ? "IINA" : "mpv"}</span>{/if}
  </div>
  {#if !nativePlayer}<video bind:this={mediaElement} class:audio-only={current?.kind !== "video"} playsinline preload="metadata"><track kind="captions" /></video>{/if}
  <div class="controls">
      <div class="transport">
        <button type="button" class="action" disabled={!current || playback.loading} aria-label={text(`Back ${playback.backward} seconds`, `Назад ${playback.backward} секунд`)} title={text(`Back ${playback.backward} seconds`, `Назад ${playback.backward} секунд`)} onclick={() => command({ type: "seek", time: Math.max(0, playback.time - playback.backward) })} onpointerup={releasePointerFocus}><Icon name="rewind" /><span class="interval-value">{playback.backward}</span></button>
        <button type="button" class="action primary" data-icon-action aria-label={playback.paused ? text("Play", "Воспроизвести") : text("Pause", "Пауза")} title={playback.paused ? text("Play", "Воспроизвести") : text("Pause", "Пауза")} disabled={!current || playback.loading} onclick={() => command({ type: "toggle" })} onpointerup={releasePointerFocus}><Icon name={playback.paused ? "play" : "pause"} size={26} /></button>
        <button type="button" class="action" disabled={!current || playback.loading} aria-label={text(`Forward ${playback.forward} seconds`, `Вперёд ${playback.forward} секунд`)} title={text(`Forward ${playback.forward} seconds`, `Вперёд ${playback.forward} секунд`)} onclick={() => command({ type: "seek", time: playback.time + playback.forward })} onpointerup={releasePointerFocus}><Icon name="forward" /><span class="interval-value">{playback.forward}</span></button>
      </div>
      <label class="speed">{text("Speed", "Скорость")}<select value={playback.speed} disabled={!current || coupledTape} onchange={event => command({ type: "speed", value: Number(event.currentTarget.value) })}>{#each [0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2, 2.5, 3] as speed}<option value={speed}>{speed}×</option>{/each}</select></label>
    {#if desktop}<button type="button" class="action background" title={text("Continue playback and reopen from the tray", "Продолжить воспроизведение и открыть окно из трея")} onclick={backgroundWindow} onpointerup={releasePointerFocus}>{text("Background", "В фон")}</button>{/if}
  </div>
  {#key current?.id}<PlaybackTimeline time={playback.time} duration={playback.duration} loading={playback.loading} paused={playback.paused} timeline={currentSleep?.timeline ?? []} bookmarks={bookmarkMarkers} sleepMarker={currentSleep?.marker} onseek={time => { void command({ type: "seek", time }); }} onresume={time => { void resumeAt(time); }} onname={currentSleep ? nameMarkers : undefined} ondelete={currentSleep ? deleteMarkers : undefined} />{/key}
  <div class="player-status">
  {#if dragging}<p class="hint" role="status">{text("Drop files here", "Отпустите файлы здесь")}</p>{/if}
  {#if playback.loading || openingLink}<p class="hint" role="status">{text("Opening media…", "Открытие медиа…")}</p>{/if}
  {#if android && ready && !youtubeAvailable}<p class="hint">{text("Install a new Android APK to open YouTube links. Reloading the interface does not update the native player.", "Для открытия ссылок YouTube установите новый Android APK. Перезагрузка интерфейса не обновляет нативный плеер.")}</p>{/if}
  {#if android && ready && youtubeAvailable && (!playback.videoSupported || !playback.sourceBrowserSupported)}<p class="hint">{text("Install a new Android APK to use video and the source browser.", "Для видео и встроенного браузера установите новый Android APK.")}</p>{/if}
  {#if playback.videoLoading}<p class="hint" role="status">{text("Opening video; audio keeps playing.", "Подключение видео; звук продолжает идти.")}</p>{/if}
  {#if android && current?.kind === "video" && !playback.videoSupported}<p class="hint">{text("This APK plays audio only.", "Этот APK воспроизводит только звук.")}</p>{/if}
  {#if current?.temporary}<p class="hint">{text("Temporary file access. Use Open files to request lasting access.", "Временный доступ к файлу. Выберите его через «Открыть файлы», чтобы сохранить доступ.")}</p>{/if}
  {#if errorText}<p class="error" role="alert">{errorText}</p>{/if}
  {#if android && playback.offline}<p class="hint">{text("Playing the downloaded copy. Position is shared with YouTube.", "Воспроизводится скачанная копия. Позиция общая с YouTube.")}</p>{/if}
  {#if android && playback.diagnosticsSupported && errorText}<button type="button" class="action" onclick={openDiagnostics} onpointerup={releasePointerFocus}>{text("Diagnostics", "Диагностика")}</button>{/if}
  {#if diagnosticsError}<p class="error" role="alert">{diagnosticsError}</p>{/if}
  {#if backgroundError}<p class="error" role="alert">{backgroundError}</p>{/if}
  {#if androidBrowserError}<p class="error" role="alert">{androidBrowserError}</p>{/if}
  {#if materialsTarget === currentLibraryId}{#if materialsLoading}<p class="hint" role="status">{text("Loading subtitles and cover…", "Загрузка субтитров и обложки…")}</p>{:else if materialsError}<p class="hint" role="status">{materialsError}</p>{/if}{/if}
  </div>
</section>

<section class="workspace" aria-label={text("Library and tools", "Библиотека и инструменты")}>
  {#if panel !== "player"}<h1>{panel === "saved" ? text("Saved", "Сохранённое") : panel === "sources" ? text("Downloads", "Загрузки") : text("Settings", "Настройки")}</h1>{/if}
  <div class="workspace-panel reader-content" hidden={panel !== "player" && !(panel === "saved" && readerMediaId)}>
    {#if panel === "saved" && readerMediaId}<div class="reader-heading"><button type="button" class="action" onclick={() => { readerMediaId = null; focusedRecordId = null; }} onpointerup={releasePointerFocus}><Icon name="back" />{text("All saved", "Всё сохранённое")}</button><strong>{readerTitle?.kind === "media" ? readerTitle.value.title : ""}</strong></div>{/if}
    {#if (nativeDesktop || (android && playback.librarySupported)) && nativeLibrary}<div hidden={!readerTargetId}>
      <LibraryPanel library={nativeLibrary.library} currentMediaId={readerTargetId} {focusedRecordId} onrefresh={refreshLibrary} time={readerTargetId === currentLibraryId ? playback.time : 0} duration={readerTargetId === currentLibraryId ? playback.duration : 0} loading={libraryLoading || playback.loading} oncommand={libraryCommand} onseek={time => readerTargetId === currentLibraryId ? command({ type: "seek", time }) : openSaved(readerTargetId!, time)} onplay={(mediaId, playlistId, time) => libraryCommand({ type: "play", mediaId, ...(playlistId ? { playlistId } : {}), ...(time === undefined ? {} : { time }) })} />
    </div>
    {:else if !nativePlayer && savedLibrary && readerMediaId}<SavedReader library={savedLibrary} currentMediaId={readerMediaId} {focusedRecordId} {russian} onseek={time => openSaved(readerMediaId!, time)} />
    {/if}
    {#if panel === "player" && playback.sleep}<div class="sleep-shortcut"><button type="button" class="action" onclick={() => { settingsPage = "sleep"; navigate("settings"); }} onpointerup={releasePointerFocus}><Icon name="moon" />{text("Sleep", "Сон")}{#if !["idle", "expired"].includes(playback.sleep.phase)}<span class="badge">{formatTime(playback.sleep.totalRemainingSeconds ?? playback.sleep.remainingSeconds)}</span>{/if}</button><button type="button" class="action" disabled={!current} onclick={() => sleepCommand({ type: ["idle", "expired"].includes(playback.sleep!.phase) ? "start" : "stop" })} onpointerup={releasePointerFocus}>{["idle", "expired"].includes(playback.sleep.phase) ? text("Start timer", "Включить таймер") : text("Stop timer", "Выключить таймер")}</button></div>{/if}
  </div>
  <div class="workspace-panel" hidden={panel !== "saved" || Boolean(readerMediaId)}>
    {#if savedLibrary}<SavedItems library={savedLibrary} currentMediaId={currentLibraryId} {russian} onopen={openSaved} onread={readSaved} />{/if}
    <div class="record-groups">
      {#if playback.items.length > 1}
        <section class="record-group" aria-label={text("Current files", "Открытые файлы")}>
          <h3>{text("Current files", "Открытые файлы")} <span>{playback.items.length}</span></h3>
          <ul>{#each playback.items as item (item.id)}<li><button type="button" class="file" title={item.name} aria-current={item.id === playback.currentId ? "true" : undefined} onclick={() => command({ type: "select", id: item.id })} onpointerup={releasePointerFocus}>{item.name}</button></li>{/each}</ul>
        </section>
      {/if}
      {#if playback.recent?.length}
        <section class="record-group" aria-label={text("Recent files", "Последние файлы")}>
          <h3>{text("Recent files", "Последние файлы")} <span>{playback.recent.length}</span></h3>
          <ul>{#each playback.recent as item (item.id)}<li><button type="button" class="file" title={item.name} disabled={!ready} onclick={() => command({ type: "recent", id: item.id })} onpointerup={releasePointerFocus}>{item.name}{item.temporary ? " · !" : ""}</button></li>{/each}</ul>
        </section>
      {/if}
      {#if (nativeDesktop || android) && playback.recentLinks?.length}
        <section class="record-group" aria-label={text("Saved links", "Сохранённые ссылки")}>
          <h3>{text("Saved links", "Сохранённые ссылки")} <span>{playback.recentLinks.length}</span></h3>
          <ul>{#each playback.recentLinks as item (item.id)}<li><button type="button" class="file" title={item.name} disabled={!ready || playback.loading} onclick={() => command({ type: android ? "recent" : "select", id: item.id })} onpointerup={releasePointerFocus}>{item.name}</button></li>{/each}</ul>
        </section>
      {/if}
    </div>
  </div>
  {#if nativeDesktop}
    <div class="workspace-panel" hidden={panel !== "sources"}><SourcesPanel /></div>
  {/if}
  {#if android && playback.downloadsSupported}<div class="workspace-panel" hidden={panel !== "sources"}><AndroidDownloads {link} sourceUrl={playback.sourceUrl ?? ""} active={panel === "sources"} onplay={state => { playback = state; interfaceError = null; navigate("player"); }} /></div>{/if}
  <div class="workspace-panel settings" hidden={panel !== "settings"}>
    <div class="settings-nav"><SegmentedControl label={text("Settings section", "Раздел настроек")} value={settingsPage} options={[{ value: "notifications", label: text("Alerts", "Оповещения"), icon: "volume" }, { value: "sleep", label: text("Sleep", "Сон"), icon: "moon" }, { value: "player", label: text("Player", "Плеер"), icon: "play" }, { value: "data", label: text("Data", "Данные"), icon: "library" }]} onchange={value => settingsPage = value} /></div>
    <div hidden={settingsPage !== "notifications"}>{#if playback.sleep}<NotificationSettings sleepState={playback.sleep} oncommand={sleepCommand} {russian} />{:else}<p class="hint">{text("Sound alerts are available in the Android and desktop player.", "Звуковые оповещения доступны в Android-приложении и плеере компьютера.")}</p>{/if}</div>
    <div hidden={settingsPage !== "sleep"}>{#if playback.sleep}<SleepPanel state={playback.sleep} oncommand={sleepCommand} onseek={playback.sleep.marker?.mediaId === (android ? current?.id : playback.libraryMediaId) ? time => { void command({ type: "seek", time }); } : undefined} />{:else}<p class="hint">{text("The background sleep timer is available in the Android and desktop player.", "Фоновый таймер сна доступен в Android-приложении и плеере компьютера.")}</p>{/if}</div>
    <div hidden={settingsPage !== "player"}>
    {#if android && playback.diagnosticsSupported}<button type="button" class="action" onclick={openDiagnostics} onpointerup={releasePointerFocus}>{text("Playback diagnostics", "Диагностика плеера")}</button>{/if}
    {#if android && playback.diagnosticsSupported}<button type="button" class="action" onclick={() => androidPlayer.showDevelopmentServer().catch(error => console.error(error))} onpointerup={releasePointerFocus}><Icon name="settings" />{text("Server", "Сервер")}</button>{/if}
    {#if playback.tapeRate !== undefined}
      <h3>{text("Audio correction", "Коррекция аудио")}</h3>
      <div class="intervals">
        <label title={text("Saved for this recording. Try 95% if it sounds too fast and high.", "Для этой записи. Попробуйте 95%, если она звучит слишком быстро и высоко.")}>{text("Cassette correction, %", "Коррекция кассеты, %")}<input type="number" required min={tapeCorrection.min} max={tapeCorrection.max} step="1" value={playback.tapeRate} disabled={!current || !ready || playback.loading} onchange={event => { if (current && event.currentTarget.reportValidity()) void command({ type: "tape-rate", id: current.id, value: Number(event.currentTarget.value) }); }} /></label>
        <button type="button" class="action" disabled={!current || !ready || playback.loading || playback.tapeRate === tapeCorrection.neutral} onclick={() => { if (current) void command({ type: "tape-rate", id: current.id, value: tapeCorrection.neutral }); }} onpointerup={releasePointerFocus}><Icon name="refresh" />100%</button>
      </div>
      {#if coupledTape}<p class="hint">{text("Cassette correction sets the playback speed on this player. Reset it to use the regular speed control.", "В этом плеере коррекция кассеты задаёт скорость. Сбросьте её, чтобы снова пользоваться обычной скоростью.")}</p>{/if}
    {/if}
    {#if nativeDesktop}
      <h3>{text("Player", "Плеер")}</h3>
      <form class="controls" onsubmit={async event => { event.preventDefault(); savingMpvPath = true; try { await command({ type: "mpv-path", value: mpvPath }); } finally { savingMpvPath = false; } }}>
        <label class="path-field" title={text("Empty: automatic search. Restart the player after changing the path.", "Пусто: автоматический поиск. После смены пути перезапустите плеер.")}>mpv<input type="text" aria-label={text("Path to mpv", "Путь к mpv")} bind:value={mpvPath} maxlength="32768" placeholder={mpvExample} autocomplete="off" spellcheck="false" /></label>
        <button type="button" class="action" disabled={!ready || playback.loading || savingMpvPath} onclick={browseMpv} onpointerup={releasePointerFocus}><Icon name="folderOpen" />{text("Browse", "Обзор")}</button>
        <button type="submit" class="action" disabled={!ready || playback.loading || savingMpvPath} onpointerup={releasePointerFocus}><Icon name="check" />{text("Apply", "Применить")}</button>
      </form>
    {/if}
    <h3>{text("Seek intervals", "Интервалы перемотки")}</h3>
    <div class="intervals">
      <label>{text("Back, sec", "Назад, сек")}<input type="number" required min="1" max="600" step="1" value={playback.backward} onchange={event => { if (event.currentTarget.reportValidity()) void command({ type: "intervals", backward: Number(event.currentTarget.value), forward: playback.forward }); }} /></label>
      <label>{text("Forward, sec", "Вперёд, сек")}<input type="number" required min="1" max="600" step="1" value={playback.forward} onchange={event => { if (event.currentTarget.reportValidity()) void command({ type: "intervals", backward: playback.backward, forward: Number(event.currentTarget.value) }); }} /></label>
    </div>
    {#if playback.systemControls?.supported}
      <h3>{text("System controls", "Системное управление")}</h3>
      <p class="hint">{playback.systemControls.available ? text("Connected. Media Previous/Next use the seek intervals above.", "Подключено. Медиаклавиши «Назад/Вперёд» используют интервалы выше.") : playback.systemControls.error ? text("Unavailable", "Недоступно") : text("Connecting…", "Подключение…")}</p>
      <div class="shortcuts">{#each playback.systemControls.shortcuts as shortcut}<span><kbd>{shortcut.key}</kbd>{({ toggle: text("Play/Pause", "Пауза"), back: text("Back", "Назад"), forward: text("Forward", "Вперёд"), open: text("Open window", "Открыть окно") } as Record<string, string>)[shortcut.action]}{playback.systemControls.available && !shortcut.registered ? text(" · occupied", " · занято") : ""}</span>{/each}</div>
      {#if playback.systemControls.error}<p class="error" role="alert">{playback.systemControls.error.split(" / ")[russian ? 1 : 0] ?? playback.systemControls.error}</p>{/if}
    {/if}
    </div>
    <div hidden={settingsPage !== "data"}>
    <p class="hint">{online ? text("Online", "В сети") : text("Offline", "Нет сети")} · {connectionStatus}</p>
    {#if (nativeDesktop || (android && playback.librarySupported)) && nativeLibrary}<NativeLibraryTools state={nativeLibrary} playing={!playback.paused || playback.loading} onrefresh={refreshLibrary} />{/if}
    {#if !nativeDesktop && !Capacitor.isNativePlatform()}<LibraryTools enabled={ready} beforeExport={async () => { await browserPlayer?.flush(); }} beforeChange={stopBrowser} afterChange={startBrowser} />{/if}
    </div>
  </div>
  {#if libraryError}<p class="error" role="alert">{libraryError}</p>{/if}
</section>

{#if panel !== "player" && current}<div class="mini-player"><button type="button" class="mini-title" onclick={() => navigate("player")} onpointerup={releasePointerFocus}>{current.name}<small>{formatTime(playback.time)}</small></button><button type="button" class="action" data-icon-action aria-label={text("Back", "Назад")} disabled={playback.loading} onclick={() => command({ type: "seek", time: Math.max(0, playback.time - playback.backward) })} onpointerup={releasePointerFocus}><Icon name="rewind" /></button><button type="button" class="action primary" data-icon-action aria-label={playback.paused ? text("Play", "Воспроизвести") : text("Pause", "Пауза")} disabled={playback.loading} onclick={() => command({ type: "toggle" })} onpointerup={releasePointerFocus}><Icon name={playback.paused ? "play" : "pause"} /></button></div>{/if}
<nav class="bottom-nav" aria-label={text("Pages", "Страницы")}>
  <button type="button" class:active={panel === "player"} aria-current={panel === "player" ? "page" : undefined} onclick={() => navigate("player")} onpointerup={releasePointerFocus}><Icon name="play" /><span>{text("Player", "Плеер")}</span></button>
  <button type="button" class:active={panel === "saved"} aria-current={panel === "saved" ? "page" : undefined} onclick={() => navigate("saved")} onpointerup={releasePointerFocus}><Icon name="library" /><span>{text("Saved", "Сохранённое")}</span></button>
  {#if nativeDesktop || (android && playback.downloadsSupported)}<button type="button" class:active={panel === "sources"} aria-current={panel === "sources" ? "page" : undefined} onclick={() => navigate("sources")} onpointerup={releasePointerFocus}><Icon name="download" /><span>{text("Downloads", "Загрузки")}</span></button>{/if}
  <button type="button" class:active={panel === "settings"} aria-current={panel === "settings" ? "page" : undefined} onclick={() => navigate("settings")} onpointerup={releasePointerFocus}><Icon name="settings" /><span>{text("Settings", "Настройки")}</span></button>
</nav>

<style>
  .player, .workspace { padding: 8px; border-radius: 4px; background: var(--ui-surface); }
  .player { position: sticky; top: env(safe-area-inset-top); z-index: 10; max-height: min(55dvh, 440px); overflow: auto; overscroll-behavior: contain; }
  .player-status { height: 20px; overflow: auto; }
  .player-status :is(.hint, .error) { margin: 0; }
  .player.dragging { background: #322a18; }
  .source-row, .link-form, .controls, .transport, .intervals { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
  .controls { position: sticky; top: 0; z-index: 3; min-height: 32px; padding: 2px 0; background: var(--ui-surface); }
  .link-form { flex: 1; min-width: 200px; flex-wrap: nowrap; }
  .link-form input { width: 100%; }
  .action { min-height: 30px; padding: 5px 10px; border-radius: 5px; background: var(--ui-control-surface); font-size: 12px; }
  .primary { color: var(--ui-accent); background: var(--ui-selected-surface); min-width: 36px; width: 36px; height: 32px; padding: 2px; }
  .background { margin-left: auto; }
  button:disabled { opacity: 0.45; cursor: default; }
  button:hover:where([data-ui-hover="true"] *):not(:disabled) { background: var(--ui-control-hover); }
  button:focus-visible, input:focus-visible, select:focus-visible { outline: 2px solid var(--ui-accent); outline-offset: 2px; }
  .track-heading { display: flex; align-items: start; gap: 12px; margin: 6px 0; }
  .cover { width: 80px; height: 45px; flex: 0 0 auto; display: grid; place-items: center; color: var(--ui-secondary); background: var(--ui-subtle-surface); border-radius: 4px; overflow: hidden; }
  .cover img { width: 100%; height: 100%; object-fit: cover; }
  h2 { flex: 1; min-width: 0; min-height: 2.9em; margin: 0; font-size: 14px; line-height: 1.45; font-weight: 500; display: -webkit-box; -webkit-line-clamp: 2; line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
  h2.empty { color: #888; font-size: 13px; }
  .backend { font-size: 11px; color: #888; padding-top: 3px; }
  video { display: block; width: 100%; max-height: 360px; margin: 8px 0; background: #000; }
  video.audio-only { display: none; }
  label { display: flex; align-items: center; gap: 6px; color: var(--ui-text-muted); font-size: 12px; }
  select, input[type="number"], input[type="url"], input[type="text"] { min-height: 30px; padding: 5px 8px; background: var(--ui-control-surface); color: #eee; border: none; border-radius: 5px; font-size: 12px; }
  input[type="url"], input[type="text"] { flex: 1; min-width: 0; }
  input[type="number"] { width: 64px; }
  .mode { margin-left: auto; }

  .workspace { margin-top: 6px; }
  h1 { margin: 2px 0 12px; font-size: 18px; font-weight: 550; color: var(--ui-text-bright); }
  .settings-nav { margin-bottom: 12px; overflow-x: auto; }
  .reader-heading, .sleep-shortcut { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; margin: 6px 0; }
  .reader-heading strong { font-size: 13px; font-weight: 500; }
  .bottom-nav { position: fixed; z-index: 25; bottom: 0; left: 0; right: 0; display: flex; justify-content: center; gap: 4px; min-height: calc(var(--app-nav-height) + env(safe-area-inset-bottom)); padding: 4px max(6px, env(safe-area-inset-right)) max(4px, env(safe-area-inset-bottom)) max(6px, env(safe-area-inset-left)); background: var(--ui-subtle-surface); box-shadow: 0 -4px 18px #0004; }
  .bottom-nav button { flex: 1; max-width: 200px; min-width: 0; display: flex; flex-direction: column; gap: 3px; padding: 5px 4px; background: transparent; color: var(--ui-text-muted); border-radius: 6px; font-size: 10px; }
  .bottom-nav button.active { color: var(--ui-accent); background: var(--ui-selected-surface); }
  .mini-player { position: fixed; z-index: 24; bottom: calc(var(--app-nav-height) + env(safe-area-inset-bottom)); left: max(6px, env(safe-area-inset-left)); right: max(6px, env(safe-area-inset-right)); display: flex; align-items: center; gap: 6px; padding: 6px 8px; background: var(--ui-surface); border-radius: 6px 6px 0 0; box-shadow: 0 -4px 18px #0003; }
  .mini-title { flex: 1; min-width: 0; display: block; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; padding: 0; text-align: left; background: transparent; font-size: 12px; }
  .mini-title small { display: block; margin-top: 3px; font-size: 10px; color: var(--ui-text-muted); font-variant-numeric: tabular-nums; }
  .badge { font-size: 10px; font-variant-numeric: tabular-nums; }
  .workspace-panel { min-width: 0; }
  .interval-value { font-size: 10px; font-variant-numeric: tabular-nums; }
  .workspace-panel[hidden] { display: none; }
  .record-groups { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 260px), 1fr)); gap: 12px; }
  .record-group { min-width: 0; }
  h3 { margin: 8px 0 5px; font-size: 12px; font-weight: 500; color: var(--ui-text-muted); }
  h3 span { color: #6f6f6f; margin-left: 4px; font-size: 11px; }
  .path-field { flex: 1; min-width: 180px; }
  .shortcuts { display: flex; flex-wrap: wrap; gap: 6px 16px; font-size: 11px; color: var(--ui-text-muted); }
  .shortcuts span { display: inline-flex; align-items: center; gap: 6px; }
  kbd { padding: 3px 5px; background: var(--ui-control-surface); border-radius: 4px; font-family: inherit; font-size: 11px; color: #ccc; }
  ul { max-height: 156px; overflow: auto; padding: 0; list-style: none; margin: 0; }
  .file { display: block; width: 100%; text-align: left; padding: 6px 8px; border-radius: 4px; background: transparent; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; font-size: 12px; }
  .file[aria-current="true"] { background: #29251c; color: var(--ui-accent); }
  .error { margin: 8px 0 0; color: #ffb3a7; font-size: 12px; line-height: 1.45; }
  .hint { margin: 8px 0 0; color: #888; font-size: 11px; line-height: 1.45; }
  .intake-hint { margin: 0; }
  @media (max-width: 540px) { .player, .workspace { padding: 8px; } .source-row { gap: 6px; } .link-form { min-width: 160px; gap: 6px; } .controls { gap: 6px; } .transport { gap: 4px; } .primary { min-width: 36px; } .speed { margin-left: auto; } .mode { margin-left: 0; } }
</style>
