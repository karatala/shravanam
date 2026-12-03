<script lang="ts">
  import { sortLibraryItems, type LibrarySort } from "./library-sort";
  import ErrorNotice from "./ErrorNotice.svelte";
  import { downloadFactsLabel } from "./download-facts";
  import RecordingCard from "./RecordingCard.svelte";
  import { recordingCards, recordingCardData, type RecordingCardAction } from "./recording-card";
  import type { Library } from "./data/model";
  import { iconPaths } from "./icon-paths";
  import ModalDialog from "@karatala/ui-rachana/ModalDialog.svelte";
  let pendingRemoval = $state<string[]>([]);
  import UiCheckboxButton from "@karatala/ui-rachana/UiCheckboxButton.svelte";
  import UiButton from "@karatala/ui-rachana/UiButton.svelte";
  import { requestLibrary } from "./library-client";
  import DownloadIntake from "./DownloadIntake.svelte";
  import { playbackCardAction } from "./playback-target";
  import { onMount } from "svelte";
  import { androidPlayer, type AndroidDownload, type AndroidDownloadsState, type AndroidDownloadCommand } from "./android-player";
  import type { PlaybackCommand, PlaybackState } from "./playback";
  import { groupDownloads, removableDownloads, validDownloadCommand } from "./offline-downloads";
  import TransferQueuePanel from "./TransferQueuePanel.svelte";
  import { backgroundWork, backgroundWorkAvailable, onBackgroundWorkChanged, type BackgroundWorkState } from "./background-client";
  import { canonicalTransferUrl, type TransferJob, type TransferUserCommand } from "./transfer-queue";

  let { sort = "default", link, sourceUrl, active, onplay, library = null, playback, onplaybackcommand, query = "", cardView = "compact", onread, onedit, onshare, onqueue, onlibraryrefresh }: { onqueue?: (mediaIds: string[], afterCurrent: boolean) => Promise<unknown>; onlibraryrefresh?: () => Promise<unknown>; sort?: LibrarySort; query?: string; library?: Library | null; link: string; sourceUrl: string; active: boolean; onplay: (state: PlaybackState) => void; playback?: PlaybackState; onplaybackcommand?: (command: PlaybackCommand) => Promise<unknown>; cardView?: "compact" | "covers"; onread?: (mediaId: string, recordId?: string) => unknown; onedit?: (mediaId: string) => unknown; onshare?: (mediaId: string) => unknown } = $props();
  const cards = $derived(recordingCards(library));
  const russian = document.documentElement.lang === "ru";
  const text = (english: string, translation: string) => russian ? translation : english;
  let registeredIds = "";
  let registering = $state(false);
  $effect(() => {
    if (!active || !onlibraryrefresh || registering) return;
    const readyIds = downloads.items.filter(item => item.status === "ready").map(item => item.id).join(",");
    if (!readyIds || readyIds === registeredIds) return;
    registering = true;
    void requestLibrary({type:"register-offline-recordings"}).then(onlibraryrefresh).then(() => { registeredIds = readyIds; }).catch(problem => {
      registeredIds = readyIds;
      error = text("Cannot link offline recordings to Library.", "Не удалось связать скачанные записи с библиотекой.");
      failureRetry = async () => { await requestLibrary({type:"register-offline-recordings"}); await onlibraryrefresh?.(); error = ""; };
      console.error(problem);
    }).finally(() => { registering = false; });
  });
  let downloads = $state.raw<AndroidDownloadsState>({ items: [], activeId: null });
  let url = $state("");
  let pending = $state(false);
  let error = $state("");
  let failureRetry = $state<() => Promise<void>>();
  let loaded = $state(false);
  let queueSupported = false;
  let background = $state.raw<BackgroundWorkState | null>(null);
  let refreshing = false;
  let disposed = false;
  let version = 0;
  $effect(() => { url = link.trim() || sourceUrl; });
  function matchingDownload(job: TransferJob, item: AndroidDownloadsState["items"][number]) {
    return job.request.type === "download" && canonicalTransferUrl(item.url) === job.request.url && job.request.audioOnly === item.audioOnly && (item.audioOnly || job.request.quality === item.quality);
  }
  const visibleDownloads = $derived(background ? downloads.items.filter(item => item.status === "ready" || !background!.queue.jobs.some(job => job.status !== "ready" && matchingDownload(job, item))) : downloads.items);
  const groups = $derived(sortLibraryItems(groupDownloads(visibleDownloads.filter(item => `${recordingCardData(cards, library, { url: item.url, title: item.title }).title} ${item.url}`.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()))), sort, group => recordingCardData(cards, library, { url: group.items[0]?.url, title: group.title }).title, russian));
  const removable = $derived(removableDownloads(downloads.items, downloads.activeId, downloads.playingId, undefined, downloads.playingSourceId).slice(0, 100));

  const bytes = (value: number) => value >= 1024 * 1024 ? `${(value / 1024 / 1024).toFixed(1)} MiB` : `${Math.round(value / 1024)} KiB`;
  const status = (value: string) => ({ queued: text("Queued", "В очереди"), waiting: text("Waiting", "Ожидание"), paused: text("Paused", "Пауза"), downloading: text("Downloading", "Загрузка"), finishing: text("Preparing file", "Подготовка файла"), cancelling: text("Cancelling", "Отмена"), cancelled: text("Cancelled", "Отменено"), interrupted: text("Interrupted", "Прервано"), ready: text("Available offline", "Доступно без сети"), failed: text("Failed", "Ошибка") })[value] ?? value;
  function downloadActions(item: AndroidDownload): RecordingCardAction[] {
    const actions: RecordingCardAction[] = [];
    if (item.status !== "ready") {
      const active = downloads.activeId === item.id;
      actions.push({
        label: active ? text("Cancel download", "Отменить загрузку") : text("Retry download", "Повторить загрузку"),
        path: active ? iconPaths.close : iconPaths.refresh,
        disabled: pending || (active ? item.status === "cancelling" : downloads.activeId !== null),
        run: () => action({type: active ? "cancel" : "retry", id:item.id}),
      });
    }
    if (downloads.managementSupported) {
      actions.push({
        label: item.favorite ? text("Remove from favorites", "Убрать из избранного") : text("Add to favorites", "В избранное"),
        path: iconPaths.star, disabled: pending, run: () => action({type:"favorite", id:item.id, value:!item.favorite}),
      });
      const protectedFile = item.id === downloads.playingId || (!!downloads.playingSourceId && item.sourceId === downloads.playingSourceId);
      actions.push({
        label: item.favorite ? text("Remove from favorites to delete file", "Чтобы удалить файл, уберите из избранного") :
          protectedFile ? text("Open file is protected", "Открытый файл защищён") : text("Delete offline file", "Удалить офлайн-файл"),
        path: iconPaths.delete,
        disabled: pending || !removableDownloads([item], downloads.activeId, downloads.playingId, undefined, downloads.playingSourceId).length,
        run: () => remove([item.id]),
      });
    }
    return actions;
  }
  function failure(value: unknown): string {
    const code = value && typeof value === "object" && "code" in value ? value.code : "";
    if (code === "download-busy") return text("A download is running or stopping. Wait for it to finish or cancel it.", "Загрузка ещё идёт или останавливается. Дождитесь завершения или отмените её.");
    if (code === "download-missing") return text("The offline file is missing. Download it again.", "Офлайн-файл недоступен. Скачайте его снова.");
    if (code === "download-storage") return text("Cannot read or save downloads. Check free storage and reopen the app. Existing files are kept.", "Не удалось прочитать или сохранить загрузки. Проверьте свободное место и откройте приложение снова. Существующие файлы сохранены.");
    if (code === "download-background") return text("Android could not start the transfer. Keep the app open and press Retry.", "Android не разрешил запустить загрузку. Оставьте приложение открытым и нажмите «Повторить».");
    return text("Cannot complete the request. Use a link to one recorded YouTube video, for example https://youtu.be/dQw4w9WgXcQ, and try again.", "Не удалось выполнить запрос. Укажите ссылку на один записанный ролик YouTube, например https://youtu.be/dQw4w9WgXcQ, и повторите попытку.");
  }
  async function refresh(initial = false) {
    if (disposed || refreshing || pending || (!initial && (!active || document.visibilityState === "hidden"))) return;
    refreshing = true;
    const currentVersion = version;
    try {
      const state = await androidPlayer.getDownloads();
      const nextBackground = queueSupported ? await backgroundWork.state() : null;
      if (!disposed && currentVersion === version) { downloads = state; background = nextBackground; loaded = true; }
    } catch (cause) { if (!disposed && currentVersion === version) { error = failure(cause); failureRetry = retryRefresh; } }
    finally { refreshing = false; }
  }
  async function retryRefresh() { error = ""; await refresh(true); }
  async function queueAction(command: TransferUserCommand) {
    if (pending) return;
    pending = true; error = ""; ++version;
    try { background = await backgroundWork.command({ type: "queue", command }); downloads = await androidPlayer.getDownloads(); }
    catch (cause) { error = failure(cause); failureRetry = () => queueAction(command); throw cause; }
    finally { pending = false; }
  }
  function queueTitle(job: TransferJob) { return downloads.items.find(item => matchingDownload(job, item))?.title ?? ""; }
  function issue(code: string) {
    switch (code) {
      case "missing": return { label: text("File missing", "Файл недоступен"), message: text("The offline file is missing or changed. Download it again.", "Офлайн-файл недоступен или изменился. Скачайте его снова.") };
      case "storage": return { label: text("Storage error", "Ошибка сохранения"), message: text("Cannot save the download. Check free space and retry.", "Не удалось сохранить загрузку. Проверьте свободное место и повторите.") };
      case "permission": return { label: text("Storage access denied", "Нет доступа к хранилищу"), message: text("Android denied access to the download storage.", "Android запретил доступ к хранилищу загрузок.") };
      case "background": return { label: text("Android blocked the start", "Android не разрешил запуск"), message: text("Android did not start the download. Keep the app open and retry.", "Android не запустил загрузку. Оставьте приложение открытым и повторите.") };
      case "extractor": return { label: text("Download engine unavailable", "Модуль загрузки недоступен"), message: text("Cannot start the download engine. Reopen Shravanam and retry.", "Не удалось запустить модуль загрузки. Откройте Shravanam снова и повторите.") };
      case "network": return { label: text("Connection interrupted", "Соединение прервано"), message: text("The connection to YouTube was interrupted. Check the connection and retry.", "Соединение с YouTube прервалось. Проверьте сеть и повторите.") };
      case "source": return { label: text("Source unavailable", "Источник недоступен"), message: text("YouTube did not provide the video for download. Check that the link opens a public video.", "YouTube не предоставил ролик для скачивания. Проверьте, что ссылка ведёт на публичный ролик.") };
      case "file": return { label: text("File check failed", "Файл не прошёл проверку"), message: text("The downloaded file did not pass the offline check. Retry the download.", "Скачанный файл не прошёл проверку. Повторите загрузку.") };
      case "format": return { label: text("Format unavailable", "Формат недоступен"), message: text("YouTube did not provide a playable file in this format. Try another format.", "YouTube не предоставил воспроизводимый файл в этом формате. Попробуйте другой формат.") };
      default: return { label: text("Download failed", "Ошибка загрузки"), message: text("Cannot finish the download. The local log shows the failed step.", "Не удалось завершить загрузку. Шаг сбоя указан в локальном журнале.") };
    }
  }
  function queueIssue(job: TransferJob) {
    if (job.request.type !== "download") return undefined;
    return issue(downloads.items.find(item => matchingDownload(job, item))?.error ?? "");
  }
  const lastDownloadFailure = $derived.by(() => {
    if (!active) return undefined;
    const job = background?.queue.jobs.filter(item => item.origin === "manual" && item.request.type === "download" && item.status === "failed").sort((first, second) => second.updatedAt - first.updatedAt)[0];
    return job ? { id: job.id, message: queueIssue(job)!.message } : undefined;
  });
  async function retryDownloadJob(id: string) {
    try { await queueAction({ type: "retry", id }); } catch { /* The download actions present the failed request. */ }
  }
  async function action(command: AndroidDownloadCommand) {
    if (pending) return;
    if (!validDownloadCommand(command)) { error = text("Check the download format and link.", "Проверьте формат загрузки и ссылку."); return; }
    pending = true;
    error = ""; failureRetry = undefined;
    ++version;
    try { downloads = await androidPlayer.downloadCommand({ command }); }
    catch (cause) { error = failure(cause); if (command.type !== "remove") failureRetry = () => action(command); }
    finally { pending = false; }
  }
  function remove(ids: string[]) {
    if (pending) return;
    const items = removableDownloads(downloads.items, downloads.activeId, downloads.playingId, ids, downloads.playingSourceId);
    if (items.length) pendingRemoval = items.map(item => item.id);
  }
  async function confirmRemoval() {
    if (pending || !pendingRemoval.length) return;
    await action({ type: "remove", ids: pendingRemoval });
    if (!error) pendingRemoval = [];
  }
  async function open(id: string, audioOnly: boolean) {
    if (pending) return;
    pending = true;
    error = "";
    ++version;
    try { const item = downloads.items.find(candidate => candidate.id === id), operation = playbackCardAction(playback, {url:item?.url}, library); if (operation !== "open" && onplaybackcommand) { await onplaybackcommand({type:"pause",value:operation === "pause"}); } else onplay(await androidPlayer.openDownload({ id, audioOnly })); }
    catch (cause) { error = failure(cause); failureRetry = () => open(id,audioOnly); }
    finally { pending = false; }
  }
  onMount(() => {
    void refresh(true);
    void backgroundWorkAvailable().then(available => { queueSupported = available; if (available && !disposed) void refresh(true); }).catch(cause => { error = failure(cause); });
    const timer = setInterval(() => void refresh(), 1000);
    const unsubscribe = onBackgroundWorkChanged(() => { if (active) void refresh(); });
    const visible = () => void refresh();
    document.addEventListener("visibilitychange", visible);
    return () => { disposed = true; ++version; clearInterval(timer); unsubscribe(); document.removeEventListener("visibilitychange", visible); };
  });
</script>

<section data-ui-owner="AndroidDownloads" aria-label={text("Offline YouTube downloads", "Офлайн-загрузки YouTube")}>
  <DownloadIntake bind:url disabled={!loaded || pending || !background && downloads.activeId !== null} {russian} ondownload={(address, choice) => action({type:"start",url:address,...choice})} />
  {#if background?.supported}<TransferQueuePanel queue={background.queue} {russian} {library} {query} {cardView} {onread} {onedit} {onshare} oncommand={queueAction} titleFor={queueTitle} issueFor={job => queueIssue(job)?.label ?? ""} disabled={pending} />{/if}

  {#if downloads.managementSupported}
    <div class="management">
      <UiCheckboxButton compact label={String(text("Save opened audio", "Сохранять аудио"))} checked={downloads.autoAudio ?? false} disabled={pending} onchange={checked => action({ type: "auto-audio", value: checked })} title={text("Save audio from opened YouTube links for fast seeking", "Сохранять аудио открываемых ссылок YouTube для быстрой перемотки")} />
      {#if sourceUrl}<UiButton label={String(text("Current audio", "Текущее аудио"))} type="button" disabled={pending || !background && downloads.activeId !== null} onclick={() => action({ type: "start", url: sourceUrl, audioOnly: true, quality: 720 })} path={iconPaths["download"]} text={String(text("Current audio", "Текущее аудио"))} />{/if}
      <UiButton label={String(text("Delete", "Удалить")) + String(removable.length)} type="button" class="cleanup" disabled={pending || !removable.length} onclick={() => remove(removable.map(item => item.id))} title={text("Favorites, active transfers and the opened copy stay", "Избранные, активные загрузки и открытая копия останутся")} path={iconPaths["delete"]} text={String(text("Delete", "Удалить")) + String(removable.length)} />
    </div>
  {/if}

  <ErrorNotice message={error} action={failureRetry ? {label:text("Retry", "Повторить"),run:failureRetry} : undefined} />
  {#if lastDownloadFailure}
    {@const capture = lastDownloadFailure}
    {#key capture.id}<ErrorNotice message={capture.message} action={{label:text("Retry", "Повторить"),run:() => retryDownloadJob(capture.id)}} />{/key}
  {/if}
  {#if loaded && !downloads.items.length}<p>{text("No downloads", "Загрузок пока нет")}</p>{/if}
  {#each groups as group (group.sourceId)}
  <ul class="download-cards">{#each group.items as item (item.id)}{@const data = recordingCardData(cards, library, { url: item.url, title: group.title })}
    <li><RecordingCard data={{...data, video: !item.audioOnly}} view={cardView} {russian} {query} {onread}
      onqueue={onqueue && data.mediaId && item.status === "ready" ? afterCurrent => onqueue!([data.mediaId!], afterCurrent) : undefined} queueDisabled={pending}
      menuActions={downloadActions(item)}
      primary={item.status === "ready" ? {label:playbackCardAction(playback,{url:item.url},library) === "pause" ? text("Pause", "Пауза") : text("Play", "Воспроизвести"),path:iconPaths[playbackCardAction(playback,{url:item.url},library) === "pause" ? "pause" : "play"],disabled:pending || playback?.loading,run:() => open(item.id, item.audioOnly || playback?.audioOnly !== false)} : undefined}
      edit={onedit && data.mediaId ? {label:text("Edit recording", "Редактировать запись"),path:iconPaths.edit,disabled:pending,run:() => onedit?.(data.mediaId!)} : undefined}
      share={onshare && data.mediaId ? {label:text("Share texts and links", "Поделиться текстами и ссылками"),path:iconPaths.share,disabled:pending,run:() => onshare?.(data.mediaId!)} : undefined}>
      {#snippet footer()}{#if item.status === "ready"}<span class="download-facts">{downloadFactsLabel({ ...item, bytes: item.bytes ?? item.downloaded }, russian)}</span>{:else}<span aria-live="polite">{item.audioOnly ? text("Audio", "Аудио") : `≤${item.quality}p`} · {status(item.status)}{item.status === "downloading" && item.part > 0 ? ` · ${text("part", "часть")} ${item.part}${item.total > 0 ? `: ${item.percent}%` : ""}` : ""}</span>{/if}{/snippet}
      {#if item.status === "downloading"}<progress aria-label={text("Current part progress", "Прогресс текущей части")} max="100" value={item.total > 0 ? item.percent : undefined}></progress><small>{bytes(item.downloaded)}{item.total > 0 ? ` / ${bytes(item.total)}` : ""}{item.speed > 0 ? ` · ${bytes(item.speed)}/${text("s", "с")}` : ""}{item.eta > 0 ? ` · ${Math.ceil(item.eta / 60)} ${text("min left", "мин осталось")}` : ""}</small>{/if}
      {#if active && item.status === "failed" && item.error}<ErrorNotice message={issue(item.error).message} action={{label:text("Retry", "Повторить"),run:() => action({type:"retry",id:item.id})}} />{/if}</RecordingCard>
    </li>
  {/each}</ul>
  {/each}
</section>

{#if pendingRemoval.length}
  <ModalDialog title={text("Delete offline files", "Удалить офлайн-файлы")} layoutKey="offline-file-removal" onclose={() => { if (!pending) pendingRemoval = []; }}>
    <p>{text(`Delete ${pendingRemoval.length} offline file(s) from this device? Positions, notes and bookmarks stay.`, `Удалить офлайн-файлы с устройства: ${pendingRemoval.length}? Позиции, заметки и закладки останутся.`)}</p>
    <ErrorNotice message={error} />
    {#snippet actions()}
      <UiButton tone="danger" label={text("Delete", "Удалить")} text={text("Delete", "Удалить")} disabled={pending} onclick={confirmRemoval} />
      <UiButton label={text("Cancel", "Отмена")} text={text("Cancel", "Отмена")} disabled={pending} onclick={() => pendingRemoval = []} />
    {/snippet}
  </ModalDialog>
{/if}

<style>
  .management { display: flex; align-items: center; flex-wrap: wrap; gap: 6px; }
  .download-cards { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 320px), 1fr)); gap: 8px; margin-top: 8px; }
  ul { list-style: none; padding: 0; margin: 0; }
  p, small { font-size: 12px; line-height: 1.45; color: var(--ui-text, #bbb); }
  .management { margin-top: 6px; }
  :global([data-ui-owner="AndroidDownloads"]) :global(.management .cleanup) { margin-left: auto; }

  p { margin: 8px 0; }
  small { color: #999; font-size: 11px; }
  .download-facts { display: block; text-align: right; font-variant-numeric: tabular-nums; }
  progress { display: block; width: 100%; height: 5px; margin: 8px 0 4px; accent-color: var(--ui-accent, #fec965); }
</style>
