<script lang="ts">
  import ErrorNotice from "./ErrorNotice.svelte";
  import { iconPaths } from "./icon-paths";
  import UiButton from "@karatala/ui-rachana/UiButton.svelte";
  import UiTextInput from "@karatala/ui-rachana/UiTextInput.svelte";
  import UiSegmentedGroup from "@karatala/ui-rachana/UiSegmentedGroup.svelte";
  import UiSegmentedButton from "@karatala/ui-rachana/UiSegmentedButton.svelte";
  import ModalDialog from "@karatala/ui-rachana/ModalDialog.svelte";
  import SegmentedControl from "./SegmentedControl.svelte";
  import { onMount, tick } from "svelte";
  import { sourceBridge, sourceErrorText } from "./source-client";
  import { sourceToolbar, sourceControlSize } from "./source-toolbar";
  import type { SourceCommand } from "./sources";
  import { noticeQueue } from "./notices";
  const russian = document.documentElement.lang === "ru";
  const text = (english: string, translation: string) => russian ? translation : english;
  let address = $state("");
  let pageUrl = $state("");
  let busy = $state(false);
  let ready = $state(false);
  let failure = $state("");
  let announcement = $state("");
  let audioOnly = $state<boolean>(sourceToolbar.defaultAudioOnly);
  let quality = $state<number>(sourceToolbar.defaultQuality);
  let width = $state(1000);
  let dialog = $state<"address" | "settings" | "help" | null>(null);
  let addressInput = $state<HTMLInputElement>();
  let overlayRequested = false;
  $effect(() => { if (!window.shravanamSources) return; const value = !!dialog || $noticeQueue.length > 0; if (value === overlayRequested) return; overlayRequested = value; void window.shravanamSources.command({ type: "toolbar-overlay", value }).catch(console.error); });
  const size = $derived(sourceControlSize(width).button);
  const iconSize = $derived(sourceControlSize(width).icon);
  const playable = $derived.by(() => {
    try {
      const url = new URL(pageUrl);
      if (url.protocol !== "https:" || url.username || url.password) return false;
      const videoId = url.hostname === "youtu.be" ? url.pathname.slice(1) : ["youtube.com", "www.youtube.com", "m.youtube.com"].includes(url.hostname) ? url.pathname === "/watch" ? url.searchParams.get("v") : /^\/(?:shorts|live|embed)\/([^/]+)$/.exec(url.pathname)?.[1] : null;
      return typeof videoId === "string" && /^[\w-]{11}$/.test(videoId);
    } catch { return false; }
  });
  async function closeDialog() {
    dialog = null;
  }
  async function openDialog(value: "address" | "settings" | "help") {
    failure = "";
    try {
      await window.shravanamSources?.command({ type: "toolbar-overlay", value: true });
      if (value === "address") address = pageUrl;
      dialog = value; await tick(); addressInput?.focus();
    } catch (error) { failure = sourceErrorText(error); }
  }
  async function action(command: SourceCommand) {
    if (busy && command.type !== "close-browser") return;
    busy = true; failure = "";
    try {
      const next = await sourceBridge()!.command(command);
      pageUrl = next.browser.url;
      if (command.type === "play") { audioOnly = command.audioOnly; announcement = text("Opened in player", "Открыто в плеере"); }
      if (command.type === "download") announcement = text("Download added to Library", "Загрузка добавлена в библиотеку");
      if (command.type === "navigate") await closeDialog();
    } catch (error) { failure = sourceErrorText(error); }
    finally { busy = false; }
  }
  onMount(() => {
    let active = true, polling = false;
    const refresh = async () => {
      const bridge = sourceBridge(); if (!bridge || polling || document.hidden) return;
      polling = true;
      try { const next = await bridge.getState(); if (active) { ready = true; pageUrl = next.browser.url; } }
      catch (error) { if (active) failure = sourceErrorText(error); }
      finally { polling = false; }
    };
    void refresh(); const timer = setInterval(() => void refresh(), 500);
    return () => { active = false; clearInterval(timer); };
  });
</script>

<div class="source-toolbar" bind:clientWidth={width} data-webview-drag-region="deep">
  <div class="controls" data-webview-drag-region="false">
    <UiSegmentedGroup label={text("Browser navigation", "Навигация браузера")}>
      <UiSegmentedButton label={text("Back", "Назад")} path={iconPaths.back} labelMode="icons" {size} {iconSize} disabled={!ready || busy} onclick={() => action({ type: "back" })} />
      <UiSegmentedButton label={text("Forward", "Вперёд")} path={iconPaths.browserForward} labelMode="icons" {size} {iconSize} disabled={!ready || busy} onclick={() => action({ type: "forward" })} />
      <UiSegmentedButton label={text("Reload", "Обновить")} path={iconPaths.refresh} labelMode="icons" {size} {iconSize} disabled={!ready || busy} onclick={() => action({ type: "reload" })} />
      <UiSegmentedButton label={text("Address or search", "Адрес или поиск")} path={iconPaths.search} labelMode="icons" {size} {iconSize} disabled={!ready || busy} onclick={() => openDialog("address")} />
      <UiSegmentedButton label={text("Open local files", "Открыть локальные файлы")} path={iconPaths.folderOpen} labelMode="icons" {size} {iconSize} disabled={!ready || busy} onclick={() => action({ type: "open-files" })} />
    </UiSegmentedGroup>
  </div>
  <span class="spacer"></span>
  <div class="controls" data-webview-drag-region="false"><UiSegmentedGroup label={text("Open in player", "Открыть в плеере")}>
    <UiSegmentedButton label={text("Listen", "Слушать")} path={iconPaths.volume} labelMode="icons" {size} {iconSize} active={playable && audioOnly} disabled={!ready || busy || !playable} onclick={() => action({ type: "play", audioOnly: true })} />
    <UiSegmentedButton label={text("Watch", "Смотреть")} path={iconPaths.watch} labelMode="icons" {size} {iconSize} active={playable && !audioOnly} disabled={!ready || busy || !playable} onclick={() => action({ type: "play", audioOnly: false })} />
  </UiSegmentedGroup></div>
  <span class="spacer"></span>
  <UiButton label={audioOnly ? text("Download audio", "Скачать аудио") : text("Download video", "Скачать видео")} data-webview-drag-region="false" variant="icon" path={iconPaths.download} {size} {iconSize} disabled={!ready || busy || !playable} onclick={() => action({ type: "download", url: "", audioOnly, quality })} />
  <span class="spacer"></span>
  <div class="controls" data-webview-drag-region="false">
    <UiButton label={text("Browser settings", "Настройки браузера")} variant="icon" path={iconPaths.settings} {size} {iconSize} disabled={!ready || busy} onclick={() => openDialog("settings")} />
    <UiButton label={text("Browser help", "Справка браузера")} variant="icon" path={iconPaths.help} {size} {iconSize} disabled={!ready || busy} onclick={() => openDialog("help")} />
    <UiButton label={text("Close browser", "Закрыть браузер")} variant="icon" path={iconPaths.close} {size} {iconSize} onclick={() => action({ type: "close-browser" })} />
  </div>
  <span class="announcement" role="status" aria-live="polite">{announcement}</span>
</div>
<ErrorNotice message={dialog ? "" : failure} />

{#if dialog === "address"}
<ModalDialog title={text("Address or search", "Адрес или поиск")} layoutKey="browser-address" onclose={closeDialog}>
  <form class="address-form" onsubmit={event => { event.preventDefault(); void action({ type: "navigate", address }); }}>
    <UiTextInput data-dialog-autofocus bind:input={addressInput} aria-label={text("HTTPS address or YouTube search", "HTTPS-адрес или поиск YouTube")} bind:value={address} required maxlength={2048} placeholder={text("Search YouTube or HTTPS address", "Поиск YouTube или HTTPS-адрес")} />
    <UiButton label={text("Open", "Открыть")} variant="icon" path={iconPaths.search} {size} {iconSize} disabled={busy || !address.trim()} type="submit" />
  </form>
  <ErrorNotice message={failure} />
</ModalDialog>
{:else if dialog === "settings"}
<ModalDialog title={text("Browser settings", "Настройки браузера")} layoutKey="browser-settings" onclose={closeDialog}>
  <SegmentedControl label={text("Download video quality", "Качество скачиваемого видео")} value={quality} options={[480,720,1080].map(value => ({ value, label: `${value}p` }))} onchange={value => quality = value} />
  <ErrorNotice message={failure} />
</ModalDialog>
{:else if dialog === "help"}
<ModalDialog title={text("Browser help", "Справка браузера")} layoutKey="browser-help" onclose={closeDialog}>
  <dl>
    <dt>{text("Navigation", "Навигация")}</dt><dd>{text("Arrows go back and forward. Refresh reloads the website. The magnifier opens an address or a YouTube search. The folder opens local files in the main player.", "Стрелки переходят назад и вперёд. Обновление перезагружает сайт. Лупа открывает адрес или поиск YouTube. Папка открывает локальные файлы в основном плеере.")}</dd>
    <dt>{text("Playback", "Воспроизведение")}</dt><dd>{text("Open one recorded YouTube video, then select the speaker or video icon. This opens it in the main player. These are the only playback-mode controls.", "Откройте отдельный записанный ролик YouTube, затем нажмите динамик или камеру. Ролик откроется в основном плеере. Эти кнопки выбирают режим воспроизведения.")}</dd>
    <dt>{text("Downloads and settings", "Загрузки и настройки")}</dt><dd>{text("Download saves the current video as audio or video according to the selected mode. Saved files are in Library → Downloads. The gear selects video quality. Site scripts are in the main Settings → Site scripts. Closing the browser keeps playback and downloads running.", "Скачивание сохраняет текущий ролик как аудио или видео по выбранному режиму. Файлы находятся в «Библиотека → Загрузки». Шестерёнка выбирает качество видео. Скрипты сайтов находятся в основных настройках. Закрытие браузера сохраняет воспроизведение и загрузки.")}</dd>
  </dl>
  <ErrorNotice message={failure} />
</ModalDialog>
{/if}

<style>
  :global(html:has(.source-toolbar)), :global(body:has(.source-toolbar)) { background: transparent; scrollbar-width: none; scrollbar-gutter: auto; }
  .source-toolbar{box-sizing:border-box;display:flex;align-items:center;gap:0;width:100%;height:48px;padding:4px;background:var(--ui-surface)}.controls{display:flex;align-items:center;flex:0 0 auto}.spacer{flex:1;min-width:4px;height:40px}.address-form{display:flex;align-items:center;gap:4px}.address-form :global(.ui-text-input){flex:1;min-width:0}dl{margin:0;line-height:1.5}dt{font-weight:600;margin-top:12px}dt:first-child{margin-top:0}dd{margin:4px 0 0;max-width:65ch}.announcement{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}
</style>
