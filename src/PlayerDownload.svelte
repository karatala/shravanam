<script lang="ts">
  import { Capacitor } from "@capacitor/core";
  import UiButton from "@karatala/ui-rachana/UiButton.svelte";
  import ErrorNotice from "./ErrorNotice.svelte";
  import BusyButton from "./BusyButton.svelte";
  import { androidPlayer } from "./android-player";
  import { sourceBridge, sourceErrorText } from "./source-client";
  import { browserDownloadUrl, defaultDownloadChoice, matchingDownload, readDownloadChoice, type DownloadChoice } from "./download-choice";
  import { downloadFailureText, downloadIssue, type DownloadAvailability, type DownloadStatus } from "./offline-downloads";
  import { recordException, recordLog } from "./app-log";
  import { iconPaths } from "./icon-paths";
  let { url, availability = "unknown", downloads = [], russian = false, onqueued }: {
    url: string; availability?: DownloadAvailability; downloads?: readonly DownloadStatus[]; russian?: boolean; onqueued?: () => unknown | Promise<unknown>;
  } = $props();
  const text = (english: string, translation: string) => russian ? translation : english;
  let busy = $state(false), failure = $state(""), retry = $state<() => Promise<void>>();
  const address = $derived(browserDownloadUrl(url));
  let requested = $state.raw<{ url: string; choice: DownloadChoice; before: readonly DownloadStatus[] }>();
  $effect(() => {
    const request = requested;
    if (!request) return;
    if (address !== request.url) { requested = undefined; return; }
    if (availability === "unknown" || request.before === downloads) return;
    const job = downloads.find(item => matchingDownload(item, request.url, request.choice));
    if (!job || job.status === "ready" || job.status === "cancelled") { requested = undefined; return; }
    if (job.status !== "failed" && job.status !== "interrupted") return;
    requested = undefined;
    const code = job.status === "interrupted" ? "interrupted" : job.error;
    const issue = downloadIssue(code ?? "", russian);
    recordLog("error", "player.download.job", issue.label);
    failure = issue.message;
  });
  async function download() {
    if (!address || busy) return;
    const capturedUrl = address;
    let choice = { ...defaultDownloadChoice };
    try { choice = readDownloadChoice(localStorage); } catch { /* Use shared defaults when storage is unavailable. */ }
    async function perform() {
      if (busy) return;
      busy = true;
      failure = "";
      const android = Capacitor.getPlatform() === "android";
      try {
        if (android) await androidPlayer.downloadCommand({ command:{ type:"start", url:capturedUrl, ...choice } });
        else {
          const bridge = sourceBridge();
          if (!bridge) throw new Error("Download bridge unavailable");
          await bridge.command({ type:"download", url:capturedUrl, ...choice });
        }
        if (browserDownloadUrl(url) === capturedUrl) {
          if (android) requested = { url: capturedUrl, choice, before: downloads };
          await onqueued?.();
        }
      } catch (problem) {
        recordException("player.download", problem);
        failure = android ? downloadFailureText(problem, russian) : sourceErrorText(problem);
        throw problem;
      } finally { busy = false; }
    }
    retry = perform;
    try { await perform(); } catch { /* ErrorNotice owns the error and the next retry. */ }
  }
</script>
{#if address && (availability === "none" || availability === "pending")}<BusyButton busy={busy || availability === "pending"} label={text("Download in progress", "Загрузка файла")}><UiButton variant="icon" tone="primary" path={iconPaths.download} label={busy || availability === "pending" ? text("Download in progress", "Загрузка файла") : text("Download recording", "Скачать запись")} disabled={busy || availability === "pending"} onclick={download} /></BusyButton>{/if}
<ErrorNotice message={failure} action={retry ? {label:text("Retry", "Повторить"),run:retry} : undefined} />
