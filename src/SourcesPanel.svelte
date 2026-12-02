<script lang="ts">
  import { registerApplicationWriter } from "./application-writes";
  import ErrorNotice from "./ErrorNotice.svelte";
  import { downloadFactsLabel } from "./download-facts";
  import RecordingCard from "./RecordingCard.svelte";
  import { recordingCards, recordingCardData } from "./recording-card";
  import type { Library } from "./data/model";
  import { iconPaths } from "./icon-paths";
  import UiCheckboxButton from "@karatala/ui-rachana/UiCheckboxButton.svelte";
  import ModalDialog from "@karatala/ui-rachana/ModalDialog.svelte";
  import { validSourceIdRules } from "./source-file-id";
  import TextEditor from "./TextEditor.svelte";
  import UiButton from "@karatala/ui-rachana/UiButton.svelte";
  import UiTextInput from "@karatala/ui-rachana/UiTextInput.svelte";
  import { onMount, onDestroy } from "svelte";
  import { sourceBridge, sourceErrorText } from "./source-client";
  import type { SourceCommand, SourceState } from "./sources";
  import type { PlaybackCommand, PlaybackState } from "./playback";
  import { playbackCardAction } from "./playback-target";
  import DownloadIntake from "./DownloadIntake.svelte";
  let { view = "downloads", active = true, library = null, playback, onplaybackcommand, query = "", cardView = "compact", onread, onedit, onshare, onlibraryrefresh }: { onlibraryrefresh?: () => Promise<unknown>; query?: string; library?: Library | null; view?: "downloads" | "scripts"; active?: boolean; playback?: PlaybackState; onplaybackcommand?: (command: PlaybackCommand) => Promise<unknown>; cardView?: "compact" | "covers"; onread?: (mediaId: string, recordId?: string) => unknown; onedit?: (mediaId: string) => unknown; onshare?: (mediaId: string) => unknown } = $props();
  const cards = $derived(recordingCards(library));
  const russian = document.documentElement.lang === "ru";
  const text = (english: string, translation: string) => russian ? translation : english;
  const template = "// ==UserScript==\n// @name My site cleanup\n// @match https://www.youtube.com/*\n// @run-at document-end\n// @grant none\n// ==/UserScript==\n\n";
  let sources: SourceState = $state({ browser: { open: false, url: "", title: "" }, scripts: [], downloads: [] });
  let ready = $state(false);
  let rulesOpen = $state(false), rulesDraft = $state("");
  let registeredDownloads = "";
  $effect(() => {
    if (!active || !onlibraryrefresh) return;
    const readyIds = sources.downloads.filter(item => item.status === "ready").map(item => item.id).join(",");
    if (readyIds && readyIds !== registeredDownloads) void onlibraryrefresh();
    registeredDownloads = readyIds;
  });
  async function saveRules() {
    try {
      const rules: unknown = JSON.parse(rulesDraft);
      if (!validSourceIdRules(rules)) throw new Error();
      const bridge = sourceBridge();
      if (!bridge) return;
      sources = await bridge.command({type:"source-id-rules",rules});
      rulesOpen = false;
    } catch (problem) {
      failure = problem instanceof Error && problem.message.includes(" / ") ? sourceErrorText(problem) : text("Invalid rules. Use the example with unique prefixes.", "Неверные правила. Используйте пример и задайте разные префиксы.");
      failureRetry = saveRules;
    }
  }
  let busy = $state(false);
  let failure = $state("");
  let failureRetry = $state<() => Promise<void>>();
  let url = $state("");
  let scriptName = $state("cleanup.user.js");
  let scriptSource = $state(template);
  let scriptBaseline = $state(template), scriptFilenameBaseline = $state("cleanup.user.js");
  onDestroy(registerApplicationWriter(async () => { if (busy || scriptSource !== scriptBaseline || scriptName !== scriptFilenameBaseline) throw new Error(text("Save the site script before updating.", "Сохраните скрипт сайта перед обновлением.")); }));
  let scriptId = $state<string | undefined>();
  let scriptInput: HTMLInputElement;
  let mounted = false;
  let polling = false;
  async function refresh(force = false) {
    const bridge = sourceBridge();
    if (!mounted || !force && !active || !bridge || polling || document.hidden) return;
    polling = true;
    try { const next = await bridge.getState(); if (mounted) { sources = next; ready = true; } }
    catch (error) { if (mounted) { failure = sourceErrorText(error); failureRetry = retryRefresh; } }
    finally { polling = false; }
  }
  async function retryRefresh() { failure = ""; await refresh(true); }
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
  async function playDownload(item: SourceState["downloads"][number]) {
    const operation = playbackCardAction(playback, {url:item.url}, library);
    if (operation === "open" || !onplaybackcommand) { await action({type:"open-download",id:item.id}); return; }
    busy = true; failure = "";
    try { await onplaybackcommand({type:"pause",value:operation === "pause"}); } catch (problem) { failure = sourceErrorText(problem); failureRetry = () => playDownload(item); } finally { busy = false; }
  }
  onMount(() => {
    mounted = true;
    void refresh();
    const timer = setInterval(() => void refresh(), 1000);
    return () => { mounted = false; clearInterval(timer); };
  });
  const status = (value: string) => ({ queued: text("Queued", "В очереди"), downloading: text("Downloading", "Скачивается"), ready: text("Ready offline", "Доступно без сети"), interrupted: text("Interrupted", "Прервано"), failed: text("Failed", "Ошибка") })[value] ?? value;
</script>

<section aria-label={view === "scripts" ? text("Site scripts", "Скрипты сайтов") : text("Downloads", "Загрузки")}>
  <ErrorNotice message={failure} action={failureRetry ? {label:text("Retry", "Повторить"),run:failureRetry} : undefined} />
  {#if sources.idRules}<UiButton label={text("Filename source IDs", "ID источника в имени файла")} text={text("Filename IDs", "ID в именах")} path={iconPaths.settings} onclick={() => { rulesDraft = JSON.stringify(sources.idRules, null, 2); rulesOpen = true; }} />{/if}
  <div hidden={view !== "downloads"}>
  <DownloadIntake bind:url disabled={!ready || busy} {russian} ondownload={(address, choice) => action({type:"download",url:address,...choice})} />
  {#if sources.downloads.length}<ul class="download-cards">{#each sources.downloads.filter(item => `${recordingCardData(cards, library, { url: item.url, title: item.name }).title} ${item.url}`.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase())) as item (item.id)}{@const data = recordingCardData(cards, library, { url: item.url, title: item.name })}<li>
    <RecordingCard data={{...data, video: !item.audioOnly}} view={cardView} {russian} {query} {onread}
      primary={item.status === "ready" ? {label:playbackCardAction(playback,{url:item.url},library) === "pause" ? text("Pause", "Пауза") : text("Play", "Воспроизвести"),path:iconPaths[playbackCardAction(playback,{url:item.url},library) === "pause" ? "pause" : "play"],disabled:busy || playback?.loading,run:() => playDownload(item)} : undefined}
      edit={onedit && data.mediaId ? {label:text("Edit recording", "Редактировать запись"),path:iconPaths.edit,disabled:busy,run:() => onedit?.(data.mediaId!)} : undefined}
      share={onshare && data.mediaId ? {label:text("Share texts and links", "Поделиться текстами и ссылками"),path:iconPaths.share,disabled:busy,run:() => onshare?.(data.mediaId!)} : undefined}>
      {#snippet actions()}{#if item.status === "downloading" || item.status === "queued"}<UiButton label={text("Cancel", "Отмена")} disabled={busy} onclick={() => action({ type: "cancel-download", id: item.id })} variant="icon" path={iconPaths.close} />{:else if item.status !== "ready"}<UiButton label={text("Retry", "Повторить")} disabled={busy} onclick={() => action({ type: "retry-download", id: item.id })} variant="icon" path={iconPaths.refresh} />{/if}{/snippet}
      {#snippet footer()}{#if item.status === "ready"}<span class="download-facts">{downloadFactsLabel(item, russian)}</span>{:else}<span>{item.audioOnly ? text("Audio", "Аудио") : `≤${item.quality}p`} · {item.status === "downloading" && item.percent >= 100 ? text("Finishing", "Завершение") : status(item.status)}{item.status === "downloading" && item.percent < 100 ? ` ${Math.floor(item.percent)}%` : ""}</span>{/if}{/snippet}
    </RecordingCard>
    {#if item.error}<ErrorNotice message={sourceErrorText(new Error(item.error))} />{/if}
  </li>{/each}</ul>{:else}<p class="empty">{text("No downloads yet", "Загрузок пока нет")}</p>{/if}
  </div>
  <div hidden={view !== "scripts"}>
    <p class="capabilities">@match · @exclude-match · @run-at · @grant none</p>
    <div class="actions"><UiButton label={(text("Import .user.js", "Импорт .user.js"))} data-icon-action title={text("Import .user.js", "Импорт .user.js")} type="button" disabled={busy} onclick={() => scriptInput.click()} variant="icon" path={iconPaths["upload"]} /><UiButton label={(text("New script", "Новый скрипт"))} data-icon-action title={text("New script", "Новый скрипт")} type="button" disabled={busy} onclick={() => { scriptId = undefined; scriptSource = template; scriptBaseline = template; scriptName = "cleanup.user.js"; scriptFilenameBaseline = scriptName; }} variant="icon" path={iconPaths["plus"]} /></div>
    <input type="file" hidden accept=".js,text/javascript,application/javascript" bind:this={scriptInput} onchange={() => void loadScript(scriptInput.files?.[0])} />
    <form class="editor" onsubmit={event => { event.preventDefault(); void action({ type: "import-script", id: scriptId, name: scriptName, source: scriptSource }); }}>
      <label>{text("Filename", "Имя файла")}<UiTextInput required maxlength={256} pattern=".+\.js" bind:value={scriptName} disabled={busy} /></label>
      <TextEditor language="javascript" label={text("Site JavaScript", "JavaScript для сайтов")} rows={12} maxLength={128 * 1024} bind:value={scriptSource} disabled={busy} />
      <UiButton label={(text("Save and enable", "Сохранить и включить"))} data-icon-action title={text("Save and enable", "Сохранить и включить")} disabled={!ready || busy} type="submit" variant="icon" path={iconPaths["save"]} />
    </form>
    <ul>{#each sources.scripts as script (script.id)}<li><UiCheckboxButton compact label={String(script.name)} checked={(script.enabled)} disabled={busy} onchange={checked => action({ type: "toggle-script", id: script.id, enabled: checked })} /><span class="matches">{script.matches.join(", ")}</span><UiButton label={(text("Edit", "Изменить"))} data-icon-action title={text("Edit", "Изменить")} disabled={busy} onclick={() => action({ type: "read-script", id: script.id })} variant="icon" path={iconPaths["edit"]} /></li>{/each}</ul>
  </div>
</section>
{#if rulesOpen}<ModalDialog title={text("Filename source IDs", "ID источника в имени файла")} layoutKey="filename-source-ids" onclose={() => rulesOpen = false}>
  <p>{text('YouTube uses yt_ID. For another service, enter a hostname, prefix, and query parameter or zero-based path segment.', 'Для YouTube используется yt_ID. Для другого сервиса укажите домен, префикс и параметр запроса или номер части пути с нуля.')}</p>
  <code>[{"{"}"host":"example.org","prefix":"ex","segment":1{"}"}]</code>
  <TextEditor label={text("Filename rules", "Правила имён файлов")} language="json" rows={6} maxLength={8192} bind:value={rulesDraft} />
  <UiButton label={text("Save", "Сохранить")} text={text("Save", "Сохранить")} path={iconPaths.save} onclick={saveRules} />
</ModalDialog>{/if}
<style>
  section { min-width: 0; }
  form, .actions { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
  form, .actions { margin-top: 4px; }

  label { display: flex; align-items: center; gap: 6px; font-size: 12px; color: var(--ui-text-muted, #aaa); min-width: 0; }
  p, li { font-size: 12px; line-height: 1.45; color: var(--ui-text, #bbb); }
  p { margin: 8px 0; }
  ul { list-style: none; padding: 0; margin: 10px 0 0; }
  li { display: flex; flex-wrap: wrap; gap: 6px 10px; align-items: center; padding: 8px; background: var(--ui-subtle-surface); border-radius: 5px; margin-bottom: 6px; overflow-wrap: anywhere; }
  .download-cards { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 320px), 1fr)); gap: 8px; }
  .download-cards > li { display: block; padding: 0; margin: 0; background: transparent; }
  .matches { color: var(--ui-text-muted, #aaa); overflow-wrap: anywhere; }
  .editor { align-items: stretch; flex-direction: column; gap: 6px; }
  .empty, .capabilities { color: var(--ui-text-muted); }
  .download-facts { text-align: right; font-variant-numeric: tabular-nums; }
</style>
