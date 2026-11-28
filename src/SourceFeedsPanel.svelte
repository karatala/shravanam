<script lang="ts">
  import { onMount, onDestroy } from "svelte";
  import UiButton from "@karatala/ui-rachana/UiButton.svelte";
  import UiTextInput from "@karatala/ui-rachana/UiTextInput.svelte";
  import UiCheckboxButton from "@karatala/ui-rachana/UiCheckboxButton.svelte";
  import UiSelect from "@karatala/ui-rachana/UiSelect.svelte";
  import UiHelp from "@karatala/ui-rachana/UiHelp.svelte";
  import ModalDialog from "@karatala/ui-rachana/ModalDialog.svelte";
  import SegmentedControl from "./SegmentedControl.svelte";
  import ErrorNotice from "./ErrorNotice.svelte";
  import RecordingCover from "./RecordingCover.svelte";
  import { recordingCover } from "./recording-cover";
  import { iconPaths } from "./icon-paths";
  import { registerApplicationWriter } from "./application-writes";
  import { requestFeeds, sourceFeedFailure } from "./source-feed-client";
  import { feedAddress, sourceFeeds, type FeedCommand } from "./source-feeds";
  import { defaultFeedSubscription, feedIntervals, type FeedSubscription } from "./source-feed-types";
  import type { FeedState } from "./source-feed-engine";
  import type { Library } from "./data/model";
  import { primaryRecords } from "./library";

  let { library, active, russian, onrefresh, onplay }: { library: Library | null; active: boolean; russian: boolean; onrefresh: () => Promise<unknown>; onplay: (mediaId: string, playlistId?: string) => Promise<unknown> } = $props();
  const text = (english: string, translation: string) => russian ? translation : english;
  let feedState = $state.raw<FeedState>({ supported: true, operation: null, feeds: [] });
  let url = $state("");
  let subscribe = $state(true);
  let busy = $state(false);
  let failure = $state("");
  let expanded = $state<string | null>(null);
  let limits = $state<Record<string, number>>({});
  let settings = $state<{ sourceId: string; subscription: FeedSubscription } | null>(null);
  let removing = $state<string | null>(null);
  let seenOperation = "";
  let polling = false;
  const importing = $derived(!!feedState.operation && ["queued", "running"].includes(feedState.operation.status));
  const sources = $derived(library ? sourceFeeds(library) : []);
  const records = $derived(library ? primaryRecords(library) : []);
  const status = $derived(importing ? text("Updating list…", "Обновление списка…") : feedState.operation?.status === "complete" ? text("List updated", "Список обновлён") : "");
  const itemTitle = (mediaId: string) => { const record = records.find(record => record.kind === "media" && record.id === mediaId); return record?.kind === "media" ? record.value.title : ""; };
  onDestroy(registerApplicationWriter(async () => { if (busy) throw new Error(text("Wait for the source action to finish.", "Дождитесь завершения действия с источником.")); }));

  async function accept(next: FeedState) {
    feedState = next;
    const operation = next.operation;
    const identity = operation ? `${operation.id}:${operation.status}:${operation.error}` : "";
    if (identity !== seenOperation) {
      seenOperation = identity;
      if (operation?.status === "complete" || operation?.status === "cancelled" || operation?.status === "queued" && operation.offset > 0) { await onrefresh(); expanded ??= operation.sourceId; }
      if (operation?.status === "failed") failure = sourceFeedFailure(operation.error, russian);
    }
  }
  async function poll() {
    if (polling || busy || !active || document.hidden) return;
    polling = true;
    try { await accept(await requestFeeds({ type: "state" })); }
    catch (error) { failure = sourceFeedFailure(error, russian); }
    finally { polling = false; }
  }
  $effect(() => { if (active) void poll(); });
  onMount(() => { const timer = setInterval(() => void poll(), 1500); return () => clearInterval(timer); });
  async function action(command: FeedCommand) {
    if (busy) return;
    busy = true; failure = "";
    try { await accept(await requestFeeds(command)); if (["configure", "remove"].includes(command.type)) await onrefresh(); }
    catch (error) { failure = sourceFeedFailure(error, russian); }
    finally { busy = false; }
  }
  async function importSource(event: SubmitEvent) {
    event.preventDefault();
    try { feedAddress(url); }
    catch { failure = sourceFeedFailure("format", russian); return; }
    await action({ type: "import", url, subscription: { ...defaultFeedSubscription, enabled: subscribe } });
  }
  async function play(mediaId: string, playlistId?: string) {
    try { await onplay(mediaId, playlistId); }
    catch { failure = text("Cannot play this recording. Check the connection and try again.", "Не удалось воспроизвести запись. Проверьте соединение и повторите."); }
  }
</script>

<section class="feeds" aria-label={text("Channels and playlists", "Каналы и плейлисты")}>
  <form class="import" onsubmit={importSource}>
    <UiTextInput type="url" aria-label={text("Channel or playlist link", "Ссылка на канал или плейлист")} placeholder={text("Channel or playlist link", "Ссылка на канал или плейлист")} bind:value={url} required maxlength={2048} />
    <UiButton label={text("Import list", "Импортировать список")} variant="icon" path={iconPaths.upload} type="submit" disabled={busy || importing || !url.trim()} />
  </form>
  <div class="toolbar">
    <UiCheckboxButton compact checked={subscribe} label={text("Subscribe", "Подписаться")} onchange={value => subscribe = value} />
    <span class="status" role="status">{status}</span>
    <span class="cancel-slot" class:inactive={!importing}><UiButton label={text("Cancel import", "Отменить импорт")} variant="icon" path={iconPaths.close} disabled={busy || !importing} onclick={() => action({ type: "cancel" })} /></span>
    <UiHelp label={text("Sources help", "Справка об источниках")} sections={[{ title: text("Import and subscriptions", "Импорт и подписки"), text: text("Use a public YouTube channel or playlist. Import proceeds in pages of 100, up to 5000 videos per source. Cancel keeps imported pages; Load more continues the list. The same video is stored once. Import does not start playback or download media. Subscriptions refresh the list in the background when the computer player is running, or when Android allows scheduled work. Enable audio or video downloads separately for future new videos. Removing a source keeps its recordings, playlists and notes.", "Вставьте ссылку на публичный канал или плейлист YouTube. Импорт идёт страницами по 100, до 5000 видео на источник. Отмена сохраняет полученные страницы; «Загрузить ещё» продолжает список. Одно видео хранится один раз. Импорт не запускает плеер и не скачивает медиа. Подписки обновляют список в фоне, пока плеер компьютера работает или Android разрешает отложенное задание. Аудио и видео новых записей можно включить отдельно. Удаление источника сохраняет записи, плейлисты и заметки.") }]} />
  </div>
  <div class="feed-list">
    {#each feedState.feeds as feed (feed.sourceId)}
      {@const source = sources.find(source => source.id === feed.sourceId)}
      <article>
        <h3>{feed.title}</h3>
        <div class="feed-meta"><span>{feed.imported}{feed.total === null ? "" : ` / ${feed.total}`} · {feed.subscription.enabled ? text("Subscribed", "Подписка") : text("List", "Список")}</span><div class="feed-actions">
          <UiButton label={text("Show recordings", "Показать записи") + ": " + feed.title} active={expanded === feed.sourceId} variant="icon" path={iconPaths.playlist} onclick={() => expanded = expanded === feed.sourceId ? null : feed.sourceId} />
          <UiButton label={text("Refresh list", "Обновить список") + ": " + feed.title} variant="icon" path={iconPaths.refresh} disabled={busy || importing} onclick={() => action({ type: "refresh", sourceId: feed.sourceId })} />
          <UiButton label={text("Subscription settings", "Настройки подписки") + ": " + feed.title} variant="icon" path={iconPaths.settings} disabled={busy} onclick={() => settings = { sourceId: feed.sourceId, subscription: { ...feed.subscription } }} />
          {#if source?.value.feed?.items[0]}<UiButton label={text("Play playlist", "Воспроизвести плейлист")} variant="icon" path={iconPaths.play} disabled={busy} onclick={() => play(source.value.feed!.items[0].mediaId, source.value.feed!.playlistId)} />{/if}
        </div></div>
        {#if expanded === feed.sourceId && source?.value.feed}
          <ul>{#each source.value.feed.items.slice(0, limits[feed.sourceId] ?? 20) as item (item.mediaId)}<li><RecordingCover src={recordingCover(library, { mediaId: item.mediaId, title: itemTitle(item.mediaId) })} /><span>{itemTitle(item.mediaId)}</span><UiButton label={text("Play", "Воспроизвести") + ": " + itemTitle(item.mediaId)} variant="icon" path={iconPaths.play} onclick={() => play(item.mediaId)} /></li>{/each}</ul>
          <div class="toolbar">{#if source.value.feed.items.length > (limits[feed.sourceId] ?? 20)}<UiButton label={text("Show more recordings", "Показать ещё записи")} text={text("More", "Ещё")} onclick={() => limits[feed.sourceId] = (limits[feed.sourceId] ?? 20) + 20} />{/if}<span class="spacer"></span>{#if feed.nextOffset !== null}<UiButton label={text("Import next page", "Импортировать следующую страницу")} text={text("Load more", "Загрузить ещё")} path={iconPaths.download} disabled={busy || importing} onclick={() => action({ type: "more", sourceId: feed.sourceId })} />{/if}</div>
        {/if}
      </article>
    {/each}
  </div>
  <ErrorNotice message={settings || removing ? "" : failure} />
</section>

{#if settings}
<ModalDialog title={text("Subscription", "Подписка")} layoutKey="source-subscription" onclose={() => settings = null}>
  <div class="settings">
    <UiCheckboxButton checked={settings.subscription.enabled} label={text("Check for new videos", "Проверять новые видео")} onchange={value => settings!.subscription.enabled = value} />
    <label>{text("Every", "Каждые")}<UiSelect label={text("Refresh interval", "Интервал проверки")} bind:value={settings.subscription.intervalHours}>{#each feedIntervals as hours}<option value={hours}>{hours} {text("h", "ч")}</option>{/each}</UiSelect></label>
    <SegmentedControl label={text("New videos", "Новые видео")} value={settings.subscription.autoDownload} options={[{ value: "off", label: text("List only", "Только список"), icon: "playlist" }, { value: "audio", label: text("Audio", "Аудио"), icon: "volume" }, { value: "video", label: text("Video", "Видео"), icon: "watch" }]} onchange={value => settings!.subscription.autoDownload = value} />
    {#if settings.subscription.autoDownload === "video"}<SegmentedControl label={text("Video quality", "Качество видео")} value={settings.subscription.quality} options={[480, 720, 1080].map(value => ({ value, label: `${value}p` }))} onchange={value => settings!.subscription.quality = value} />{/if}
    <div class="toolbar"><UiButton label={text("Remove source", "Удалить источник")} path={iconPaths.delete} variant="icon" disabled={busy} onclick={() => removing = settings!.sourceId} /><span class="spacer"></span><UiButton label={text("Apply subscription", "Применить подписку")} text={text("Apply", "Применить")} path={iconPaths.check} disabled={busy} onclick={async () => { const draft = settings!; await action({ type: "configure", sourceId: draft.sourceId, subscription: { ...draft.subscription, intervalHours: Number(draft.subscription.intervalHours) } }); if (!failure) settings = null; }} /></div>
  </div>
  <ErrorNotice message={failure} />
</ModalDialog>
{/if}
{#if removing}
<ModalDialog title={text("Remove source?", "Удалить источник?")} layoutKey="remove-source" onclose={() => removing = null}>
  <p>{text("Recordings, playlists and notes will stay in the library.", "Записи, плейлисты и заметки останутся в библиотеке.")}</p>
  <div class="toolbar"><UiButton label={text("Cancel", "Отмена")} text={text("Cancel", "Отмена")} onclick={() => removing = null} /><span class="spacer"></span><UiButton label={text("Remove source", "Удалить источник")} text={text("Remove", "Удалить")} path={iconPaths.delete} disabled={busy} onclick={async () => { await action({ type: "remove", sourceId: removing! }); if (!failure) { removing = null; settings = null; } }} /></div>
  <ErrorNotice message={failure} />
</ModalDialog>
{/if}

<style>
  .feeds{min-width:0}.import,.toolbar,.feed-actions,.feed-meta{display:flex;align-items:center;gap:4px}.import :global(.ui-text-input){flex:1;min-width:0}.toolbar{flex-wrap:wrap}.status{flex:1;min-width:0;height:1.4em;font-size:11px;color:var(--ui-text-muted);overflow:hidden}.cancel-slot{display:flex;width:26px}.inactive{visibility:hidden}.spacer{flex:1}.feed-list{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,340px),1fr));gap:8px;margin:8px 0}.feed-list article{min-width:0;padding:6px;background:var(--ui-subtle-surface);border-radius:4px}h3{margin:0 0 4px;font-size:13px;font-weight:500;overflow-wrap:anywhere}.feed-actions{flex:0 0 auto}.feed-meta>span{min-width:0;overflow-wrap:anywhere}.feed-meta{justify-content:space-between;font-size:11px;color:var(--ui-text-muted)}ul{list-style:none;padding:0;margin:4px 0}li{display:flex;align-items:center;gap:6px;margin:4px 0;min-width:0}li>span{flex:1;min-width:0;overflow-wrap:anywhere;font-size:12px}.settings{display:grid;gap:8px}.settings label{display:flex;justify-content:space-between;align-items:center;gap:8px}
</style>
