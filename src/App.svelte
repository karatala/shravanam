<script lang="ts">
  import { localization, refreshDeviceLanguages, syncStoredLanguage } from "./localization";
  import AppNotice from "./AppNotice.svelte";
  import { uiScale } from "./ui-scale";
  import { iconPaths } from "./icon-paths";
  import { provideSharedUiHost } from "./ui-host";
  import UiButton from "@karatala/ui/UiButton.svelte";
  import { onMount } from "svelte";
  import UiTooltip from "@karatala/ui-rachana/UiTooltip.svelte";
  import { Capacitor } from "@capacitor/core";
  import Player from "./Player.svelte";
  import SourceTools from "./SourceTools.svelte";
  import { androidPlayer } from "./android-player";
  import { tooltipDelay } from "./tooltip-delay";

  provideSharedUiHost(() => $localization.language === "ru");
  const russian = $derived($localization.language === "ru");
  const text = (english: string, translation: string) => russian ? translation : english;
  const desktop = Boolean(window.shravanamDesktopHost || window.shravanamSourceTools);
  const bunHost = Boolean(window.shravanamBunHost);
  const sourceTab = bunHost && window.shravanamSourceTools && new URLSearchParams(location.search).get("tab") === "1";
  function applyScale(value: number) {
    const zoom = window.shravanamSourceTools ? 1 : value / 100, root = document.documentElement;
    root.style.zoom = String(zoom);
    root.style.setProperty("--app-ui-scale", String(zoom));
    root.style.setProperty("--app-viewport-height", `${(window.visualViewport?.height ?? window.innerHeight) / zoom}px`);
    root.style.setProperty("--app-viewport-width", `${(window.visualViewport?.width ?? window.innerWidth) / zoom}px`);
  }
  $effect(() => applyScale($uiScale));
  const native = desktop || bunHost || Capacitor.isNativePlatform();
  let cacheStatus = $state<"native" | "preparing" | "development" | "insecure" | "ready" | "update" | "failed">(native ? "native" : "preparing");
  const offlineStatus = $derived({
    native: text("Application is stored on this device", "Приложение хранится на этом устройстве"),
    preparing: text("Preparing application for offline use…", "Подготовка приложения к работе без сети…"),
    development: text("Development mode", "Режим разработки"),
    insecure: text("Offline setup needs HTTPS or localhost. Open the app at a secure address.", "Для офлайн-режима нужен HTTPS или localhost. Откройте приложение по защищённому адресу."),
    ready: text("Application is ready for offline use", "Приложение готово к работе без сети"),
    update: text("Update ready. Close all app windows and reopen.", "Обновление готово. Закройте все окна приложения и откройте его снова."),
    failed: text("Cannot prepare offline mode. Check your connection and free storage, then reload.", "Не удалось подготовить офлайн-режим. Проверьте подключение и свободное место, затем загрузите приложение снова."),
  }[cacheStatus]);
  let online = $state(navigator.onLine);
  let sourceTouchHintActive = $state(false);
  onMount(() => {
    if (Capacitor.getPlatform() === "android") void androidPlayer.interfaceReady().catch(() => {});
    let active = true;
    const updateConnection = () => { online = navigator.onLine; };
    const updateViewport = () => applyScale($uiScale);
    const refreshLanguages = () => { if (!document.hidden) void refreshDeviceLanguages(); };
    void refreshDeviceLanguages();
    window.addEventListener("languagechange", refreshLanguages);
    window.addEventListener("storage", syncStoredLanguage);
    document.addEventListener("visibilitychange", refreshLanguages);
    window.addEventListener("online", updateConnection);
    window.addEventListener("offline", updateConnection);
    window.addEventListener("resize", updateViewport);
    window.visualViewport?.addEventListener("resize", updateViewport);
    if (!native) {
      if (!window.shravanamOfflineEnabled) cacheStatus = "development";
      else if (!("serviceWorker" in navigator) || !window.isSecureContext) cacheStatus = "insecure";
      else void (async () => {
        try {
          const registration = await navigator.serviceWorker.register(new URL("./service-worker.js", document.baseURI), { scope: "./" });
          const worker = registration.installing ?? registration.waiting;
          if (!registration.active && worker) await new Promise<void>((resolve, reject) => {
            const stateChanged = () => {
              if (worker.state !== "activated" && worker.state !== "redundant") return;
              worker.removeEventListener("statechange", stateChanged);
              if (worker.state === "activated") resolve();
              else reject(new Error("Application cache installation failed"));
            };
            worker.addEventListener("statechange", stateChanged);
            stateChanged();
          });
          if (!registration.active) throw new Error("Application cache is not active");
          if (active) cacheStatus = "ready";
          if (registration.waiting && active) cacheStatus = "update";
        } catch (error) {
          console.error("Offline setup failed", error);
          if (active) cacheStatus = "failed";
        }
      })();
    }
    return () => { active = false; window.removeEventListener("languagechange", refreshLanguages); window.removeEventListener("storage", syncStoredLanguage); document.removeEventListener("visibilitychange", refreshLanguages); window.removeEventListener("online", updateConnection); window.removeEventListener("offline", updateConnection); window.removeEventListener("resize", updateViewport); window.visualViewport?.removeEventListener("resize", updateViewport); };
  });
</script>

<svelte:head>
  {#if sourceTab}<title>{text("Shravanam Browser", "Shravanam: Браузер")}</title>{/if}
</svelte:head>

{#if desktop && !window.shravanamSourceTools}
<header class="page-header" data-webview-drag-region="deep" aria-label={text("Window", "Окно")}>
  <span class="window-drag-space"></span>
    <div class="window-controls" data-webview-drag-region="false">
      <UiButton label={(text("Minimize", "Свернуть"))} type="button" class="icon-button" title={text("Minimize", "Свернуть")} onclick={() => window.shravanamDesktop?.minimizeWindow()} variant="icon" path={iconPaths["minimize"]} />
      <UiButton label={(text("Maximize or restore", "Развернуть или восстановить"))} type="button" class="icon-button" title={text("Maximize or restore", "Развернуть или восстановить")} onclick={() => window.shravanamDesktop?.toggleMaximized()} variant="icon" path={iconPaths["maximize"]} />
      <UiButton label={(text("Close", "Закрыть"))} type="button" class="icon-button" title={text("Close", "Закрыть")} onclick={() => window.shravanamDesktop?.requestWindowClose()} variant="icon" path={iconPaths["close"]} tone="close" />
    </div>
</header>
{/if}
{#if window.shravanamSourceTools}
  <SourceTools touchHintActive={sourceTouchHintActive} tabMode={Boolean(sourceTab)} />
{:else}
<main>
  <Player connectionStatus={bunHost ? text("Local player", "Локальный плеер") : offlineStatus} {online} />
</main>
{/if}

<AppNotice />
<UiTooltip delayMs={$tooltipDelay} touchButtonHints onTouchHintChange={window.shravanamSourceTools ? active => { sourceTouchHintActive = active; } : undefined} />

<style>
  :global(body) { font-size: 13px; }
  main { box-sizing: border-box; width: 100%; max-width: 1080px; margin: 0 auto; padding: max(6px, var(--app-safe-top)) max(var(--app-page-inset), var(--app-safe-right)) calc(var(--app-safe-bottom) + 12px) max(var(--app-page-inset), var(--app-safe-left)); }
  .window-drag-space { flex: 1; }
</style>
