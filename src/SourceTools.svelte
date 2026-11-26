<script lang="ts">
  import { iconPaths } from "./icon-paths";
  import UiButton from "@karatala/ui-rachana/UiButton.svelte";
  import UiTextInput from "@karatala/ui-rachana/UiTextInput.svelte";
  import SegmentedControl from "./SegmentedControl.svelte";
  import { onMount } from "svelte";
  import { sourceBridge, sourceErrorText } from "./source-client";
  import type { SourceCommand } from "./sources";
  const russian = document.documentElement.lang === "ru";
  const text = (english: string, translation: string) => russian ? translation : english;
  let address = $state("");
  let title = $state("");
  let editing = $state(false);
  let busy = $state(false);
  let ready = $state(false);
  let failure = $state("");
  let audioOnly = $state(true);
  let quality = $state(720);
  async function action(command: SourceCommand) {
    busy = true; failure = "";
    try { await sourceBridge()!.command(command); }
    catch (error) { failure = sourceErrorText(error); }
    finally { busy = false; }
  }
  onMount(() => {
    let active = true;
    let polling = false;
    const refresh = async () => {
      const bridge = sourceBridge();
      if (!bridge || polling || document.hidden) return;
      polling = true;
      try { const state = await bridge.getState(); if (active) { ready = true; title = state.browser.title; if (!editing) address = state.browser.url; } }
      catch (error) { if (active) failure = sourceErrorText(error); }
      finally { polling = false; }
    };
    void refresh();
    const timer = setInterval(() => void refresh(), 500);
    return () => { active = false; clearInterval(timer); };
  });
</script>

<div class="source-toolbar">
  <form onsubmit={event => { event.preventDefault(); editing = false; void action({ type: "navigate", address }); }}>
    <UiButton label={(text("Back", "Назад"))} type="button" disabled={!ready || busy} data-icon-action title={text("Back", "Назад")} onclick={() => action({ type: "back" })} variant="icon" path={iconPaths["back"]} />
    <UiButton label={(text("Forward", "Вперёд"))} type="button" disabled={!ready || busy} data-icon-action title={text("Forward", "Вперёд")} onclick={() => action({ type: "forward" })} variant="icon" path={iconPaths["forward"]} />
    <UiButton label={(text("Reload", "Обновить"))} type="button" disabled={!ready || busy} data-icon-action title={text("Reload", "Обновить")} onclick={() => action({ type: "reload" })} variant="icon" path={iconPaths["refresh"]} />
    <UiTextInput aria-label={text("HTTPS address or YouTube search", "HTTPS-адрес или поиск YouTube")} bind:value={address} onfocus={() => editing = true} onblur={() => editing = false} placeholder={text("Search YouTube or enter an HTTPS address", "Поиск YouTube или HTTPS-адрес")} />
    <UiButton label={(text("Go", "Перейти"))} data-icon-action title={text("Go", "Перейти")} disabled={!ready || busy} type="submit" variant="icon" path={iconPaths["search"]} />
  </form>
  <div class="actions">
    <UiButton label={(text("Listen", "Слушать"))} data-icon-action title={text("Listen", "Слушать")} disabled={!ready || busy} onclick={() => action({ type: "play", audioOnly: true })} variant="icon" path={iconPaths["play"]} />
    <UiButton label={(text("Watch", "Смотреть"))} data-icon-action title={text("Watch", "Смотреть")} disabled={!ready || busy} onclick={() => action({ type: "play", audioOnly: false })} variant="icon" path={iconPaths["watch"]} />
    <SegmentedControl label={text("Download format", "Формат загрузки")} value={audioOnly} options={[{ value: true, label: text("Audio", "Аудио"), icon: "volume" }, { value: false, label: text("Video", "Видео"), icon: "watch" }]} onchange={value => audioOnly = value} />
    {#if !audioOnly}<SegmentedControl label={text("Maximum video quality", "Максимальное качество видео")} value={quality} options={[480, 720, 1080].map(height => ({ value: height, label: `≤${height}p` }))} onchange={value => quality = value} />{/if}
    <UiButton label={(text("Download", "Скачать"))} data-icon-action title={text("Download", "Скачать")} disabled={!ready || busy} onclick={() => action({ type: "download", url: "", audioOnly, quality })} variant="icon" path={iconPaths["download"]} />
    <span title={title}>{title}</span>
  </div>
  {#if failure}<p role="alert">{failure}</p>{/if}
</div>

<style>
  .source-toolbar { box-sizing: border-box; padding: 44px 12px 8px; height: 160px; background: #141414; overflow: auto; }
  form, .actions { display: flex; align-items: center; gap: 6px; margin-bottom: 8px; }

  span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--ui-text-muted, #aaa); font-size: 13px; }
  p { margin: 0; color: var(--ui-text, #bbb); font-size: 12px; }
  p[role="alert"] { color: #ffb3a7; }
</style>
