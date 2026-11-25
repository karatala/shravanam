<script lang="ts">
  import Icon from "./Icon.svelte";
  import SegmentedControl from "./SegmentedControl.svelte";
  import { onMount } from "svelte";
  import { sourceBridge, sourceErrorText } from "./source-client";
  import type { SourceCommand, SourceState } from "./sources";
  import { releasePointerFocus } from "@karatala/dom-input";
  const russian = document.documentElement.lang === "ru";
  const text = (english: string, translation: string) => russian ? translation : english;
  const template = "// ==UserScript==\n// @name My site cleanup\n// @match https://www.youtube.com/*\n// @run-at document-end\n// @grant none\n// ==/UserScript==\n\n";
  let sources: SourceState = $state({ browser: { open: false, url: "", title: "" }, scripts: [], downloads: [] });
  let ready = $state(false);
  let busy = $state(false);
  let failure = $state("");
  let url = $state("");
  let audioOnly = $state(true);
  let quality = $state(720);
  let scriptName = $state("cleanup.user.js");
  let scriptSource = $state(template);
  let scriptId = $state<string | undefined>();
  let panel = $state<"downloads" | "scripts">("downloads");
  let scriptInput: HTMLInputElement;
  async function action(command: SourceCommand) {
    busy = true; failure = "";
    try {
      sources = await sourceBridge()!.command(command);
      if (sources.script) { scriptId = sources.script.id; scriptSource = sources.script.source; scriptName = `${sources.script.name.replace(/\.js$/, "")}.user.js`; }
      if (command.type === "import-script") { scriptId = undefined; scriptSource = template; scriptName = "cleanup.user.js"; }
    } catch (error) { failure = sourceErrorText(error); }
    finally { busy = false; }
  }
  async function loadScript(file?: File) {
    if (!file) return;
    try {
      if (!file.name.endsWith(".js") || file.size > 128 * 1024) throw new Error("Choose a .js file under 128 KiB, for example cleanup.user.js. / Выберите файл .js размером до 128 КиБ, например cleanup.user.js.");
      scriptSource = await file.text(); scriptName = file.name; scriptId = undefined; failure = "";
    } catch (error) { failure = sourceErrorText(error); }
    finally { scriptInput.value = ""; }
  }
  onMount(() => {
    let active = true;
    let polling = false;
    const refresh = async () => {
      const bridge = sourceBridge();
      if (!bridge || polling || document.hidden) return;
      polling = true;
      try { const next = await bridge.getState(); if (active) { sources = next; ready = true; } }
      catch (error) { if (active) failure = sourceErrorText(error); }
      finally { polling = false; }
    };
    void refresh();
    const timer = setInterval(() => void refresh(), 1000);
    return () => { active = false; clearInterval(timer); };
  });
  const status = (value: string) => ({ downloading: text("Downloading", "Скачивается"), ready: text("Ready offline", "Доступно без сети"), interrupted: text("Interrupted", "Прервано"), failed: text("Failed", "Ошибка") })[value] ?? value;
</script>

<section aria-label={text("Sources and downloads", "Источники и загрузки")}>
  <nav aria-label={text("Source tools", "Инструменты источников")}>
    <button type="button" class:active={panel === "downloads"} aria-pressed={panel === "downloads"} onclick={() => panel = "downloads"} onpointerup={releasePointerFocus}>{text("Downloads", "Загрузки")}{sources.downloads.length ? ` · ${sources.downloads.length}` : ""}</button>
    <button type="button" class:active={panel === "scripts"} aria-pressed={panel === "scripts"} onclick={() => panel = "scripts"} onpointerup={releasePointerFocus}>{text("Site scripts", "Скрипты сайтов")}{sources.scripts.length ? ` · ${sources.scripts.length}` : ""}</button>
  </nav>
  {#if failure}<p class="error" role="alert">{failure}</p>{/if}
  <div hidden={panel !== "downloads"}>
  <div class="actions">
    <button data-icon-action aria-label={text("Find on YouTube", "Найти на YouTube")} title={text("Find on YouTube", "Найти на YouTube")} type="button" disabled={!ready || busy} onclick={() => action({ type: "open-browser" })} onpointerup={releasePointerFocus}><Icon name="search" /></button>
    {#if sources.browser.open}<button data-icon-action aria-label={text("Close source browser", "Закрыть браузер источников")} title={text("Close source browser", "Закрыть браузер источников")} type="button" disabled={busy} onclick={() => action({ type: "close-browser" })} onpointerup={releasePointerFocus}><Icon name="close" /></button>{/if}
  </div>
  <form onsubmit={event => { event.preventDefault(); void action({ type: "download", url, audioOnly, quality }); }}>
    <label class="link">YouTube<input type="url" required maxlength="2048" bind:value={url} placeholder="https://www.youtube.com/watch?v=…" /></label>
    <SegmentedControl label={text("Download format", "Формат загрузки")} value={audioOnly} options={[{ value: true, label: text("Audio", "Аудио"), icon: "volume" }, { value: false, label: text("Video", "Видео"), icon: "watch" }]} onchange={value => audioOnly = value} />
    {#if !audioOnly}<SegmentedControl label={text("Maximum video quality", "Максимальное качество видео")} value={quality} options={[480, 720, 1080].map(height => ({ value: height, label: `≤${height}p` }))} onchange={value => quality = value} />{/if}
    <button data-icon-action aria-label={text("Download", "Скачать")} title={text("Download", "Скачать")} disabled={!ready || busy} onpointerup={releasePointerFocus}><Icon name="download" /></button>
  </form>
  {#if sources.downloads.length}<ul>{#each sources.downloads as item (item.id)}<li>
    <span class="download-name">{item.name}<small>{item.audioOnly ? text("Audio", "Аудио") : `≤${item.quality}p`} · {item.status === "downloading" && item.percent >= 100 ? text("Finishing", "Завершение") : status(item.status)}{item.status === "downloading" && item.percent < 100 ? ` ${Math.floor(item.percent)}%` : ""}</small></span>
    {#if item.status === "ready"}<button data-icon-action aria-label={text("Play offline", "Открыть без сети")} title={text("Play offline", "Открыть без сети")} disabled={busy} onclick={() => action({ type: "open-download", id: item.id })} onpointerup={releasePointerFocus}><Icon name="play" /></button>
    {:else if item.status === "downloading"}<button data-icon-action aria-label={text("Cancel", "Отмена")} title={text("Cancel", "Отмена")} disabled={busy} onclick={() => action({ type: "cancel-download", id: item.id })} onpointerup={releasePointerFocus}><Icon name="close" /></button>
    {:else}<button data-icon-action aria-label={text("Retry", "Повторить")} title={text("Retry", "Повторить")} disabled={busy} onclick={() => action({ type: "retry-download", id: item.id })} onpointerup={releasePointerFocus}><Icon name="refresh" /></button>{/if}
    {#if item.error}<p class="error">{sourceErrorText(new Error(item.error))}</p>{/if}
  </li>{/each}</ul>{/if}
  </div>
  <div hidden={panel !== "scripts"}>
    <p class="capabilities">@match · @exclude-match · @run-at · @grant none</p>
    <div class="actions"><button data-icon-action aria-label={text("Import .user.js", "Импорт .user.js")} title={text("Import .user.js", "Импорт .user.js")} type="button" disabled={busy} onclick={() => scriptInput.click()} onpointerup={releasePointerFocus}><Icon name="upload" /></button><button data-icon-action aria-label={text("New script", "Новый скрипт")} title={text("New script", "Новый скрипт")} type="button" disabled={busy} onclick={() => { scriptId = undefined; scriptSource = template; scriptName = "cleanup.user.js"; }} onpointerup={releasePointerFocus}><Icon name="plus" /></button></div>
    <input type="file" hidden accept=".js,text/javascript,application/javascript" bind:this={scriptInput} onchange={() => void loadScript(scriptInput.files?.[0])} />
    <form class="editor" onsubmit={event => { event.preventDefault(); void action({ type: "import-script", id: scriptId, name: scriptName, source: scriptSource }); }}>
      <label>{text("Filename", "Имя файла")}<input required maxlength="256" pattern=".+\.js" bind:value={scriptName} /></label>
      <textarea aria-label={text("Site JavaScript", "JavaScript для сайтов")} spellcheck="false" maxlength={128 * 1024} bind:value={scriptSource}></textarea>
      <button data-icon-action aria-label={text("Save and enable", "Сохранить и включить")} title={text("Save and enable", "Сохранить и включить")} disabled={!ready || busy} onpointerup={releasePointerFocus}><Icon name="save" /></button>
    </form>
    <ul>{#each sources.scripts as script (script.id)}<li><label><input type="checkbox" checked={script.enabled} disabled={busy} onchange={event => action({ type: "toggle-script", id: script.id, enabled: event.currentTarget.checked })} />{script.name}</label><span class="matches">{script.matches.join(", ")}</span><button data-icon-action aria-label={text("Edit", "Изменить")} title={text("Edit", "Изменить")} disabled={busy} onclick={() => action({ type: "read-script", id: script.id })} onpointerup={releasePointerFocus}><Icon name="edit" /></button></li>{/each}</ul>
  </div>
</section>

<style>
  button[data-icon-action] { display: inline-flex; align-items: center; justify-content: center; gap: 3px; min-width: 28px; height: 28px; padding: 3px; flex: 0 0 auto; }
  section { min-width: 0; }
  nav, form, .actions { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
  nav { margin-bottom: 6px; }
  form, .actions { margin-top: 8px; }
  button { min-height: 28px; padding: 4px 7px; border-radius: 4px; background: var(--ui-control-surface, #242424); font-size: 12px; }
  nav button { background: transparent; color: var(--ui-text-muted, #aaa); }
  nav button.active { color: var(--ui-accent, #fec965); background: var(--ui-subtle-surface, #29251c); }
  button:disabled { opacity: 0.5; cursor: default; }
  button:hover:where([data-ui-hover="true"] *):not(:disabled) { background: var(--ui-control-hover, #383838); }
  button:focus-visible, input:focus-visible, textarea:focus-visible { outline: 2px solid #fec965; outline-offset: 2px; }
  input:not([type="checkbox"]), textarea { box-sizing: border-box; min-height: 28px; padding: 5px 7px; background: var(--ui-control-surface, #242424); color: var(--ui-text-bright, #eee); border: none; border-radius: 4px; font-size: 12px; min-width: 0; }
  label { display: flex; align-items: center; gap: 6px; font-size: 12px; color: var(--ui-text-muted, #aaa); min-width: 0; }
  .link { flex: 1; min-width: 180px; }
  .link input { flex: 1; min-width: 0; }
  p, li { font-size: 12px; line-height: 1.45; color: var(--ui-text, #bbb); }
  p { margin: 8px 0; }
  ul { list-style: none; padding: 0; margin: 10px 0 0; }
  li { display: flex; flex-wrap: wrap; gap: 6px 10px; align-items: center; padding: 7px 0; overflow-wrap: anywhere; }
  li > .error { width: 100%; margin: 0; }
  .download-name { flex: 1; min-width: 180px; color: #ddd; }
  small { display: block; font-size: 11px; color: #999; }
  .matches { color: var(--ui-text-muted, #aaa); overflow-wrap: anywhere; }
  .editor { align-items: stretch; flex-direction: column; gap: 6px; }
  .editor label input { flex: 1; }
  textarea { width: 100%; min-height: 170px; resize: vertical; font-family: monospace; line-height: 1.45; }
  .editor button { align-self: start; }
  .error { color: #ffb3a7; }
</style>
