<script lang="ts">
  import { localization } from "./localization";
  import type { LibraryView } from "./recording-card";
  import { sortLibraryItems, type LibrarySort } from "./library-sort";
  import { registerApplicationWriter } from "./application-writes";
  import ErrorNotice from "./ErrorNotice.svelte";
  import ConfirmButton from "./ConfirmButton.svelte";
  import { downloadFactsLabel } from "./download-facts";
  import RecordingCard from "./RecordingCard.svelte";
  import { recordingCards, recordingCardData } from "./recording-card";
  import type { Library } from "./data/model";
  import { iconPaths } from "./icon-paths";
  import UiCheckboxButton from "@karatala/ui-rachana/UiCheckboxButton.svelte";
  import TextEditor from "./TextEditor.svelte";
  import UiButton from "@karatala/ui/UiButton.svelte";
  import UiTextInput from "@karatala/ui-rachana/UiTextInput.svelte";
  import { onMount, onDestroy } from "svelte";
  import { Capacitor } from "@capacitor/core";
  import { sourceBridge, sourceErrorText, checkedSiteConfigSource } from "./source-client";
  import { builtinSiteConfigs } from "./sites/builtin";
  import type { SourceCommand, SourceState } from "./sources";
  import type { PlaybackCommand, PlaybackState } from "./playback";
  import { playbackCardAction } from "./playback-target";
  import { browserDownloadUrl, type DownloadChoice } from "./download-choice";
  import { downloadTransfer, type TransferItem } from "./recording-transfer";
  import DownloadGroupCard from "./DownloadGroupCard.svelte";
  import DownloadQueueSheet from "./DownloadQueueSheet.svelte";
  import { downloadWork, groupDownloadRows, isDownloadGroup, mediaByAddress, type DownloadGroup, type DownloadProgress } from "./download-groups";
  import { libraryPlaylistIndex } from "./library-playlists";
  import type { RecordingCardAction } from "./recording-card";
  import type { FileAction, TrashedFile } from "./storage-policy";
  let { sort = "default", view = "downloads", active = true, library = null, playback, onplaybackcommand, query = "", cardView = "compact", onread, onedit, onshare, onqueue, onlibraryrefresh, onplayplaylist, onopenplaylist }: { onplayplaylist?: (playlistId: string, mediaId: string) => unknown; onopenplaylist?: (playlistId: string) => unknown; onqueue?: (mediaIds: string[], afterCurrent: boolean) => Promise<unknown>; onlibraryrefresh?: () => Promise<unknown>; sort?: LibrarySort; query?: string; library?: Library | null; view?: "downloads" | "scripts"; active?: boolean; playback?: PlaybackState; onplaybackcommand?: (command: PlaybackCommand) => Promise<unknown>; cardView?: LibraryView; onread?: (mediaId: string, recordId?: string) => unknown; onedit?: (mediaId: string) => unknown; onshare?: (mediaId: string) => unknown } = $props();
  const cards = $derived(recordingCards(library));
  const russian = $derived($localization.language === "ru");
  const text = (english: string, translation: string) => russian ? translation : english;
  const downloadRows = $derived.by(() => {
    const title = (item: SourceState["downloads"][number]) => recordingCardData(cards, library, { url:item.url, title:item.name }).title;
    const search = query.trim().toLocaleLowerCase();
    const rows = downloads.filter(item => !search || (title(item) + " " + item.url).toLocaleLowerCase().includes(search));
    // The host works from the start of its list; the default view shows unfinished work in that order, then the newest.
    if (sort === "default") { const ids = new Set(ordered.map(item => item.id)); return [...ordered.filter(item => rows.includes(item)), ...rows.filter(item => !ids.has(item.id)).reverse()]; }
    return sortLibraryItems(rows, sort, title, russian, item => ({bytes:item.bytes}));
  });
  let sources: SourceState = $state({ browser: { open: false, url: "", title: "" }, scripts: [], downloads: [] });
  type Item = SourceState["downloads"][number];
  /** Files in Trash are on the Trash page. */
  const downloads = $derived(sources.downloads.filter(item => !item.trashedAt));
  const mediaFor = $derived(mediaByAddress(cards));
  const memberships = $derived(library ? libraryPlaylistIndex(library).memberships : undefined);
  const movable = $derived(sources.downloads.filter(item => ["queued", "paused"].includes(item.status)));
  /** Unfinished downloads in the order in which the host takes them. */
  const ordered = $derived([...sources.downloads.filter(item => item.status === "downloading"), ...movable]);
  const allPaused = $derived(ordered.length > 0 && ordered.every(item => item.status === "paused"));
  /** A search shows separate recordings; without it all downloads of one playlist are one card. */
  const entries = $derived(query.trim() ? downloadRows : groupDownloadRows(downloadRows, memberships, item => mediaFor(item.url)));
  let orderOpen = $state(false);
  async function control(command: "pause" | "resume" | "cancel" | "move", items: Item[], beforeId?: string | null) {
    if (items.length) await action({ type: "downloads-queue", action: command, ids: items.map(item => item.id), ...(command === "move" ? { beforeId: beforeId ?? null } : {}) });
    return !failure;
  }
  function groupActions(group: DownloadGroup<Item>): RecordingCardAction[] {
    const moving = group.rows.filter(item => movable.includes(item)), others = movable.filter(item => !group.rows.includes(item)), pending = group.rows.filter(item => ordered.includes(item));
    return [
      ...(onopenplaylist ? [{ label: text("Open playlist", "Открыть плейлист"), path: iconPaths.playlist, run: () => onopenplaylist!(group.playlist.id) }] : []),
      ...(moving.length && others.length ? [
        { label: text("Download first", "Скачать первым"), path: iconPaths.arrowUp, disabled: busy, run: () => control("move", moving, others[0].id) },
        { label: text("Download last", "Скачать последним"), path: iconPaths.arrowDown, disabled: busy, run: () => control("move", moving) }] : []),
      ...(pending.length ? [{ label: text("Cancel playlist download", "Отменить загрузку плейлиста"), path: iconPaths.close, disabled: busy, run: () => control("cancel", pending) }] : []),
    ].filter(item => !item.disabled);
  }
  const template = "// ==UserScript==\n// @name My site cleanup\n// @match https://www.youtube.com/*\n// @run-at document-end\n// @grant none\n// ==/UserScript==\n\n";
  let ready = $state(false);
  let registeredDownloads = "";
  $effect(() => {
    if (!onlibraryrefresh) return;
    const readyIds = downloads.filter(item => item.status === "ready").map(item => item.id).join(",");
    if (readyIds && readyIds !== registeredDownloads) void onlibraryrefresh();
    registeredDownloads = readyIds;
  });
  let busy = $state(false);
  let failure = $state("");
  let failureRetry = $state<() => Promise<void>>();
  let scriptName = $state("cleanup.user.js");
  let scriptSource = $state(template);
  let scriptBaseline = $state(template), scriptFilenameBaseline = $state("cleanup.user.js");
  onDestroy(registerApplicationWriter(async () => { if (busy || scriptSource !== scriptBaseline || scriptName !== scriptFilenameBaseline || configSource !== configBaseline) throw new Error(text("Save the site script or site parser before continuing.", "Сохраните скрипт или парсер сайта перед продолжением.")); }));
  const configTemplate = JSON.stringify({ format: 1, id: "example", name: "Example site", hosts: ["example.org"], auth: "none", item: { path: "^/audio/(\\d+)$", title: "jsonld:name", media: "jsonld:contentUrl" } }, null, 2);
  let configSource = $state(configTemplate), configBaseline = $state(configTemplate);
  let configInput: HTMLInputElement;
  const builtinConfigs = builtinSiteConfigs();
  function editConfig(source: string) { configSource = source; configBaseline = source; }
  async function saveConfig() {
    try { checkedSiteConfigSource(configSource); }
    catch (error) { failure = sourceErrorText(error); failureRetry = undefined; return; }
    const saved = configSource;
    await action({ type: "import-site-config", source: saved });
    if (!failure) configBaseline = saved;
  }
  async function loadConfig(file?: File) {
    if (!file) return;
    try {
      if (!file.name.endsWith(".json") || file.size > 64 * 1024) throw new Error("Choose a .json file under 64 KiB, for example audioveda.json. / Выберите файл .json размером до 64 КиБ, например audioveda.json.");
      configSource = await file.text(); failure = "";
    } catch (error) { failure = sourceErrorText(error); failureRetry = () => loadConfig(file); }
    finally { configInput.value = ""; }
  }
  let scriptId = $state<string | undefined>();
  let scriptInput: HTMLInputElement;
  let mounted = false;
  let polling = false;
  // A hidden panel still reads the list every five seconds, so cards show downloads that another window started. Android has no downloads here (AndroidDownloads.svelte has them), so its hidden panel reads only once.
  const readsHidden = Capacitor.getPlatform() !== "android";
  let refreshedAt = 0;
  // A failure from an earlier run stays on its card. Only a new failure opens a notice.
  let earlierFailures = $state.raw<ReadonlySet<string>>(new Set());
  async function refresh(force = false) {
    const bridge = sourceBridge();
    if (!mounted || !force && !active && !unfinished.length && (!readsHidden || Date.now() - refreshedAt < 5000) || !bridge || polling || document.hidden) return;
    polling = true;
    refreshedAt = Date.now();
    try { const next = await bridge.getState(); if (mounted) { if (!ready) earlierFailures = new Set(next.downloads.filter(item => item.error).map(item => item.id)); sources = next; ready = true; } }
    catch (error) { if (mounted) { failure = sourceErrorText(error); failureRetry = retryRefresh; } }
    finally { polling = false; }
  }
  async function retryRefresh() { failure = ""; await refresh(true); }
  /** Reads the list at once after another panel added a download, so the icons do not wait for the next poll. */
  export function refreshDownloads() { return refresh(true); }
  export function canDownload() { return ready && !busy; }
  /** Unfinished downloads keep the state polled also when the Downloads page is hidden, so the progress banner stays current. */
  const unfinished = $derived(sources.downloads.filter(item => item.status === "queued" || item.status === "downloading"));
  export function downloadProgress(): DownloadProgress | undefined {
    const item = unfinished.find(entry => entry.status === "downloading") ?? unfinished[0];
    return item ? { state: item.status === "downloading" ? "downloading" : "queued", remaining: unfinished.length, ...(item.status === "downloading" ? { percent: Math.min(100, Math.floor(item.percent)) } : {}), title: recordingCardData(cards, library, { url: item.url, title: item.name }).title } : undefined;
  }
  /** Size of the completed download of this web address, for recording cards whose library record has no file size. */
  /** Size, quality and bitrate of the ready download of a web address, for the file facts line of library cards. */
  export function readyFacts(url: string) {
    const key = browserDownloadUrl(url) ?? url;
    return downloads.find(item => item.status === "ready" && item.bytes && (browserDownloadUrl(item.url) ?? item.url) === key);
  }
  /** Every known download for the transfer icons, or undefined before the first read. */
  export function transferItems(): TransferItem[] | undefined { return ready ? downloads : undefined; }
  export function trashedFiles(): TrashedFile[] { return sources.downloads.flatMap(item => item.trashedAt ? [{ id: item.id, url: item.url, name: item.name, trashedAt: item.trashedAt, audioOnly: item.audioOnly, ...(item.bytes ? { bytes: item.bytes } : {}) }] : []); }
  /** Changes files for the Trash page, which shows a failure itself. */
  export async function changeFiles(change: FileAction, ids: string[]) { try { sources = await sourceBridge()!.command({ type: "download-files", action: change, ids }); } finally { await refresh(true); await onlibraryrefresh?.(); } }
  export async function download(url: string, choice: DownloadChoice) {
    if (!canDownload()) return false;
    await action({ type: "download", url, ...choice });
    return !failure;
  }
  $effect(() => { if (active) void refresh(); });
  async function action(command: SourceCommand) {
    if (busy) return;
    busy = true; failure = ""; failureRetry = undefined;
    try {
      sources = await sourceBridge()!.command(command);
      if (sources.script) { scriptId = sources.script.id; scriptSource = sources.script.source; scriptBaseline = scriptSource; scriptName = `${sources.script.name.replace(/\.js$/, "")}.user.js`; scriptFilenameBaseline = scriptName; }
      if (command.type === "import-script") { scriptId = undefined; scriptSource = template; scriptBaseline = template; scriptName = "cleanup.user.js"; scriptFilenameBaseline = scriptName; }
    } catch (error) { failure = sourceErrorText(error); failureRetry = () => action(command); }
    finally { busy = false; }
  }
  async function loadScript(file?: File) {
    if (!file) return;
    try {
      if (!file.name.endsWith(".js") || file.size > 128 * 1024) throw new Error("Choose a .js file under 128 KiB, for example cleanup.user.js. / Выберите файл .js размером до 128 КиБ, например cleanup.user.js.");
      scriptSource = await file.text(); scriptName = file.name; scriptId = undefined; failure = "";
    } catch (error) { failure = sourceErrorText(error); failureRetry = () => loadScript(file); }
    finally { scriptInput.value = ""; }
  }
  async function retryDownload(id: string) {
    earlierFailures = new Set([...earlierFailures].filter(entry => entry !== id));
    await action({ type: "retry-download", id });
  }
  /** A download that is not finished plays from its saved part, and the missing part comes from the network. */
  async function playDownload(item: SourceState["downloads"][number]) {
    const operation = playbackCardAction(playback, {url:item.url}, library);
    if (operation === "open" && item.status !== "ready" && onplaybackcommand) {
      busy = true; failure = "";
      try { await onplaybackcommand({type:"open-youtube",url:item.url,audioOnly:true}); } catch (problem) { failure = sourceErrorText(problem); failureRetry = () => playDownload(item); } finally { busy = false; }
      return;
    }
    if (operation === "open" || !onplaybackcommand) { await action({type:"open-download",id:item.id}); return; }
    busy = true; failure = "";
    try { await onplaybackcommand({type:"pause",value:operation === "pause"}); } catch (problem) { failure = sourceErrorText(problem); failureRetry = () => playDownload(item); } finally { busy = false; }
  }
  onMount(() => {
    mounted = true;
    void refresh(true);
    const timer = setInterval(() => void refresh(), 1000);
    return () => { mounted = false; clearInterval(timer); };
  });
  const status = (value: string) => ({ queued: text("Queued", "В очереди"), paused: text("Paused", "Пауза"), downloading: text("Downloading", "Скачивается"), ready: text("Ready offline", "Доступно без сети"), interrupted: text("Interrupted", "Прервано"), failed: text("Failed", "Ошибка") })[value] ?? value;
</script>

<section aria-label={view === "scripts" ? text("Site scripts", "Скрипты сайтов") : text("Downloads", "Загрузки")}>
  <ErrorNotice message={failure} action={failureRetry ? {label:text("Retry", "Повторить"),run:failureRetry} : undefined} />
  <div hidden={view !== "downloads"}>
  {#if ordered.length}<div class="queue-toolbar"><strong>{allPaused ? text("Queue paused", "Очередь: пауза") : text("Queue", "Очередь")} · {ordered.length}</strong><span></span>
    {#if ordered.length > 1}<UiButton size="medium" path={iconPaths.list} text={text("Order", "Порядок")} label={text("Change the download order", "Изменить порядок загрузок")} disabled={busy} onclick={() => { orderOpen = true; }} />{/if}
    <UiButton size="medium" variant="icon" path={iconPaths[allPaused ? "play" : "pause"]} label={allPaused ? text("Resume queue", "Продолжить очередь") : text("Pause queue", "Приостановить очередь")} disabled={busy} onclick={() => control(allPaused ? "resume" : "pause", ordered)} /></div>{/if}
  {#if entries.length}<div class="download-cards">{#each entries as entry (isDownloadGroup(entry) ? entry.key : entry.id)}
    {#if isDownloadGroup(entry)}
      <DownloadGroupCard playlist={entry.playlist} parts={entry.rows.map(item => ({ work: downloadWork(item.status), percent: item.percent }))} {cards} {russian} view={cardView} disabled={busy}
        onpause={() => control("pause", entry.rows.filter(item => ["queued", "downloading"].includes(item.status)))} onresume={() => control("resume", entry.rows.filter(item => ["paused", "failed", "interrupted"].includes(item.status)))}
        onplay={onplayplaylist ? () => { const saved = new Set(entry.rows.map(item => mediaFor(item.url))); return onplayplaylist!(entry.playlist.id, entry.playlist.mediaIds.find(mediaId => saved.has(mediaId)) ?? entry.playlist.mediaIds[0]); } : undefined} actions={groupActions(entry)}>
        {#snippet members(limit)}{#each entry.rows.slice(0, limit) as item (item.id)}{@render downloadCard(item)}{/each}{/snippet}
      </DownloadGroupCard>
    {:else}{@render downloadCard(entry)}{/if}
  {/each}</div>{:else}<p class="empty">{query.trim() ? text("No matching downloads", "Подходящих загрузок нет") : text("No downloads yet", "Загрузок пока нет")}</p>{/if}
  {#snippet downloadCard(item: Item)}{@const data = recordingCardData(cards, library, { url: item.url, title: item.name })}<div>
    <RecordingCard data={{...data, video: !item.audioOnly}} transfer={downloadTransfer(item)} fileFacts={item.status === "ready" ? downloadFactsLabel(item, russian) : undefined} view={cardView} {russian} {query} {onread}
      onqueue={onqueue && data.mediaId && item.status === "ready" ? afterCurrent => onqueue!([data.mediaId!], afterCurrent) : undefined} queueDisabled={busy}
      menuActions={item.status === "ready" ? [{ label:text("Move file to Trash", "Файл в корзину"), path:iconPaths.delete, disabled:busy, run:() => action({ type:"download-files", action:"trash", ids:[item.id] }).then(() => onlibraryrefresh?.()) }] : item.status === "paused" ? [
          { label:text("Resume download", "Продолжить загрузку"), path:iconPaths.play, disabled:busy, run:() => control("resume", [item]) },
          { label:text("Cancel download", "Отменить загрузку"), path:iconPaths.close, disabled:busy, run:() => control("cancel", [item]) }] : item.status === "downloading" || item.status === "queued"
        ? [{ label:text("Pause download", "Приостановить загрузку"), path:iconPaths.pause, disabled:busy, run:() => control("pause", [item]) }, { label:text("Cancel download", "Отменить загрузку"), path:iconPaths.close, disabled:busy, run:() => action({type:"cancel-download", id:item.id}) }]
        : [{ label:text("Retry download", "Повторить загрузку"), path:iconPaths.refresh, disabled:busy, run:() => retryDownload(item.id) }]}
      primary={item.status === "ready" || onplaybackcommand ? {label:playbackCardAction(playback,{url:item.url},library) === "pause" ? text("Pause", "Пауза") : text("Play", "Воспроизвести"),path:iconPaths[playbackCardAction(playback,{url:item.url},library) === "pause" ? "pause" : "play"],disabled:busy,run:() => playDownload(item)} : undefined}
      edit={onedit && data.mediaId ? {label:text("Edit recording", "Редактировать запись"),path:iconPaths.edit,disabled:busy,run:() => onedit?.(data.mediaId!)} : undefined}
      share={onshare && data.mediaId ? {label:text("Share texts and links", "Поделиться текстами и ссылками"),path:iconPaths.share,disabled:busy,run:() => onshare?.(data.mediaId!)} : undefined}>
      {#snippet footer()}{#if item.status !== "ready"}<span title={item.error ? sourceErrorText(new Error(item.error)) : undefined}>{item.audioOnly ? text("Audio", "Аудио") : `≤${item.quality}p`} · {item.status === "downloading" && item.percent >= 100 ? text("Finishing", "Завершение") : status(item.status)}{item.status === "downloading" && item.percent < 100 ? ` ${Math.floor(item.percent)}%` : ""}</span>{/if}{#if item.insecure}<span title={text("The site has no HTTPS, so this file came without encryption", "У сайта нет HTTPS, поэтому файл получен без шифрования")}> · {text("HTTP, no encryption", "HTTP, без шифрования")}</span>{/if}{/snippet}
    </RecordingCard>
    {#if item.error && !earlierFailures.has(item.id)}<ErrorNotice message={text("Not downloaded", "Не скачано") + `: ${data.title}. ` + sourceErrorText(new Error(item.error))} action={{ label:text("Retry", "Повторить"), run:() => retryDownload(item.id) }} />{/if}
  </div>{/snippet}
  </div>
  <div hidden={view !== "scripts"}>
    <p class="capabilities">@match · @exclude-match · @run-at · @grant none</p>
    <div class="actions"><UiButton size="medium" label={(text("Import .user.js", "Импорт .user.js"))} data-icon-action title={text("Import .user.js", "Импорт .user.js")} type="button" disabled={busy} onclick={() => scriptInput.click()} variant="icon" path={iconPaths["upload"]} /><UiButton size="medium" label={(text("New script", "Новый скрипт"))} data-icon-action title={text("New script", "Новый скрипт")} type="button" disabled={busy} onclick={() => { scriptId = undefined; scriptSource = template; scriptBaseline = template; scriptName = "cleanup.user.js"; scriptFilenameBaseline = scriptName; }} variant="icon" path={iconPaths["plus"]} /></div>
    <input type="file" hidden accept=".js,text/javascript,application/javascript" bind:this={scriptInput} onchange={() => void loadScript(scriptInput.files?.[0])} />
    <form class="editor" onsubmit={event => { event.preventDefault(); void action({ type: "import-script", id: scriptId, name: scriptName, source: scriptSource }); }}>
      <label>{text("Filename", "Имя файла")}<UiTextInput required maxlength={256} pattern=".+\.js" bind:value={scriptName} disabled={busy} /></label>
      <TextEditor language="javascript" label={text("Site JavaScript", "JavaScript для сайтов")} rows={12} maxLength={128 * 1024} bind:value={scriptSource} disabled={busy} />
      <UiButton size="medium" label={(text("Save and enable", "Сохранить и включить"))} data-icon-action title={text("Save and enable", "Сохранить и включить")} disabled={!ready || busy} type="submit" variant="icon" path={iconPaths["save"]} />
    </form>
    <ul>{#each sources.scripts as script (script.id)}<li><UiCheckboxButton compact label={String(script.name)} checked={(script.enabled)} disabled={busy} onchange={checked => action({ type: "toggle-script", id: script.id, enabled: checked })} /><span class="matches">{script.matches.join(", ")}</span><UiButton size="medium" label={(text("Edit", "Изменить"))} data-icon-action title={text("Edit", "Изменить")} disabled={busy} onclick={() => action({ type: "read-script", id: script.id })} variant="icon" path={iconPaths["edit"]} /></li>{/each}</ul>
    <h3>{text("Site parsers", "Парсеры сайтов")}</h3>
    <p class="capabilities">{text("JSON rules that read titles, media and transcripts from site pages. A config with a built-in id replaces the built-in one.", "Правила JSON, которые читают названия, медиа и расшифровки со страниц сайтов. Конфиг с id встроенного заменяет встроенный.")}</p>
    <div class="actions"><UiButton size="medium" label={text("Import .json", "Импорт .json")} data-icon-action title={text("Import .json", "Импорт .json")} type="button" disabled={busy} onclick={() => configInput.click()} variant="icon" path={iconPaths["upload"]} /><UiButton size="medium" label={text("New site parser", "Новый парсер сайта")} data-icon-action title={text("New site parser", "Новый парсер сайта")} type="button" disabled={busy} onclick={() => editConfig(configTemplate)} variant="icon" path={iconPaths["plus"]} /></div>
    <input type="file" hidden accept=".json,application/json" bind:this={configInput} onchange={() => void loadConfig(configInput.files?.[0])} />
    <form class="editor" onsubmit={event => { event.preventDefault(); void saveConfig(); }}>
      <TextEditor language="json" label={text("Site parser JSON", "JSON парсера сайта")} rows={12} maxLength={64 * 1024} bind:value={configSource} disabled={busy} />
      <UiButton size="medium" label={text("Save site parser", "Сохранить парсер сайта")} data-icon-action title={text("Save site parser", "Сохранить парсер сайта")} disabled={!ready || busy} type="submit" variant="icon" path={iconPaths["save"]} />
    </form>
    <ul>
      {#each sources.siteConfigs ?? [] as config (config.id)}<li><span>{config.name}</span><span class="matches">{config.hosts.join(", ")}</span><UiButton size="medium" label={text("Edit", "Изменить")} data-icon-action title={text("Edit", "Изменить")} disabled={busy} onclick={() => editConfig(config.source)} variant="icon" path={iconPaths["edit"]} /><ConfirmButton variant="icon" label={text("Remove", "Удалить")} path={iconPaths.delete} disabled={busy} message={text(`Delete the site parser “${config.name}”? A built-in parser with the same id works again.`, `Удалить парсер сайта «${config.name}»? Встроенный парсер с тем же id снова будет работать.`)} confirm={text("Delete", "Удалить")} run={() => action({ type: "remove-site-config", id: config.id })} /></li>{/each}
      {#each builtinConfigs.filter(config => !(sources.siteConfigs ?? []).some(user => user.id === config.id)) as config (config.id)}<li><span>{config.name}</span><span class="matches">{text("Built-in", "Встроенный")} · {config.hosts.join(", ")}</span><UiButton size="medium" label={text("Copy to editor", "Скопировать в редактор")} data-icon-action title={text("Copy to editor", "Скопировать в редактор")} disabled={busy} onclick={() => { configSource = JSON.stringify(config, null, 2); }} variant="icon" path={iconPaths["copy"]} /></li>{/each}
    </ul>
  </div>
</section>
{#if orderOpen}
  <DownloadQueueSheet ids={ordered.map(item => item.id)} activeId={ordered[0]?.status === "downloading" ? ordered[0].id : undefined} {russian} disabled={busy}
    describe={id => { const item = ordered.find(entry => entry.id === id); return item ? recordingCardData(cards, library, { url: item.url, title: item.name }) : { title: "", listenedSeconds: 0, resources: [] }; }}
    onmove={(id, beforeId) => control("move", ordered.filter(item => item.id === id), beforeId)} oncancel={ids => control("cancel", ordered.filter(item => ids.includes(item.id)))} onclose={() => { orderOpen = false; }} />
{/if}
<style>
  section { min-width: 0; }
  form, .actions { display: flex; flex-wrap: wrap; align-items: center; gap: var(--app-space-2); }
  form, .actions { margin-top: var(--app-space-1); }

  label { display: flex; align-items: center; gap: var(--app-space-2); font-size: var(--ui-font-normal); color: var(--karatala-color-muted); min-width: 0; }
  p, li { font-size: var(--ui-font-normal); line-height: 1.45; color: var(--karatala-color-text); }
  p { margin: var(--app-space-2) 0; }
  ul { list-style: none; padding: 0; margin: var(--app-space-2) 0 0; }
  li { display: flex; flex-wrap: wrap; gap: var(--app-space-2) var(--app-space-2); align-items: center; padding: var(--app-space-2); background: var(--karatala-color-surface); border-radius: var(--app-radius-control); margin-bottom: var(--app-space-2); overflow-wrap: anywhere; }
  .download-cards { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 320px), 1fr)); align-items: start; gap: var(--app-space-2); margin: 0; }
  .queue-toolbar { display: flex; align-items: center; gap: var(--app-space-1); margin: var(--app-space-2) 0; }
  .queue-toolbar span { flex: 1; }
  .queue-toolbar strong { font-size: var(--ui-font-normal); font-weight: 400; }
  h3 { margin: var(--app-space-4) 0 0; font-size: var(--ui-font-normal); text-transform: uppercase; color: var(--karatala-color-muted); }
  .matches { color: var(--karatala-color-muted); overflow-wrap: anywhere; }
  .editor { align-items: stretch; flex-direction: column; gap: var(--app-space-2); }
  .empty, .capabilities { color: var(--karatala-color-muted); }
</style>
