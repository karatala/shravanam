<script lang="ts">
  import { iconPaths } from "./icon-paths";
  import UiCheckboxButton from "@karatala/ui-rachana/UiCheckboxButton.svelte";
  import UiTextArea from "@karatala/ui-rachana/UiTextArea.svelte";
  import UiButton from "@karatala/ui-rachana/UiButton.svelte";
  import UiTextInput from "@karatala/ui-rachana/UiTextInput.svelte";
  import SegmentedControl from "./SegmentedControl.svelte";
  import { onMount } from "svelte";
  import { sourceBridge, sourceErrorText } from "./source-client";
  import type { SourceCommand, SourceState } from "./sources";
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
    <UiButton label={String(text("Downloads", "Загрузки")) + String(sources.downloads.length ? ` · ${sources.downloads.length}` : "")} type="button" active={panel === "downloads"} onclick={() => panel = "downloads"} text={String(text("Downloads", "Загрузки")) + String(sources.downloads.length ? ` · ${sources.downloads.length}` : "")} />
    <UiButton label={String(text("Site scripts", "Скрипты сайтов")) + String(sources.scripts.length ? ` · ${sources.scripts.length}` : "")} type="button" active={panel === "scripts"} onclick={() => panel = "scripts"} text={String(text("Site scripts", "Скрипты сайтов")) + String(sources.scripts.length ? ` · ${sources.scripts.length}` : "")} />
  </nav>
  {#if failure}<p class="error" role="alert">{failure}</p>{/if}
  <div hidden={panel !== "downloads"}>
  <div class="actions">
    <UiButton label={(text("Find on YouTube", "Найти на YouTube"))} data-icon-action title={text("Find on YouTube", "Найти на YouTube")} type="button" disabled={!ready || busy} onclick={() => action({ type: "open-browser" })} variant="icon" path={iconPaths["search"]} />
    {#if sources.browser.open}<UiButton label={(text("Close source browser", "Закрыть браузер источников"))} data-icon-action title={text("Close source browser", "Закрыть браузер источников")} type="button" disabled={busy} onclick={() => action({ type: "close-browser" })} variant="icon" path={iconPaths["close"]} />{/if}
  </div>
  <form onsubmit={event => { event.preventDefault(); void action({ type: "download", url, audioOnly, quality }); }}>
    <label class="link">YouTube<UiTextInput type="url" required maxlength={2048} bind:value={url} placeholder="https://www.youtube.com/watch?v=…" /></label>
    <SegmentedControl label={text("Download format", "Формат загрузки")} value={audioOnly} options={[{ value: true, label: text("Audio", "Аудио"), icon: "volume" }, { value: false, label: text("Video", "Видео"), icon: "watch" }]} onchange={value => audioOnly = value} />
    {#if !audioOnly}<SegmentedControl label={text("Maximum video quality", "Максимальное качество видео")} value={quality} options={[480, 720, 1080].map(height => ({ value: height, label: `≤${height}p` }))} onchange={value => quality = value} />{/if}
    <UiButton label={(text("Download", "Скачать"))} data-icon-action title={text("Download", "Скачать")} disabled={!ready || busy} type="submit" variant="icon" path={iconPaths["download"]} />
  </form>
  {#if sources.downloads.length}<ul>{#each sources.downloads as item (item.id)}<li>
    <span class="download-name">{item.name}<small>{item.audioOnly ? text("Audio", "Аудио") : `≤${item.quality}p`} · {item.status === "downloading" && item.percent >= 100 ? text("Finishing", "Завершение") : status(item.status)}{item.status === "downloading" && item.percent < 100 ? ` ${Math.floor(item.percent)}%` : ""}</small></span>
    {#if item.status === "ready"}<UiButton label={(text("Play offline", "Открыть без сети"))} data-icon-action title={text("Play offline", "Открыть без сети")} disabled={busy} onclick={() => action({ type: "open-download", id: item.id })} variant="icon" path={iconPaths["play"]} />
    {:else if item.status === "downloading"}<UiButton label={(text("Cancel", "Отмена"))} data-icon-action title={text("Cancel", "Отмена")} disabled={busy} onclick={() => action({ type: "cancel-download", id: item.id })} variant="icon" path={iconPaths["close"]} />
    {:else}<UiButton label={(text("Retry", "Повторить"))} data-icon-action title={text("Retry", "Повторить")} disabled={busy} onclick={() => action({ type: "retry-download", id: item.id })} variant="icon" path={iconPaths["refresh"]} />{/if}
    {#if item.error}<p class="error">{sourceErrorText(new Error(item.error))}</p>{/if}
  </li>{/each}</ul>{/if}
  </div>
  <div hidden={panel !== "scripts"}>
    <p class="capabilities">@match · @exclude-match · @run-at · @grant none</p>
    <div class="actions"><UiButton label={(text("Import .user.js", "Импорт .user.js"))} data-icon-action title={text("Import .user.js", "Импорт .user.js")} type="button" disabled={busy} onclick={() => scriptInput.click()} variant="icon" path={iconPaths["upload"]} /><UiButton label={(text("New script", "Новый скрипт"))} data-icon-action title={text("New script", "Новый скрипт")} type="button" disabled={busy} onclick={() => { scriptId = undefined; scriptSource = template; scriptName = "cleanup.user.js"; }} variant="icon" path={iconPaths["plus"]} /></div>
    <input type="file" hidden accept=".js,text/javascript,application/javascript" bind:this={scriptInput} onchange={() => void loadScript(scriptInput.files?.[0])} />
    <form class="editor" onsubmit={event => { event.preventDefault(); void action({ type: "import-script", id: scriptId, name: scriptName, source: scriptSource }); }}>
      <label>{text("Filename", "Имя файла")}<UiTextInput required maxlength={256} pattern=".+\.js" bind:value={scriptName} /></label>
      <UiTextArea aria-label={text("Site JavaScript", "JavaScript для сайтов")} spellcheck="false" maxlength={128 * 1024} bind:value={scriptSource} />
      <UiButton label={(text("Save and enable", "Сохранить и включить"))} data-icon-action title={text("Save and enable", "Сохранить и включить")} disabled={!ready || busy} type="submit" variant="icon" path={iconPaths["save"]} />
    </form>
    <ul>{#each sources.scripts as script (script.id)}<li><UiCheckboxButton compact label={String(script.name)} checked={(script.enabled)} disabled={busy} onchange={checked => action({ type: "toggle-script", id: script.id, enabled: checked })} /><span class="matches">{script.matches.join(", ")}</span><UiButton label={(text("Edit", "Изменить"))} data-icon-action title={text("Edit", "Изменить")} disabled={busy} onclick={() => action({ type: "read-script", id: script.id })} variant="icon" path={iconPaths["edit"]} /></li>{/each}</ul>
  </div>
</section>

<style>
  section { min-width: 0; }
  nav, form, .actions { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
  nav { margin-bottom: 6px; }
  form, .actions { margin-top: 8px; }

  label { display: flex; align-items: center; gap: 6px; font-size: 12px; color: var(--ui-text-muted, #aaa); min-width: 0; }
  .link { flex: 1; min-width: 180px; }
  p, li { font-size: 12px; line-height: 1.45; color: var(--ui-text, #bbb); }
  p { margin: 8px 0; }
  ul { list-style: none; padding: 0; margin: 10px 0 0; }
  li { display: flex; flex-wrap: wrap; gap: 6px 10px; align-items: center; padding: 7px 0; overflow-wrap: anywhere; }
  li > .error { width: 100%; margin: 0; }
  .download-name { flex: 1; min-width: 180px; color: #ddd; }
  small { display: block; font-size: 11px; color: #999; }
  .matches { color: var(--ui-text-muted, #aaa); overflow-wrap: anywhere; }
  .editor { align-items: stretch; flex-direction: column; gap: 6px; }

  .error { color: #ffb3a7; }
</style>
