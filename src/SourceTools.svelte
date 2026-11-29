<script lang="ts">
  import ErrorNotice from "./ErrorNotice.svelte";
  import { iconPaths } from "./icon-paths";
  import UiButton from "@karatala/ui-rachana/UiButton.svelte";
  import UiTextInput from "@karatala/ui-rachana/UiTextInput.svelte";
  import UiSegmentedGroup from "@karatala/ui-rachana/UiSegmentedGroup.svelte";
  import UiSegmentedButton from "@karatala/ui-rachana/UiSegmentedButton.svelte";
  import UiMiniPopup from "@karatala/ui-rachana/UiMiniPopup.svelte";
  import ModalDialog from "@karatala/ui-rachana/ModalDialog.svelte";
  import { onMount, tick } from "svelte";
  import { sourceBridge, sourceErrorText } from "./source-client";
  import { sourceToolbar, sourceControlSize } from "./source-toolbar";
  import type { SourceCommand } from "./sources";
  import { noticeQueue, type NoticeAction } from "./notices";
  const russian = document.documentElement.lang === "ru";
  const text = (english: string, translation: string) => russian ? translation : english;
  let address = $state("");
  let pageUrl = $state("");
  let busy = $state(false);
  let ready = $state(false);
  let failure = $state("");
  let failedCommand = $state<SourceCommand | null>(null);
  let announcement = $state("");
  let audioOnly = $state<boolean>(sourceToolbar.defaultAudioOnly);
  let quality = $state<number>(sourceToolbar.defaultQuality);
  let width = $state(1000);
  let helpOpen = $state(false);
  let qualityOpen = $state(false);
  let qualityAnchor = $state<HTMLElement>();
  let qualityKeyboard = $state(false);
  let addressExpanded = $state(false);
  let addressDirty = $state(false);
  let addressInput = $state<HTMLInputElement>();
  let overlayRequested = false;
  $effect(() => { if (!window.shravanamSources) return; const value = helpOpen || qualityOpen || $noticeQueue.length > 0; if (value === overlayRequested) return; overlayRequested = value; void window.shravanamSources.command({ type: "toolbar-overlay", value }).catch(console.error); });
  const size = $derived(sourceControlSize(width).button);
  const iconSize = $derived(sourceControlSize(width).icon);
  const inlineAddress = $derived(width >= sourceToolbar.addressInlineAt);
  const failureAction = $derived.by((): NoticeAction => {
    const captured = failedCommand;
    return captured && captured.type !== "close-browser" && captured.type !== "navigate" ? { label: text("Retry", "Повторить"), run: () => action(captured) } : { label: text("Address", "Адрес"), run: openAddress };
  });
  const playable = $derived.by(() => {
    try {
      const url = new URL(pageUrl);
      if (url.protocol !== "https:" || url.username || url.password) return false;
      const videoId = url.hostname === "youtu.be" ? url.pathname.slice(1) : ["youtube.com", "www.youtube.com", "m.youtube.com"].includes(url.hostname) ? url.pathname === "/watch" ? url.searchParams.get("v") : /^\/(?:shorts|live|embed)\/([^/]+)$/.exec(url.pathname)?.[1] : null;
      return typeof videoId === "string" && /^[\w-]{11}$/.test(videoId);
    } catch { return false; }
  });
  function observeAddress(value: string) { pageUrl = value; if (!addressDirty) address = value; }
  function closeAddress() { addressExpanded = false; addressInput?.blur(); }
  async function openAddress() { addressExpanded = true; await tick(); addressInput?.focus(); addressInput?.select(); }
  async function openHelp() {
    failure = "";
    try {
      await window.shravanamSources?.command({ type: "toolbar-overlay", value: true });
      helpOpen = true;
    } catch (error) { failure = sourceErrorText(error); }
  }
  async function openQuality(event: MouseEvent) {
    const anchor = event.currentTarget as HTMLElement, keyboard = event.detail === 0;
    failure = "";
    try { await window.shravanamSources?.command({ type: "toolbar-overlay", value: true }); qualityAnchor = anchor; qualityKeyboard = keyboard; qualityOpen = !qualityOpen; }
    catch (error) { failure = sourceErrorText(error); }
  }
  function addressKey(event: KeyboardEvent) { if (event.key === "Escape" && !event.defaultPrevented && !inlineAddress && addressExpanded) { event.preventDefault(); event.stopPropagation(); closeAddress(); } }
  async function action(command: SourceCommand) {
    if (busy && command.type !== "close-browser") return;
    busy = true; failure = ""; failedCommand = null;
    try {
      const next = await sourceBridge()!.command(command);
      observeAddress(next.browser.url);
      if (command.type === "play") { audioOnly = command.audioOnly; announcement = text("Opened in player", "Открыто в плеере"); }
      if (command.type === "download") announcement = text("Download added to Library", "Загрузка добавлена в библиотеку");
      if (command.type === "navigate") { addressDirty = false; address = next.browser.url; closeAddress(); }
    } catch (error) { failedCommand = command; failure = sourceErrorText(error); }
    finally { busy = false; }
  }
  onMount(() => {
    let active = true, polling = false;
    const refresh = async () => {
      const bridge = sourceBridge(); if (!bridge || polling || document.hidden) return;
      polling = true;
      try { const next = await bridge.getState(); if (active) { ready = true; observeAddress(next.browser.url); if (!failedCommand) failure = ""; } }
      catch (error) { if (active && !failedCommand) failure = sourceErrorText(error); }
      finally { polling = false; }
    };
    void refresh(); const timer = setInterval(() => void refresh(), 500);
    return () => { active = false; clearInterval(timer); };
  });
</script>

<svelte:window onkeydown={addressKey} />

{#snippet addressField()}
  <UiTextInput bind:input={addressInput} aria-label={text("HTTPS address or YouTube search", "HTTPS-адрес или поиск YouTube")} value={address} oninput={event => { address = event.currentTarget.value; addressDirty = true; }} required maxlength={2048} placeholder={text("Search YouTube or HTTPS address", "Поиск YouTube или HTTPS-адрес")} />
{/snippet}

<div class="source-toolbar" bind:clientWidth={width} style:--source-spacer={`${iconSize}px`} data-webview-drag-region="deep">
  {#if !inlineAddress && addressExpanded}
  <form class="address-row" data-webview-drag-region="false" onsubmit={event => { event.preventDefault(); void action({ type: "navigate", address }); }}>
    {@render addressField()}
    <UiButton label={text("Search or open address", "Найти или открыть адрес")} variant="icon" path={iconPaths.search} {size} {iconSize} disabled={busy || !address.trim()} type="submit" />
    <UiButton label={text("Close address", "Закрыть адрес")} variant="icon" path={iconPaths.close} {size} {iconSize} onclick={closeAddress} />
  </form>
  {:else}
  <div class="controls navigation" class:wide={inlineAddress} data-webview-drag-region="false">
    <UiSegmentedGroup label={text("Browser navigation", "Навигация браузера")} appearance="plain">
      <UiSegmentedButton label={text("Back", "Назад")} path={iconPaths.back} labelMode="icons" {size} {iconSize} disabled={!ready || busy} onclick={() => action({ type: "back" })} />
      <UiSegmentedButton label={text("Forward", "Вперёд")} path={iconPaths.browserForward} labelMode="icons" {size} {iconSize} disabled={!ready || busy} onclick={() => action({ type: "forward" })} />
      <UiSegmentedButton label={text("Reload", "Обновить")} path={iconPaths.refresh} labelMode="icons" {size} {iconSize} disabled={!ready || busy} onclick={() => action({ type: "reload" })} />
      {#if inlineAddress}<form class="inline-address" onsubmit={event => { event.preventDefault(); void action({ type: "navigate", address }); }}>{@render addressField()}<UiButton label={text("Search or open address", "Найти или открыть адрес")} variant="icon" path={iconPaths.search} {size} {iconSize} disabled={!ready || busy || !address.trim()} type="submit" /></form>
      {:else}<UiSegmentedButton label={text("Address or search", "Адрес или поиск")} path={iconPaths.search} labelMode="icons" {size} {iconSize} disabled={!ready || busy} onclick={openAddress} />{/if}
      <UiSegmentedButton label={text("Open local files", "Открыть локальные файлы")} path={iconPaths.folderOpen} labelMode="icons" {size} {iconSize} disabled={!ready || busy} onclick={() => action({ type: "open-files" })} />
    </UiSegmentedGroup>
  </div>
  <span class="spacer"></span>
  <div class="controls" data-webview-drag-region="false"><UiSegmentedGroup label={text("Open in player", "Открыть в плеере")} appearance="plain">
    <UiSegmentedButton label={text("Listen", "Слушать")} path={iconPaths.volume} labelMode="icons" {size} {iconSize} active={audioOnly} disabled={!ready || busy || !playable} onclick={() => action({ type: "play", audioOnly: true })} />
    <UiSegmentedButton label={text("Watch", "Смотреть")} path={iconPaths.watch} labelMode="icons" {size} {iconSize} active={!audioOnly} disabled={!ready || busy || !playable} onclick={() => action({ type: "play", audioOnly: false })} />
  </UiSegmentedGroup></div>
  <span class="spacer"></span>
  <UiButton label={audioOnly ? text("Download audio", "Скачать аудио") : text("Download video", "Скачать видео")} data-webview-drag-region="false" variant="icon" path={iconPaths.download} {size} {iconSize} disabled={!ready || busy || !playable} onclick={() => action({ type: "download", url: "", audioOnly, quality })} />
  <span class="spacer"></span>
  <div class="controls" data-webview-drag-region="false">
    <UiButton label={text("Browser settings", "Настройки браузера")} variant="icon" path={iconPaths.settings} {size} {iconSize} disabled={!ready || busy} onclick={openQuality} />
    <UiButton label={text("Browser help", "Справка браузера")} variant="icon" path={iconPaths.help} {size} {iconSize} disabled={!ready || busy} onclick={openHelp} />
    <UiButton label={text("Close browser", "Закрыть браузер")} variant="icon" path={iconPaths.close} {size} {iconSize} onclick={() => action({ type: "close-browser" })} />
  </div>
  {/if}
  <span class="announcement" role="status" aria-live="polite">{announcement}</span>
</div>
<ErrorNotice message={helpOpen ? "" : failure} action={failureAction} />

<UiMiniPopup bind:open={qualityOpen} anchorElement={qualityAnchor} label={text("Download video quality", "Качество скачиваемого видео")} width={204} align="end" initialFocus={'button[aria-pressed="true"]'} restoreFocus={qualityKeyboard}>
  <UiSegmentedGroup label={text("Download video quality", "Качество скачиваемого видео")} appearance="plain">
    {#each sourceToolbar.qualities as value}<UiSegmentedButton label={`${value}p`} text={`${value}p`} active={quality === value} onclick={() => { quality = value; qualityOpen = false; if (qualityKeyboard) qualityAnchor?.focus({ preventScroll: true }); }} />{/each}
  </UiSegmentedGroup>
</UiMiniPopup>
{#if helpOpen}
<ModalDialog title={text("Browser help", "Справка браузера")} layoutKey="browser-help" onclose={() => helpOpen = false}>
  <dl>
    <dt>{text("Navigation", "Навигация")}</dt><dd>{text("Arrows go back and forward. Refresh reloads the website. On a narrow screen, the magnifier replaces this row with an address field. Enter an HTTPS address or a YouTube search and press Search. Close or Escape keeps the draft without opening it. The folder opens local files in the main player.", "Стрелки переходят назад и вперёд. Обновление перезагружает сайт. На узком экране лупа заменяет эту строку полем адреса. Введите HTTPS-адрес или запрос YouTube и нажмите поиск. Закрытие или Escape сохраняет черновик без перехода. Папка открывает локальные файлы в основном плеере.")}</dd>
    <dt>{text("Playback", "Воспроизведение")}</dt><dd>{text("Open one recorded YouTube video, then select the speaker or video icon. This opens it in the main player. These are the only playback-mode controls.", "Откройте отдельный записанный ролик YouTube, затем нажмите динамик или камеру. Ролик откроется в основном плеере. Эти кнопки выбирают режим воспроизведения.")}</dd>
    <dt>{text("Downloads and settings", "Загрузки и настройки")}</dt><dd>{text("Download saves the current video as audio or video according to the selected mode. Saved files are in Library → Downloads. The gear selects video quality. Site scripts are in the main Settings → Site scripts. Closing the browser keeps playback and downloads running.", "Скачивание сохраняет текущий ролик как аудио или видео по выбранному режиму. Файлы находятся в «Библиотека → Загрузки». Шестерёнка выбирает качество видео. Скрипты сайтов находятся в основных настройках. Закрытие браузера сохраняет воспроизведение и загрузки.")}</dd>
  </dl>
  <ErrorNotice message={failure} action={failureAction} />
</ModalDialog>
{/if}

<style>
  :global(html:has(.source-toolbar)), :global(body:has(.source-toolbar)) { background: transparent; scrollbar-width: none; scrollbar-gutter: auto; }
  .source-toolbar{box-sizing:border-box;display:flex;align-items:center;gap:0;width:100%;height:48px;padding:4px;background:var(--ui-surface)}.controls{display:flex;align-items:center;flex:0 0 auto}.spacer{flex:1 1 4px;min-width:4px;max-width:var(--source-spacer);height:40px}.address-row,.inline-address{display:flex;align-items:center;gap:0;min-width:0;margin:0}.address-row{width:100%}.address-row :global(.ui-text-input),.inline-address :global(.ui-text-input){flex:1;min-width:0}.navigation.wide{flex:1;min-width:0}.navigation.wide :global(.ui-segmented-group){flex:1;min-width:0}.navigation.wide :global(.ui-segmented-group > .inline-address){flex:1;min-width:0}dl{margin:0;line-height:1.5}dt{font-weight:600;margin-top:12px}dt:first-child{margin-top:0}dd{margin:4px 0 0;max-width:65ch}.announcement{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}
</style>
