<script lang="ts">
  import Icon from "./Icon.svelte";
  import SegmentedControl from "./SegmentedControl.svelte";
  import { onMount } from "svelte";
  import { sourceBridge, sourceErrorText } from "./source-client";
  import type { SourceCommand } from "./sources";
  import { releasePointerFocus } from "@karatala/dom-input";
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
    <button type="button" disabled={!ready || busy} data-icon-action title={text("Back", "Назад")} aria-label={text("Back", "Назад")} onclick={() => action({ type: "back" })} onpointerup={releasePointerFocus}><Icon name="back" /></button>
    <button type="button" disabled={!ready || busy} data-icon-action title={text("Forward", "Вперёд")} aria-label={text("Forward", "Вперёд")} onclick={() => action({ type: "forward" })} onpointerup={releasePointerFocus}><Icon name="forward" /></button>
    <button type="button" disabled={!ready || busy} data-icon-action title={text("Reload", "Обновить")} aria-label={text("Reload", "Обновить")} onclick={() => action({ type: "reload" })} onpointerup={releasePointerFocus}><Icon name="refresh" /></button>
    <input aria-label={text("HTTPS address or YouTube search", "HTTPS-адрес или поиск YouTube")} bind:value={address} onfocus={() => editing = true} onblur={() => editing = false} placeholder={text("Search YouTube or enter an HTTPS address", "Поиск YouTube или HTTPS-адрес")} />
    <button data-icon-action aria-label={text("Go", "Перейти")} title={text("Go", "Перейти")} disabled={!ready || busy} onpointerup={releasePointerFocus}><Icon name="search" /></button>
  </form>
  <div class="actions">
    <button data-icon-action aria-label={text("Listen", "Слушать")} title={text("Listen", "Слушать")} disabled={!ready || busy} onclick={() => action({ type: "play", audioOnly: true })} onpointerup={releasePointerFocus}><Icon name="play" /></button>
    <button data-icon-action aria-label={text("Watch", "Смотреть")} title={text("Watch", "Смотреть")} disabled={!ready || busy} onclick={() => action({ type: "play", audioOnly: false })} onpointerup={releasePointerFocus}><Icon name="watch" /></button>
    <SegmentedControl label={text("Download format", "Формат загрузки")} value={audioOnly} options={[{ value: true, label: text("Audio", "Аудио"), icon: "volume" }, { value: false, label: text("Video", "Видео"), icon: "watch" }]} onchange={value => audioOnly = value} />
    {#if !audioOnly}<SegmentedControl label={text("Maximum video quality", "Максимальное качество видео")} value={quality} options={[480, 720, 1080].map(height => ({ value: height, label: `≤${height}p` }))} onchange={value => quality = value} />{/if}
    <button data-icon-action aria-label={text("Download", "Скачать")} title={text("Download", "Скачать")} disabled={!ready || busy} onclick={() => action({ type: "download", url: "", audioOnly, quality })} onpointerup={releasePointerFocus}><Icon name="download" /></button>
    <span title={title}>{title}</span>
  </div>
  {#if failure}<p role="alert">{failure}</p>{/if}
</div>

<style>
  button[data-icon-action] { display: inline-flex; align-items: center; justify-content: center; gap: 3px; min-width: 28px; height: 28px; padding: 3px; flex: 0 0 auto; }
  .source-toolbar { box-sizing: border-box; padding: 44px 12px 8px; height: 160px; background: #141414; overflow: auto; }
  form, .actions { display: flex; align-items: center; gap: 6px; margin-bottom: 8px; }
  button { padding: 6px 10px; border-radius: 6px; background: #292929; white-space: nowrap; }
  button:disabled { opacity: 0.5; cursor: default; }
  button:hover:where([data-ui-hover="true"] *):not(:disabled) { background: var(--ui-control-hover, #383838); }
  button:focus-visible, input:focus-visible { outline: 2px solid #fec965; outline-offset: 2px; }
  input { padding: 6px; background: #292929; color: var(--ui-text-bright, #eee); border: none; border-radius: 4px; }
  input { flex: 1; min-width: 80px; }
  span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--ui-text-muted, #aaa); font-size: 13px; }
  p { margin: 0; color: var(--ui-text, #bbb); font-size: 12px; }
  p[role="alert"] { color: #ffb3a7; }
</style>
