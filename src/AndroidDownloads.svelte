<script lang="ts">
  import ErrorNotice from "./ErrorNotice.svelte";
  import { downloadFactsLabel } from "./download-facts";
  import RecordingCard from "./RecordingCard.svelte";
  import QueueItemMenu from "./QueueItemMenu.svelte";
  import { recordingCards, recordingCardData } from "./recording-card";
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
  import { androidPlayer, type AndroidDownloadsState, type AndroidDownloadCommand } from "./android-player";
  import type { PlaybackCommand, PlaybackState } from "./playback";
  import { groupDownloads, removableDownloads, validDownloadCommand } from "./offline-downloads";
  import TransferQueuePanel from "./TransferQueuePanel.svelte";
  import { backgroundWork, backgroundWorkAvailable, onBackgroundWorkChanged, type BackgroundWorkState } from "./background-client";
  import { canonicalTransferUrl, type TransferJob, type TransferUserCommand } from "./transfer-queue";

  let { link, sourceUrl, active, onplay, library = null, playback, onplaybackcommand, query = "", cardView = "compact", onread, onedit, onshare, onqueue, onlibraryrefresh }: { onqueue?: (mediaIds: string[], afterCurrent: boolean) => Promise<unknown>; onlibraryrefresh?: () => Promise<unknown>; query?: string; library?: Library | null; link: string; sourceUrl: string; active: boolean; onplay: (state: PlaybackState) => void; playback?: PlaybackState; onplaybackcommand?: (command: PlaybackCommand) => Promise<unknown>; cardView?: "compact" | "covers"; onread?: (mediaId: string, recordId?: string) => unknown; onedit?: (mediaId: string) => unknown; onshare?: (mediaId: string) => unknown } = $props();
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
  const groups = $derived(groupDownloads(visibleDownloads.filter(item => `${recordingCardData(cards, library, { url: item.url, title: item.title }).title} ${item.url}`.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()))));
  const removable = $derived(removableDownloads(downloads.items, downloads.activeId, downloads.playingId, undefined, downloads.playingSourceId).slice(0, 100));

  const bytes = (value: number) => value >= 1024 * 1024 ? `${(value / 1024 / 1024).toFixed(1)} MiB` : `${Math.round(value / 1024)} KiB`;
  const status = (value: string) => ({ queued: text("Queued", "В очереди"), waiting: text("Waiting", "Ожидание"), paused: text("Paused", "Пауза"), downloading: text("Downloading", "Загрузка"), finishing: text("Preparing file", "Подготовка файла"), cancelling: text("Cancelling", "Отмена"), cancelled: text("Cancelled", "Отменено"), interrupted: text("Interrupted", "Прервано"), ready: text("Available offline", "Доступно без сети"), failed: text("Failed", "Ошибка") })[value] ?? value;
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
  {#if background?.supported}<TransferQueuePanel queue={background.queue} {russian} {library} {query} {cardView} {onread} {onedit} {onshare} oncommand={queueAction} titleFor={queueTitle} disabled={pending} />{/if}

  {#if downloads.managementSupported}
    <div class="management">
      <UiCheckboxButton compact label={String(text("Save opened audio", "Сохранять аудио"))} checked={downloads.autoAudio ?? false} disabled={pending} onchange={checked => action({ type: "auto-audio", value: checked })} title={text("Save audio from opened YouTube links for fast seeking", "Сохранять аудио открываемых ссылок YouTube для быстрой перемотки")} />
      {#if sourceUrl}<UiButton label={String(text("Current audio", "Текущее аудио"))} type="button" disabled={pending || !background && downloads.activeId !== null} onclick={() => action({ type: "start", url: sourceUrl, audioOnly: true, quality: 720 })} path={iconPaths["download"]} text={String(text("Current audio", "Текущее аудио"))} />{/if}
      <UiButton label={String(text("Delete", "Удалить")) + String(removable.length)} type="button" class="cleanup" disabled={pending || !removable.length} onclick={() => remove(removable.map(item => item.id))} title={text("Favorites, active transfers and the opened copy stay", "Избранные, активные загрузки и открытая копия останутся")} path={iconPaths["delete"]} text={String(text("Delete", "Удалить")) + String(removable.length)} />
    </div>
  {/if}

  <ErrorNotice message={error} action={failureRetry ? {label:text("Retry", "Повторить"),run:failureRetry} : undefined} />
  {#if loaded && !downloads.items.length}<p>{text("No downloads", "Загрузок пока нет")}</p>{/if}
  {#each groups as group (group.sourceId)}
  <ul class="download-cards">{#each group.items as item (item.id)}{@const data = recordingCardData(cards, library, { url: item.url, title: group.title })}
    <li><RecordingCard data={{...data, video: !item.audioOnly}} view={cardView} {russian} {query} {onread}
      primary={item.status === "ready" ? {label:playbackCardAction(playback,{url:item.url},library) === "pause" ? text("Pause", "Пауза") : text("Play", "Воспроизвести"),path:iconPaths[playbackCardAction(playback,{url:item.url},library) === "pause" ? "pause" : "play"],disabled:pending || playback?.loading,run:() => open(item.id, item.audioOnly || playback?.audioOnly !== false)} : undefined}
      edit={onedit && data.mediaId ? {label:text("Edit recording", "Редактировать запись"),path:iconPaths.edit,disabled:pending,run:() => onedit?.(data.mediaId!)} : undefined}
      share={onshare && data.mediaId ? {label:text("Share texts and links", "Поделиться текстами и ссылками"),path:iconPaths.share,disabled:pending,run:() => onshare?.(data.mediaId!)} : undefined}>
      {#snippet secondary()}{#if onqueue && data.mediaId && item.status === "ready"}<QueueItemMenu {russian} {onqueue} mediaIds={[data.mediaId]} disabled={pending} />{/if}{/snippet}
      {#snippet actions()}
        {#if downloads.managementSupported}<UiButton label={(item.favorite ? text("Remove from favorites", "Убрать из избранного") : text("Add to favorites", "В избранное"))} type="button" class="favorite" data-icon-action active={(!!item.favorite)} title={item.favorite ? text("Remove from favorites", "Убрать из избранного") : text("Add to favorites", "В избранное")} disabled={pending} onclick={() => action({ type: "favorite", id: item.id, value: !item.favorite })} variant="icon" path={iconPaths["star"]} />{/if}
        {#if item.status !== "ready"}{#if downloads.activeId === item.id}<UiButton label={(text("Cancel", "Отмена"))} data-icon-action title={text("Cancel", "Отмена")} disabled={pending || item.status === "cancelling"} onclick={() => action({ type: "cancel", id: item.id })} variant="icon" path={iconPaths["close"]} />{:else}<UiButton label={(text("Retry", "Повторить"))} data-icon-action title={text("Retry", "Повторить")} disabled={pending || downloads.activeId !== null} onclick={() => action({ type: "retry", id: item.id })} variant="icon" path={iconPaths["refresh"]} />{/if}{/if}
        {#if downloads.managementSupported}<UiButton label={(text("Delete offline file", "Удалить офлайн-файл"))} type="button" data-icon-action title={item.favorite ? text("Remove from favorites first", "Сначала уберите из избранного") : item.id === downloads.playingId || item.sourceId === downloads.playingSourceId ? text("The opened recording is protected", "Открытая запись защищена") : text("Delete offline file", "Удалить офлайн-файл")} disabled={pending || !removableDownloads([item], downloads.activeId, downloads.playingId, undefined, downloads.playingSourceId).length} onclick={() => remove([item.id])} variant="icon" path={iconPaths["delete"]} />{/if}
      {/snippet}
      {#snippet footer()}{#if item.status === "ready"}<span class="download-facts">{downloadFactsLabel({ ...item, bytes: item.bytes ?? item.downloaded }, russian)}</span>{:else}<span aria-live="polite">{item.audioOnly ? text("Audio", "Аудио") : `≤${item.quality}p`} · {status(item.status)}{item.status === "downloading" && item.part > 0 ? ` · ${text("part", "часть")} ${item.part}${item.total > 0 ? `: ${item.percent}%` : ""}` : ""}</span>{/if}{/snippet}
      {#if item.status === "downloading"}<progress aria-label={text("Current part progress", "Прогресс текущей части")} max="100" value={item.total > 0 ? item.percent : undefined}></progress><small>{bytes(item.downloaded)}{item.total > 0 ? ` / ${bytes(item.total)}` : ""}{item.speed > 0 ? ` · ${bytes(item.speed)}/${text("s", "с")}` : ""}{item.eta > 0 ? ` · ${Math.ceil(item.eta / 60)} ${text("min left", "мин осталось")}` : ""}</small>{/if}
      {#if item.error}<ErrorNotice message={item.error === "missing" ? text("File is missing or changed. Retry to download it again.", "Файл недоступен или изменён. Нажмите «Повторить», чтобы скачать его снова.") : item.error === "storage" ? text("Cannot save the file. Check free storage and retry.", "Не удалось сохранить файл. Проверьте свободное место и повторите попытку.") : item.error === "background" ? text("Android could not start the transfer. Open the app and retry.", "Android не разрешил запустить загрузку. Откройте приложение и повторите попытку.") : text("Download failed. Check the connection, free storage, and video availability, then retry. Details are in Playback diagnostics.", "Загрузка не завершилась. Проверьте соединение, свободное место и доступность ролика, затем повторите попытку. Подробности есть в диагностике плеера.")} />{/if}</RecordingCard>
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
