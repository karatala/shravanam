<script lang="ts">
  import { Capacitor } from "@capacitor/core";
  import UiButton from "@karatala/ui-rachana/UiButton.svelte";
  import ErrorNotice from "./ErrorNotice.svelte";
  import { androidPlayer } from "./android-player";
  import { sourceBridge, sourceErrorText } from "./source-client";
  import { browserDownloadUrl, defaultDownloadChoice, readDownloadChoice } from "./download-choice";
  import { iconPaths } from "./icon-paths";
  let { url, availability = "unknown", russian = false, onqueued }: { url: string; availability?: "unknown" | "none" | "ready" | "pending"; russian?: boolean; onqueued?: () => unknown | Promise<unknown> } = $props();
  const text = (english: string, translation: string) => russian ? translation : english;
  let busy = $state(false), failure = $state(""), retry = $state<() => Promise<void>>();
  const address = $derived(browserDownloadUrl(url));
  async function download() {
    if (!address || busy) return;
    const capturedUrl = address; let choice = { ...defaultDownloadChoice }; try { choice = readDownloadChoice(localStorage); } catch { /* Use shared defaults when storage is unavailable. */ }
    async function perform() { busy = true; failure = ""; try { if (Capacitor.getPlatform() === "android") await androidPlayer.downloadCommand({command:{type:"start",url:capturedUrl,...choice}}); else { const bridge = sourceBridge(); if (!bridge) throw new Error("Unavailable"); await bridge.command({type:"download",url:capturedUrl,...choice}); } if (browserDownloadUrl(url) === capturedUrl) await onqueued?.(); } catch (problem) { failure = sourceErrorText(problem); } finally { busy = false; } }
    retry = perform; await perform();
  }
</script>
{#if address && (availability === "none" || availability === "pending")}<UiButton variant="icon" tone="primary" path={iconPaths[busy || availability === "pending" ? "refresh" : "download"]} label={busy || availability === "pending" ? text("Download in progress", "Загрузка файла") : text("Download recording", "Скачать запись")} disabled={busy || availability === "pending"} onclick={download} />{/if}
<ErrorNotice message={failure} action={retry ? {label:text("Retry", "Повторить"),run:retry} : undefined} />
