<script lang="ts">
  import { localization } from "./localization";
  import UiButton from "@karatala/ui/UiButton.svelte";
  import BusyButton from "./BusyButton.svelte";
  import { iconPaths } from "./icon-paths";
  import { noticeQueue, dismissNotice, runNoticeAction, notifyError, undoNotice, runUndoAction, dismissUndo } from "./notices";
  import { recordException } from "./app-log";
  import { collectNoticeReport } from "./notice-report";
  import UiModalDialog from "@karatala/ui-rachana/UiModalDialog.svelte";
  import TextEditor from "./TextEditor.svelte";
  import RecordingCover from "./RecordingCover.svelte";
  import { picturesOff } from "./night-pictures";
  import { onDestroy } from "svelte";
  /** `top` keeps the notice under the source browser toolbar, whose overlay bounds expect it there. */
  let { ownerId, top = false }: { ownerId?: number; top?: boolean } = $props();
  const notice = $derived(ownerId ? $noticeQueue.find(item => item.ownerId === ownerId) : $noticeQueue[0]);
  const russian = $derived($localization.language === "ru");
  const undoCover = $derived($picturesOff ? undefined : $undoNotice?.recording?.cover);
  let copying = $state(false), copiedId = $state<number | null>(null), reportDraft = $state<string | null>(null);
  let copiedTimer: ReturnType<typeof setTimeout>;
  onDestroy(() => clearTimeout(copiedTimer));
  async function copyReport() {
    const target = notice;
    if (!target || copying) return;
    copying = true;
    let report = "";
    try { report = await collectNoticeReport(target); await navigator.clipboard.writeText(report); copiedId = target.id; clearTimeout(copiedTimer); copiedTimer = setTimeout(() => copiedId = null, 1800); }
    catch { reportDraft = report || target.details || target.message; }
    finally { copying = false; }
  }
</script>

{#if notice}
  <aside class="app-notice ui-notice ui-toast is-error" class:dialog-notice={!!ownerId} class:top data-bottom-stack={ownerId || top ? undefined : ""} role="alert">
    <p>{notice.message}{#if $noticeQueue.length > 1}<small> · +{$noticeQueue.length - 1}</small>{/if}</p>
    <div class="notice-actions">
      {#if notice.action}<BusyButton busy={!!notice.busy} label={notice.action.label}><UiButton size="medium" label={notice.action.label} text={notice.action.label} path={iconPaths.refresh} disabled={notice.busy} onclick={() => { const target = notice; void runNoticeAction(target).catch(problem => { recordException("notice.action", problem); notifyError(russian ? "Не удалось выполнить действие." : "Cannot complete this action.", target.ownerId, target.action); }); }} /></BusyButton>{/if}
      <UiButton variant="icon" size="small" path={iconPaths[copiedId === notice.id ? "check" : "copy"]} label={copiedId === notice.id ? (russian ? "Отчёт скопирован" : "Report copied") : (russian ? "Копировать сообщение и журнал" : "Copy message and log")} disabled={copying} onclick={copyReport} />
      <UiButton variant="icon" size="small" tone="close" path={iconPaths.close} label={russian ? "Закрыть уведомление" : "Dismiss notification"} onclick={() => dismissNotice(notice.id)} />
    </div>
  </aside>
{/if}
{#if !ownerId && $undoNotice}
  {@const undo = $undoNotice}
  <aside class="app-undo ui-notice ui-toast" class:no-cover={!undoCover} data-bottom-stack role="status" style:--undo-bottom-offset={`${undo.bottomOffset}px`}>
    <!-- Only a notice about a recording with a cover shows the cover; a notice without a recording (for example "Chapters added") and pictures hidden at night have no empty placeholder, the text starts at the edge. -->
    {#if undoCover}<RecordingCover src={undoCover} video={undo.recording?.video} />{/if}
    <div class="undo-copy">
      <div class="undo-heading">
        <span class="undo-state">{undo.message}</span>
        <UiButton size="medium" variant="icon" filled={false} path={iconPaths.close} label={russian ? "Закрыть уведомление" : "Dismiss notification"} disabled={undo.busy} onclick={() => {
          const target = undo;
          if (dismissUndo(target.ownerId, target.id)) target.dismiss();
        }} />
      </div>
      {#if undo.recording?.title}<p class="undo-title">{undo.recording.title}</p>{/if}
      <div class="undo-actions">
        <UiButton size="medium" filled={false} text={russian ? "Отменить" : "Undo"} label={undo.label} path={iconPaths.undo} disabled={undo.busy} onclick={() => { void runUndoAction(undo).catch(problem => recordException("trash.undo", problem)); }} />
      </div>
    </div>
  </aside>
{/if}
{#if reportDraft !== null}<UiModalDialog title={russian ? "Диагностический отчёт" : "Diagnostic report"} layoutKey="notice-report" onclose={() => reportDraft = null}><TextEditor readOnly value={reportDraft} label={russian ? "Выделите и скопируйте отчёт" : "Select and copy the report"} rows={16} />{#snippet actions()}<UiButton size="medium" label={russian ? "Копировать отчёт" : "Copy report"} text={russian ? "Копировать" : "Copy"} path={iconPaths.copy} onclick={() => { void navigator.clipboard.writeText(reportDraft!).then(() => reportDraft = null).catch(() => {}); }} />{/snippet}</UiModalDialog>{/if}

<style>
  .app-notice { position: fixed; z-index: 200; bottom: calc(max(6px, var(--app-safe-bottom)) + var(--app-mini-height, 0px) + var(--app-add-space, 0px) + var(--app-action-space, 0px) + 8px); left: 50%; transform: translateX(-50%); width: min(600px, calc(100% - 2 * max(var(--app-page-inset), var(--app-safe-left), var(--app-safe-right)))); display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: center; gap: var(--app-space-2); padding: var(--app-space-2); container-type: inline-size; }
  .app-notice.top { bottom: auto; top: calc(var(--app-nav-height) + var(--app-safe-top) + 6px); }
  .notice-actions { display: flex; align-items: center; gap: var(--app-space-1); }
  .notice-actions :global(.ui-button) { justify-content: center; }
  .notice-actions :global(.ui-button.is-control) { height: var(--karatala-control-small); min-height: var(--karatala-control-small); padding: 0 var(--app-space-2); }
  @container (max-width: 215px) { .notice-actions > :global(.ui-button.is-control > span:not(.ui-icon)) { display: none; } }
  .app-undo { position: fixed; z-index: 180; left: 50%; bottom: calc(max(6px, var(--app-safe-bottom)) + var(--undo-bottom-offset) + 2px); transform: translateX(-50%); width: min(640px, calc(100% - 2 * max(var(--app-page-inset), var(--app-safe-left), var(--app-safe-right)))); display: grid; grid-template-columns: clamp(52px, 20%, 72px) minmax(0, 1fr); gap: var(--app-space-2); padding: var(--app-space-1) var(--app-space-2); --recording-cover-width: 100%; }
  .app-undo.no-cover { grid-template-columns: minmax(0, 1fr); }
  .undo-copy { display: grid; min-width: 0; gap: var(--app-space-1); }
  .undo-heading { display: flex; align-items: flex-start; justify-content: space-between; gap: var(--app-space-1); }
  .undo-title { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; line-clamp: 2; overflow: hidden; overflow-wrap: anywhere; font-size: var(--ui-font-small); line-height: 1.3; }
  .undo-actions { display: flex; justify-content: flex-end; }
  /* The state line says what happened, so the notice does not look like an unexplained error. It uses the solid shared notice surface, not the error red, so cards under it do not show through. */ .undo-state { color: var(--karatala-color-muted); font-size: var(--ui-font-small); } .app-undo { align-items: start; }
  :global(body:has(:is([role="dialog"], dialog[open])[aria-modal="true"])) .app-notice:not(.dialog-notice) { display: none; }
  /* A popup (not modal) that shows its own failure inside: the page copy of that notice does not show a second time. */
  :global(body:has(.app-notice.dialog-notice)) .app-notice:not(.dialog-notice) { display: none; }
  :global(body:has(:is([role="dialog"], dialog[open])[aria-modal="true"])) .app-undo { display: none; }
  p { margin: 0; font-size: var(--ui-font-normal); line-height: 1.45; }
  small { opacity: .7; }
</style>
