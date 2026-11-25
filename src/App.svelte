<script lang="ts">
  import { onMount } from "svelte";
  import { Capacitor } from "@capacitor/core";
  import { releasePointerFocus } from "@karatala/dom-input";
  import Player from "./Player.svelte";
  import SourceTools from "./SourceTools.svelte";
  import Icon from "./Icon.svelte";
  import { androidPlayer } from "./android-player";

  const russian = document.documentElement.lang === "ru";
  const text = (english: string, translation: string) => russian ? translation : english;
  const desktop = Boolean(window.shravanamDesktopHost || window.shravanamSourceTools);
  const bunHost = Boolean(window.shravanamBunHost);
  const native = desktop || bunHost || Capacitor.isNativePlatform();
  let offlineStatus = $state(bunHost ? text("Local player controls. Keep the application terminal running.", "Управление локальным плеером. Оставьте терминал приложения запущенным.") : native ? text("Application is stored on this device", "Приложение хранится на этом устройстве") : text("Preparing application for offline use…", "Подготовка приложения к работе без сети…"));
  let online = $state(navigator.onLine);
  onMount(() => {
    if (Capacitor.getPlatform() === "android") void androidPlayer.interfaceReady().catch(() => {});
    let active = true;
    const updateConnection = () => { online = navigator.onLine; };
    window.addEventListener("online", updateConnection);
    window.addEventListener("offline", updateConnection);
    if (!native) {
      if (!window.shravanamOfflineEnabled) offlineStatus = text("Development mode", "Режим разработки");
      else if (!("serviceWorker" in navigator) || !window.isSecureContext) offlineStatus = text("Offline setup needs HTTPS or localhost. Open the app at a secure address.", "Для офлайн-режима нужен HTTPS или localhost. Откройте приложение по защищённому адресу.");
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
          if (active) offlineStatus = text("Application is ready for offline use", "Приложение готово к работе без сети");
          if (registration.waiting && active) offlineStatus = text("Update ready. Close all app windows and reopen.", "Обновление готово. Закройте все окна приложения и откройте его снова.");
        } catch (error) {
          console.error("Offline setup failed", error);
          if (active) offlineStatus = text("Cannot prepare offline mode. Check your connection and free storage, then reload.", "Не удалось подготовить офлайн-режим. Проверьте подключение и свободное место, затем загрузите приложение снова.");
        }
      })();
    }
    return () => { active = false; window.removeEventListener("online", updateConnection); window.removeEventListener("offline", updateConnection); };
  });
</script>

{#if desktop}
<header class="page-header" data-webview-drag-region="deep" aria-label={text("Window", "Окно")}>
  <span class="window-drag-space"></span>
    <div class="window-controls" data-webview-drag-region="false">
      <button type="button" class="icon-button" aria-label={text("Minimize", "Свернуть")} title={text("Minimize", "Свернуть")} onpointerup={releasePointerFocus} onclick={() => window.shravanamDesktop?.minimizeWindow()}><Icon name="minimize" size={16} /></button>
      <button type="button" class="icon-button" aria-label={text("Maximize or restore", "Развернуть или восстановить")} title={text("Maximize or restore", "Развернуть или восстановить")} onpointerup={releasePointerFocus} onclick={() => window.shravanamDesktop?.toggleMaximized()}><Icon name="maximize" size={16} /></button>
      <button type="button" class="icon-button" aria-label={text("Close", "Закрыть")} title={text("Close", "Закрыть")} onpointerup={releasePointerFocus} onclick={() => window.shravanamDesktop?.requestWindowClose()}><Icon name="close" size={16} /></button>
    </div>
</header>
{/if}
{#if window.shravanamSourceTools}
  <SourceTools />
{:else}
<main>
  <Player />
  <div class="status" role="status" title={offlineStatus}>
    <span class:offline={!online}>{online ? text("Online", "В сети") : text("Offline", "Нет сети")}</span>
    <span>{bunHost ? text("Local player", "Локальный плеер") : offlineStatus}</span>
  </div>
</main>
{/if}

<style>
  :global(body) { font-size: 13px; }
  :global(button), :global(input), :global(select), :global(textarea) { font: inherit; }
  main { width: 100%; margin: 0; padding: max(6px, env(safe-area-inset-top)) max(6px, env(safe-area-inset-right)) max(6px, env(safe-area-inset-bottom)) max(6px, env(safe-area-inset-left)); }
  .window-drag-space { flex: 1; }
  .status { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 6px; font-size: 10px; color: var(--ui-text-muted); }
  .status span:first-child { color: #a3ad99; }
  .status span.offline { color: #d0ab73; }
  @media (max-width: 540px) { main { padding: max(4px, env(safe-area-inset-top)) max(4px, env(safe-area-inset-right)) max(6px, env(safe-area-inset-bottom)) max(4px, env(safe-area-inset-left)); } }
</style>
