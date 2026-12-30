<script lang="ts">
  import { localization } from "./localization";
  import DownloadFormatOptions from "./DownloadFormatOptions.svelte";
  import ErrorNotice from "./ErrorNotice.svelte";
  import BusyButton from "./BusyButton.svelte";
  import { iconPaths } from "./icon-paths";
  import UiButton from "@karatala/ui/UiButton.svelte";
  import UiTextInput from "@karatala/ui-rachana/UiTextInput.svelte";
  import UiSegmentedGroup from "@karatala/ui-rachana/UiSegmentedGroup.svelte";
  import UiSegmentedButton from "@karatala/ui-rachana/UiSegmentedButton.svelte";
  import UiMiniPopup from "@karatala/ui-rachana/UiMiniPopup.svelte";
  import UiCheckboxButton from "@karatala/ui-rachana/UiCheckboxButton.svelte";
  import { onMount, tick } from "svelte";
  import { sourceBridge, sourceErrorText } from "./source-client";
  import { subtitlePreferences } from "./subtitle-preferences";
  import { feedTitleLanguage } from "./source-feeds";
  import { sourceToolbar, sourceControlSize } from "./source-toolbar";
  import { browserDownloadUrl, defaultDownloadChoice, matchingDownloadPreview, readDownloadChoice, saveDownloadChoice, type DownloadChoice } from "./download-choice";
  import { downloadFactsLabel } from "./download-facts";
  import { playlistAddress, sourceAddress, type BrowserMediaVisit, type DownloadPreview, type SourceCommand } from "./sources";
  import { sourceTabEmbedUrl } from "./source-tab";
  import { pageModeHost } from "./source-page-modes";
  import { siteSource } from "./sites/resolve";
  import UiIcon from "@karatala/ui-rachana/UiIcon.svelte";
  import RecordingCover from "./RecordingCover.svelte";
  import { noticeQueue, type NoticeAction } from "./notices";
  let { touchHintActive = false, tabMode = false }: { touchHintActive?: boolean; tabMode?: boolean } = $props();
  const russian = $derived($localization.language === "ru");
  const text = (english: string, translation: string) => russian ? translation : english;
  function initialChoice() { try { return readDownloadChoice(localStorage); } catch { return { ...defaultDownloadChoice }; } }
  let choice = $state<DownloadChoice>(initialChoice());
  let address = $state("");
  let pageUrl = $state("");
  let busy = $state(false);
  let ready = $state(false);
  let failure = $state("");
  let failedCommand = $state<SourceCommand | null>(null);
  // The website host that opened over plain HTTP because its HTTPS does not connect; the warning shows once per host.
  let insecureHost = $state("");
  let announcement = $state("");
  let width = $state(1000);
  let downloadOpen = $state(false);
  let historyOpen = $state(false);
  let pageOpen = $state(false);
  // Narrow toolbar: navigation, history and page settings sit in one popup left of Close.
  let moreOpen = $state(false);
  let moreAnchor = $state<HTMLElement>();
  let moreKeyboard = $state(false);
  // Reading mode of the current site, as the host reports it.
  let readerOn = $state(false);
  let history = $state.raw<BrowserMediaVisit[]>([]);
  let downloadAnchor = $state<HTMLElement>();
  let historyAnchor = $state<HTMLElement>();
  let pageAnchor = $state<HTMLElement>();
  let downloadKeyboard = $state(false);
  let historyKeyboard = $state(false);
  let pageKeyboard = $state(false);
  let preview = $state<DownloadPreview>();
  let previewBusy = $state(false);
  let previewGeneration = 0;
  let disposed = false;
  let addressExpanded = $state(false);
  let addressDirty = $state(false);
  let addressInput = $state<HTMLInputElement>();
  let overlayRequested = false;
  /** A recording was downloaded in this browser tab, so its Close asks the host to play it. */
  let downloadedInTab = false;
  let tabAddresses = $state<string[]>([]);
  let tabIndex = $state(0);
  let tabFrameRevision = $state(0);
  const tabEmbedUrl = $derived(tabMode ? sourceTabEmbedUrl(pageUrl) : undefined);
  const downloadUrl = $derived(browserDownloadUrl(pageUrl));
  const playlistUrl = $derived(playlistAddress(pageUrl));
  const playlistOnly = $derived(!!playlistUrl && !downloadUrl);
  // Any other website page: the host finds its audio with the site parsers, the page media or yt-dlp and saves one audio file.
  const siteUrl = $derived.by(() => {
    if (downloadUrl || playlistUrl || /(^|\.)(youtube\.com|youtu\.be)$/.test(pageModeHost(pageUrl) ?? "")) return undefined;
    try { return siteSource(pageUrl)?.url; } catch { return undefined; }
  });
  const primary = $derived(siteUrl
    ? { label: text("Download audio of this page", "Скачать аудио этой страницы"), caption: text("Audio", "Аудио"), icon: iconPaths.volume }
    : playlistOnly
    ? { label: text("Import playlist", "Импортировать плейлист"), caption: text("List", "Список"), icon: iconPaths.playlist }
    : choice.audioOnly
      ? { label: text("Download audio", "Скачать аудио"), caption: text("Audio", "Аудио"), icon: iconPaths.volume }
      : { label: text(`Download video up to ${choice.quality}p`, `Скачать видео до ${choice.quality}p`), caption: text("Video", "Видео"), icon: iconPaths.watch });
  const control = $derived(sourceControlSize(width));
  const size = $derived(control.button);
  const iconSize = $derived(control.icon);
  const actionIcon = $derived(Math.min(iconSize, sourceToolbar.actionIcon));
  const historyLabel = $derived(text("Browser playback history", "История воспроизведения в браузере"));
  const pageLabel = $derived(text("Page settings", "Настройки страницы"));
  const pageHost = $derived(pageModeHost(pageUrl));
  const inlineAddress = $derived(width >= sourceToolbar.addressInlineAt);
  const previewSummary = $derived.by(() => {
    if (previewBusy) return text("Checking size…", "Проверяем размер…");
    if (!matchingDownloadPreview(preview, downloadUrl, choice)) return text("Size unknown", "Размер неизвестен");
    const facts = downloadFactsLabel(preview, russian);
    return [preview.format, preview.bytes ? "≈ " + facts : facts, !preview.bytes ? text("Size unknown", "Размер неизвестен") : ""].filter(Boolean).join(" · ");
  });
  $effect(() => {
    if (tabMode || !window.shravanamSources) return;
    const value = downloadOpen || historyOpen || pageOpen || moreOpen || touchHintActive || $noticeQueue.length > 0;
    if (value === overlayRequested) return;
    overlayRequested = value;
    void window.shravanamSources.command({ type: "toolbar-overlay", value }).catch(console.error);
  });
  const failureAction = $derived.by((): NoticeAction => {
    const captured = failedCommand;
    if (captured?.type === "preview-download") return { label: text("Retry", "Повторить"), run: requestPreview };
    return captured && captured.type !== "close-browser" && captured.type !== "navigate" ? { label: text("Retry", "Повторить"), run: () => action(captured) } : { label: text("Address", "Адрес"), run: openAddress };
  });
  function observeAddress(value: string) {
    const changed = browserDownloadUrl(value) !== browserDownloadUrl(pageUrl);
    pageUrl = value;
    if (!addressDirty) address = value;
    if (changed) { previewGeneration++; preview = undefined; previewBusy = false; if (downloadOpen) void requestPreview(); }
  }
  function closeAddress() { addressExpanded = false; addressInput?.blur(); }
  async function openAddress() { downloadOpen = false; historyOpen = false; pageOpen = false; moreOpen = false; addressExpanded = true; await tick(); addressInput?.focus(); addressInput?.select(); }
  async function togglePopup(event: MouseEvent, type: "download" | "history" | "page") { await showPopup(type, event.currentTarget as HTMLElement, event.detail === 0); }
  /** Opens History or Page settings from the narrow toolbar popup, anchored to its button. */
  function openFromMore(type: "history" | "page") { moreOpen = false; if (moreAnchor) void showPopup(type, moreAnchor, moreKeyboard); }
  async function showPopup(type: "download" | "history" | "page", opener: HTMLElement, keyboard: boolean) {
    if (type === "download" ? downloadOpen : type === "history" ? historyOpen : pageOpen) {
      downloadOpen = false;
      historyOpen = false;
      pageOpen = false;
      return;
    }
    failure = ""; failedCommand = null;
    try {
      const bridge = tabMode ? undefined : window.shravanamSources;
      if (bridge && !overlayRequested) {
        await bridge.command({ type: "toolbar-overlay", value: true });
        overlayRequested = true;
      }
      downloadOpen = type === "download"; historyOpen = type === "history"; pageOpen = type === "page";
      if (downloadOpen) {
        downloadAnchor = opener; downloadKeyboard = keyboard;
        void requestPreview();
      } else if (historyOpen) {
        historyAnchor = opener; historyKeyboard = keyboard;
      } else {
        pageAnchor = opener; pageKeyboard = keyboard;
      }
    } catch (error) { failure = sourceErrorText(error); }
  }
  function chooseFormat(value: DownloadChoice) {
    choice = value;
    try { saveDownloadChoice(choice, localStorage); } catch { /* Keep the current session choice. */ }
    void requestPreview();
  }
  async function requestPreview() {
    const url = downloadUrl, bridge = sourceBridge(), selected = { ...choice }, generation = ++previewGeneration;
    preview = undefined;
    if (!url || !bridge || disposed) { previewBusy = false; return; }
    previewBusy = true; failure = ""; failedCommand = null;
    const command: SourceCommand = { type: "preview-download", url, ...selected };
    try {
      const next = await bridge.command(command);
      if (!disposed && generation === previewGeneration && matchingDownloadPreview(next.downloadPreview, downloadUrl, choice)) preview = next.downloadPreview;
    } catch { /* Optional metadata can be unknown; the size action stays available without blocking downloads. */ }
    finally { if (!disposed && generation === previewGeneration) previewBusy = false; }
  }
  function addressKey(event: KeyboardEvent) { if (event.key === "Escape" && !event.defaultPrevented && !inlineAddress && addressExpanded) { event.preventDefault(); event.stopPropagation(); closeAddress(); } }
  function navigateTab(command: SourceCommand): boolean {
    if (command.type === "back" && tabIndex > 0) tabIndex--;
    else if (command.type === "forward" && tabIndex + 1 < tabAddresses.length) tabIndex++;
    else if (command.type === "reload") tabFrameRevision++;
    else if (command.type === "navigate") {
      const url = sourceAddress(command.address);
      if (url !== tabAddresses[tabIndex]) {
        tabAddresses = [...tabAddresses.slice(0, tabIndex + 1), url];
        tabIndex++;
      }
    } else return command.type === "back" || command.type === "forward";
    addressDirty = false;
    downloadOpen = false;
    historyOpen = false;
    pageOpen = false;
    observeAddress(tabAddresses[tabIndex]);
    closeAddress();
    return true;
  }
  function observeInsecure(browser: { url: string; insecure?: boolean; reader?: boolean }) {
    readerOn = !!browser.reader;
    const host = browser.insecure ? /^http:\/\/([^/?#]+)/i.exec(browser.url)?.[1] ?? "" : "";
    if (host !== insecureHost) insecureHost = host;
  }
  async function action(command: SourceCommand) {
    if (busy && command.type !== "close-browser") return;
    busy = true; failure = ""; failedCommand = null;
    try {
      // The host plays the recording that was downloaded here, also when Browser is only this tab.
      if (tabMode && command.type === "close-browser") { if (downloadedInTab) await sourceBridge()?.command(command).catch(console.error); location.assign("/"); return; }
      if (tabMode && navigateTab(command)) return;
      const next = await sourceBridge()!.command(command);
      if (!tabMode) { observeAddress(next.browser.url); observeInsecure(next.browser); }
      if (command.type === "download") { downloadedInTab = tabMode; if (command.url === siteUrl || matchingDownloadPreview(command, downloadUrl, choice)) downloadOpen = false; announcement = text("Download added to Library", "Загрузка добавлена в библиотеку"); }
      if (command.type === "import-playlist") { downloadOpen = false; announcement = text("Playlist import started in Library", "Импорт плейлиста запущен в библиотеке"); }
      if (command.type === "navigate") { downloadOpen = false; historyOpen = false; pageOpen = false; addressDirty = false; address = next.browser.url; closeAddress(); }
    } catch (error) { failedCommand = command; failure = sourceErrorText(error); }
    finally { busy = false; }
  }
  function download() {
    if (siteUrl) return action({ type: "download", url: siteUrl, audioOnly: true, quality: sourceToolbar.defaultQuality, fromBrowser: true });
    if (downloadUrl) return action({ type: "download", url: downloadUrl, audioOnly: choice.audioOnly, quality: choice.audioOnly ? sourceToolbar.defaultQuality : choice.quality, fromBrowser: true });
  }
  function importPlaylist() {
    if (!playlistUrl) return;
    const titleLanguage = $subtitlePreferences.preferred.map(feedTitleLanguage).find(Boolean);
    return action({ type: "import-playlist", url: playlistUrl, ...(titleLanguage ? { titleLanguage } : {}) });
  }
  onMount(() => {
    if (tabMode) {
      const requested = new URLSearchParams(location.search).get("address");
      let initial = "https://www.youtube.com/";
      if (requested) {
        try { initial = sourceAddress(requested); }
        catch (error) { failure = sourceErrorText(error); failedCommand = { type: "navigate", address: requested }; }
      }
      tabAddresses = [initial];
      observeAddress(initial);
    }
    let polling = false;
    const refresh = async () => {
      const bridge = sourceBridge(); if (!bridge || polling || document.hidden) return;
      polling = true;
      try { const next = await bridge.getState(); if (!disposed) { ready = true; history = next.browserHistory ?? []; if (!tabMode) { observeAddress(next.browser.url); observeInsecure(next.browser); } if (!failedCommand) failure = ""; } }
      catch (error) { if (!disposed && !failedCommand) failure = sourceErrorText(error); }
      finally { polling = false; }
    };
    void refresh(); const timer = setInterval(() => void refresh(), 500);
    return () => { disposed = true; previewGeneration++; clearInterval(timer); };
  });
</script>

<svelte:window onkeydown={addressKey} />

{#snippet addressField()}
  <UiTextInput bind:input={addressInput} aria-label={text("HTTPS address or YouTube search", "HTTPS-адрес или поиск YouTube")} value={address} oninput={event => { address = event.currentTarget.value; addressDirty = true; }} required maxlength={2048} placeholder={text("Search YouTube or HTTPS address", "Поиск YouTube или HTTPS-адрес")} />
{/snippet}

{#snippet closeBrowser()}
  <UiButton label={text("Close browser", "Закрыть браузер")} data-webview-drag-region="false" variant="icon" path={iconPaths.close} {size} {iconSize} onclick={() => action({ type: "close-browser" })} />
{/snippet}

{#snippet downloadGroup()}
  <UiSegmentedGroup label={text("Download or import", "Скачивание и импорт")} appearance="primary" hover="color">
    <UiSegmentedButton class="download-main" label={primary.label} text={primary.caption} tone="primary" path={primary.icon} size={control.action} width={sourceToolbar.downloadWidth - 12} iconSize={actionIcon} disabled={!ready || busy || !downloadUrl && !playlistUrl && !siteUrl} onclick={playlistOnly ? importPlaylist : download} />
    <UiSegmentedButton label={text("Download settings", "Настройки скачивания")} labelMode="icons" tone="primary" path={iconPaths.expand} size={control.action} width={control.action} iconSize={actionIcon} disabled={!ready || busy} aria-expanded={downloadOpen} aria-haspopup="dialog" onclick={event => togglePopup(event, "download")} />
  </UiSegmentedGroup>
{/snippet}

{#snippet openWebsite(compact: boolean)}
  <a class="source-tab-link" class:compact href={pageUrl} target="_blank" rel="noopener noreferrer" aria-label={text("Open website in a new tab", "Открыть сайт в новой вкладке")} title={text("Open website in a new tab", "Открыть сайт в новой вкладке")}>
    <UiIcon path={iconPaths.external} size={compact ? actionIcon : 16} />
    {#if !compact}{text("Open website in a new tab", "Открыть сайт в новой вкладке")}{/if}
  </a>
{/snippet}

<div class="source-toolbar" bind:clientWidth={width} style:--source-spacer={`${iconSize}px`} data-webview-drag-region="deep">
  {#if !inlineAddress && addressExpanded}
  <form class="address-row" data-webview-drag-region="false" onsubmit={event => { event.preventDefault(); void action({ type: "navigate", address }); }}>
    <UiButton label={text("Hide address", "Скрыть адрес")} variant="icon" path={iconPaths.arrowUp} {size} {iconSize} onclick={closeAddress} />
    {@render addressField()}
    <UiButton label={text("Search or open address", "Найти или открыть адрес")} variant="icon" path={iconPaths.search} {size} {iconSize} disabled={busy || !address.trim()} type="submit" />
    {#if tabEmbedUrl}{@render openWebsite(true)}{/if}
    {@render closeBrowser()}
  </form>
  {:else if !inlineAddress}
  <!-- Narrow row: Search on the left, Download in the middle, the navigation popup and Close on the right. -->
  <div class="narrow-row">
    <div class="side start" data-webview-drag-region="false"><UiButton label={text("Address or search", "Адрес или поиск")} variant="icon" path={iconPaths.search} {size} {iconSize} disabled={!ready || busy} onclick={openAddress} /></div>
    <div class="controls download-actions" data-webview-drag-region="false">{@render downloadGroup()}</div>
    <div class="side end" data-webview-drag-region="false">
      <UiButton label={text("Navigation, history and page settings", "Навигация, история и настройки страницы")} variant="icon" path={iconPaths.more} {size} {iconSize} disabled={!ready} aria-expanded={moreOpen} aria-haspopup="dialog" onclick={event => { const opener = event.currentTarget as HTMLElement; if (moreOpen) { moreOpen = false; return; } downloadOpen = false; historyOpen = false; pageOpen = false; moreAnchor = opener; moreKeyboard = event.detail === 0; moreOpen = true; }} />
      {@render closeBrowser()}
    </div>
  </div>
  {:else}
  <div class="controls navigation" class:wide={inlineAddress} data-webview-drag-region="false">
    <UiSegmentedGroup label={text("Browser navigation", "Навигация браузера")} appearance="plain" hover="color">
      <UiSegmentedButton label={text("Back", "Назад")} path={iconPaths.back} labelMode="icons" {size} {iconSize} disabled={!ready || busy || tabMode && tabIndex === 0} onclick={() => action({ type: "back" })} />
      <UiSegmentedButton label={text("Forward", "Вперёд")} path={iconPaths.browserForward} labelMode="icons" {size} {iconSize} disabled={!ready || busy || tabMode && tabIndex + 1 >= tabAddresses.length} onclick={() => action({ type: "forward" })} />
      <UiSegmentedButton label={text("Reload", "Обновить")} path={iconPaths.refresh} labelMode="icons" {size} {iconSize} disabled={!ready || busy} onclick={() => action({ type: "reload" })} />
      {#if inlineAddress}<form class="inline-address" onsubmit={event => { event.preventDefault(); void action({ type: "navigate", address }); }}>{@render addressField()}<UiButton label={text("Search or open address", "Найти или открыть адрес")} variant="icon" path={iconPaths.search} {size} {iconSize} disabled={!ready || busy || !address.trim()} type="submit" />{#if tabEmbedUrl}{@render openWebsite(true)}{/if}</form>
      {:else}<UiSegmentedButton label={text("Address or search", "Адрес или поиск")} path={iconPaths.search} labelMode="icons" {size} {iconSize} disabled={!ready || busy} onclick={openAddress} />{/if}
    </UiSegmentedGroup>
  </div>
  <span class="spacer"></span>
  <div class="controls download-actions" data-webview-drag-region="false">
    <UiButton label={historyLabel} variant="icon" path={iconPaths.history} {size} {iconSize} disabled={!ready || busy} aria-expanded={historyOpen} aria-haspopup="dialog" onclick={event => togglePopup(event, "history")} />
    <UiButton label={pageLabel} variant="icon" path={iconPaths.effects} {size} {iconSize} disabled={!ready || busy} aria-expanded={pageOpen} aria-haspopup="dialog" onclick={event => togglePopup(event, "page")} />
    {@render downloadGroup()}
  </div>
  <span class="spacer"></span>
  {@render closeBrowser()}
  {/if}
  <span class="announcement" role="status" aria-live="polite">{announcement}</span>
</div>
{#if tabMode && pageUrl}
  <main class="source-tab">
    {#if tabEmbedUrl}
      {#key tabFrameRevision}
        <iframe class="source-tab-preview" title={text("YouTube player", "Плеер YouTube")} src={tabEmbedUrl} referrerpolicy="strict-origin-when-cross-origin" sandbox="allow-scripts allow-same-origin allow-presentation" allow="encrypted-media; fullscreen; picture-in-picture"></iframe>
      {/key}
    {:else}
      <div class="source-tab-actions">
        <UiButton size="medium" label={text("Enter video or playlist link", "Ввести ссылку на видео или плейлист")} text={text("Enter video or playlist link", "Ввести ссылку на видео или плейлист")} path={iconPaths.link} onclick={openAddress} />
        {@render openWebsite(false)}
      </div>
    {/if}
  </main>
{/if}
<ErrorNotice message={failure} action={failureAction} />
{#if insecureHost}<ErrorNotice message={text(`${insecureHost} opened without encryption (HTTP) because its HTTPS does not work. Do not enter important passwords here.`, `${insecureHost} открыт без шифрования (HTTP), потому что HTTPS у сайта не работает. Не вводите здесь важные пароли.`)} />{/if}

<UiMiniPopup bind:open={downloadOpen} anchorElement={downloadAnchor} label={text("Download settings", "Настройки скачивания")} width={224} align="end" initialFocus={'button[aria-pressed="true"], button:not(:disabled)'} restoreFocus={downloadKeyboard}>
  <div class="download-options ui-field is-stacked">
    {#if siteUrl}
      <span class="site-note">{text("Shravanam finds the audio of this page and saves it in Downloads.", "Shravanam найдёт аудио этой страницы и сохранит его в «Загрузках».")}</span>
      <div class="download-confirm"><UiButton size="medium" label={primary.label} text={text("Download audio", "Скачать аудио")} tone="primary" path={iconPaths.download} disabled={busy} onclick={download} /></div>
    {:else if !playlistOnly}
      <DownloadFormatOptions {russian} {choice} onchange={chooseFormat} />
      <div class="estimate"><output aria-live="polite">{previewSummary}</output><BusyButton busy={previewBusy} label={text("Checking file size…", "Проверка размера файла…")}><UiButton size="medium" label={text("Check file size", "Проверить размер файла")} variant="icon" path={iconPaths.refresh} disabled={previewBusy || !downloadUrl} onclick={requestPreview} /></BusyButton></div>
      <div class="download-confirm"><UiButton size="medium" label={primary.label} text={text("Download", "Скачать")} tone="primary" path={iconPaths.download} disabled={busy || !downloadUrl} onclick={download} /></div>
    {/if}
    {#if playlistUrl}<UiButton size="medium" label={text("Import playlist to Library", "Импортировать плейлист в библиотеку")} text={text("Import playlist", "Импорт плейлиста")} path={iconPaths.playlist} disabled={busy} onclick={importPlaylist} />{/if}
  </div>
</UiMiniPopup>

<UiMiniPopup bind:open={moreOpen} anchorElement={moreAnchor} label={text("Navigation, history and page settings", "Навигация, история и настройки страницы")} width={220} align="end" initialFocus="button:not(:disabled)" restoreFocus={moreKeyboard}>
  <div class="more-options">
    <UiSegmentedGroup label={text("Browser navigation", "Навигация браузера")} hover="color">
      <UiSegmentedButton label={text("Back", "Назад")} path={iconPaths.back} labelMode="icons" disabled={!ready || busy || tabMode && tabIndex === 0} onclick={() => action({ type: "back" })} />
      <UiSegmentedButton label={text("Forward", "Вперёд")} path={iconPaths.browserForward} labelMode="icons" disabled={!ready || busy || tabMode && tabIndex + 1 >= tabAddresses.length} onclick={() => action({ type: "forward" })} />
      <UiSegmentedButton label={text("Reload", "Обновить")} path={iconPaths.refresh} labelMode="icons" disabled={!ready || busy} onclick={() => action({ type: "reload" })} />
    </UiSegmentedGroup>
    <UiButton variant="row" label={historyLabel} text={text("Playback history", "История воспроизведения")} path={iconPaths.history} disabled={!ready || busy} onclick={() => openFromMore("history")} />
    <UiButton variant="row" label={pageLabel} text={pageLabel} path={iconPaths.effects} disabled={!ready || busy} onclick={() => openFromMore("page")} />
  </div>
</UiMiniPopup>

<UiMiniPopup bind:open={historyOpen} anchorElement={historyAnchor} label={historyLabel} width={320} align="end" initialFocus="button:not(:disabled)" restoreFocus={historyKeyboard}>
  <div class="history-list">
    {#each history as visit (visit.kind + visit.url)}
      <div class="history-item"><RecordingCover src={visit.thumbnail} video={visit.kind === "video"} /><UiButton size="medium" variant="text" label={visit.title} onclick={() => action({type:"navigate",address:visit.url})}><span>{visit.title}</span></UiButton></div>
    {:else}<span>{text("No recordings played yet", "Просмотренных записей пока нет")}</span>{/each}
  </div>
</UiMiniPopup>

<UiMiniPopup bind:open={pageOpen} anchorElement={pageAnchor} label={pageLabel} width={260} align="end" initialFocus="button:not(:disabled), input:not(:disabled)" restoreFocus={pageKeyboard}>
  <div class="page-options">
    <span class="page-host">{pageHost ?? text("No website page", "Страница сайта не открыта")}</span>
    <UiCheckboxButton compact label={text("Reading mode for this site", "Режим чтения для этого сайта")} checked={readerOn} disabled={busy || !pageHost || tabMode} onchange={checked => action({ type: "reader-mode", enabled: checked })} />
  </div>
</UiMiniPopup>

<style>
  :global(html:has(.source-toolbar)), :global(body:has(.source-toolbar)) { background: transparent; scrollbar-width: none; scrollbar-gutter: auto; }
  .source-toolbar { box-sizing: border-box; display: flex; align-items: center; gap: 0; width: 100%; height: 48px; padding: var(--app-space-1); background: var(--karatala-color-background); }
  .controls { display: flex; align-items: center; flex: 0 0 auto; }
  .spacer { flex: 1 1 var(--app-space-1); min-width: var(--app-space-1); max-width: var(--source-spacer); height: 40px; }
  .address-row, .inline-address { display: flex; align-items: center; gap: 0; min-width: 0; margin: 0; }
  .address-row { width: 100%; }
  /* Equal side columns keep the Download group in the middle of the toolbar. */
  .narrow-row { display: grid; grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr); align-items: center; width: 100%; }
  .side { display: flex; align-items: center; min-width: 0; }
  .side.end { justify-content: flex-end; }
  .download-actions :global(.download-main) { gap: var(--app-space-1); padding-inline: var(--app-space-2) var(--app-space-2); }
  .more-options { display: grid; gap: var(--app-space-1); min-width: 0; }
  .more-options :global(.ui-segmented-group) { justify-self: start; }
  .more-options :global(.ui-row-button) { justify-content: flex-start; gap: var(--app-space-2); }
  .address-row :global(.ui-text-input), .inline-address :global(.ui-text-input) { flex: 1; min-width: 0; }
  .navigation.wide, .navigation.wide :global(.ui-segmented-group), .navigation.wide :global(.ui-segmented-group > .inline-address) { flex: 1; min-width: 0; }
  :global(html:has(.source-tab)), :global(body:has(.source-tab)) { background: var(--karatala-color-background); }
  :global(#app:has(.source-tab)) { display: grid; grid-template-rows: auto minmax(0, 1fr); height: var(--app-viewport-height, 100dvh); }
  .source-tab { display: grid; min-width: 0; min-height: 0; overflow: auto; }
  .source-tab-actions { margin: auto; display: grid; justify-items: center; gap: var(--app-space-3); padding: var(--app-space-3); }
  .source-tab-link { display: inline-flex; align-items: center; justify-content: center; gap: var(--app-space-2); min-height: 32px; color: var(--karatala-color-muted); }
  .source-tab-link.compact { width: var(--karatala-control-large); height: var(--karatala-control-large); flex: none; }
  .source-tab-link:hover:where(:global([data-ui-hover="true"] *)), .source-tab-link:focus-visible { color: var(--karatala-color-text); }
  .source-tab-preview { display: block; width: 100%; height: 100%; min-height: 0; border: 0; }
  .download-options { min-width: 0; gap: var(--app-space-2); }
  .estimate { display: flex; align-items: center; min-height: var(--karatala-control-large); gap: var(--app-space-2); width: 100%; font-size: var(--ui-font-normal); color: var(--karatala-color-muted); }
  .estimate output { flex: 1; min-width: 0; overflow-wrap: anywhere; }
  .site-note { font-size: var(--ui-font-normal); color: var(--karatala-color-muted); overflow-wrap: anywhere; }
  .download-confirm { display: flex; justify-content: flex-end; }
  .page-options { display: grid; gap: var(--app-space-2); min-width: 0; }
  .page-host { font-size: var(--ui-font-normal); color: var(--karatala-color-muted); overflow-wrap: anywhere; }
  .history-list { display: grid; gap: var(--app-space-2); max-height: min(45vh, 360px); overflow: auto; }
  .history-item { display: grid; grid-template-columns: 64px minmax(0, 1fr); align-items: center; gap: var(--app-space-2); }
  .history-item :global(.ui-button) { justify-content: flex-start; height: auto; white-space: normal; text-align: start; overflow-wrap: anywhere; }
  .announcement { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
</style>
