<script lang="ts">
  import ErrorNotice from "./ErrorNotice.svelte";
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
  let pageUrl = $state("");
  let draftDirty = $state(false);
  const playable = $derived.by(() => {
    if (draftDirty) return false;
    try {
      const url = new URL(pageUrl);
      if (url.protocol !== "https:" || url.username || url.password) return false;
      const videoId = url.hostname === "youtu.be" ? url.pathname.slice(1) : ["youtube.com", "www.youtube.com", "m.youtube.com"].includes(url.hostname) ? url.pathname === "/watch" ? url.searchParams.get("v") : /^\/(?:shorts|live|embed)\/([^/]+)$/.exec(url.pathname)?.[1] : null;
      return typeof videoId === "string" && /^[\w-]{11}$/.test(videoId);
    } catch { return false; }
  });
  let editing = $state(false);
  let busy = $state(false);
  let ready = $state(false);
  let failure = $state("");
  let notice = $state("");
  let busyText = $state("");
  let audioOnly = $state(true);
  let quality = $state(720);
  async function action(command: SourceCommand) {
    busy = true; failure = ""; notice = "";
    busyText = command.type === "play" ? text("Opening in player…", "Открытие в плеере…") : command.type === "download" ? text("Starting download…", "Запуск загрузки…") : text("Opening page…", "Открытие страницы…");
    try {
      const state = await sourceBridge()!.command(command);
      pageUrl = state.browser.url;
      if (command.type === "download") notice = text("Download started. Library → Downloads.", "Загрузка начата. Библиотека → Загрузки.");
      if (command.type === "play") notice = text("Opened in player", "Открыто в плеере");
      if (["navigate", "back", "forward", "reload"].includes(command.type)) { draftDirty = false; address = pageUrl; }
    }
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
      try { const state = await bridge.getState(); if (active) { ready = true; pageUrl = state.browser.url; if (!editing && !draftDirty) address = pageUrl; } }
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
    <UiButton label={(text("Forward", "Вперёд"))} type="button" disabled={!ready || busy} data-icon-action title={text("Forward", "Вперёд")} onclick={() => action({ type: "forward" })} variant="icon" path={iconPaths.browserForward} />
    <UiButton label={(text("Reload", "Обновить"))} type="button" disabled={!ready || busy} data-icon-action title={text("Reload", "Обновить")} onclick={() => action({ type: "reload" })} variant="icon" path={iconPaths["refresh"]} />
    <UiTextInput aria-label={text("HTTPS address or YouTube search", "HTTPS-адрес или поиск YouTube")} bind:value={address} oninput={event => draftDirty = event.currentTarget.value !== pageUrl} onfocus={() => editing = true} onblur={() => editing = false} placeholder={text("Search YouTube or enter an HTTPS address", "Поиск YouTube или HTTPS-адрес")} />
    <UiButton label={(text("Go", "Перейти"))} data-icon-action title={text("Go", "Перейти")} disabled={!ready || busy} type="submit" variant="icon" path={iconPaths["search"]} />
  </form>
  <div class="actions">
    <SegmentedControl label={text("Playback and download format", "Формат воспроизведения и загрузки")} value={audioOnly} disabled={busy} options={[{ value: true, label: text("Audio", "Аудио"), icon: "volume" }, { value: false, label: text("Video", "Видео"), icon: "watch" }]} onchange={value => audioOnly = value} />
    <div class="play-actions">
    <UiButton label={audioOnly ? text("Play audio", "Слушать аудио") : text("Play video", "Смотреть видео")} disabled={!ready || busy || !playable} onclick={() => action({ type: "play", audioOnly })} variant="icon" path={iconPaths.play} />
    </div>
    <div class="download-actions">
    <div class="quality" class:inactive={audioOnly} aria-hidden={audioOnly} inert={audioOnly}><SegmentedControl label={text("Download video quality", "Качество скачиваемого видео")} value={quality} disabled={audioOnly || busy} options={[480, 720, 1080].map(height => ({ value: height, label: String(height), title: text(`Download video up to ${height}p`, `Скачать видео до ${height}p`) }))} onchange={value => quality = value} /></div>
    <UiButton label={audioOnly ? text("Download audio", "Скачать аудио") : text("Download video", "Скачать видео")} disabled={!ready || busy || !playable} onclick={() => action({ type: "download", url: "", audioOnly, quality })} variant="icon" path={iconPaths.download} />
    </div>
  </div>
  <ErrorNotice message={failure} />
  <p role="status" title={busy ? busyText : notice}>{busy ? busyText : notice}</p>
</div>

<style>
  .source-toolbar { box-sizing: border-box; padding: 4px 8px; height: 80px; background: var(--ui-surface); overflow: hidden; }
  form, .actions { display: flex; align-items: center; gap: 6px; margin-bottom: 2px; }
  .play-actions, .download-actions { display: flex; align-items: center; gap: 6px; }
  .download-actions { margin-left: auto; }
  .quality.inactive { visibility: hidden; }

  form :global(.ui-text-input) { flex: 1; min-width: 0; }
  p { margin: 0; height: 14px; line-height: 14px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; color: var(--ui-text, #bbb); font-size: 11px; }
</style>
