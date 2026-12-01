<script lang="ts">
  import UiButton from "@karatala/ui-rachana/UiButton.svelte";
  import { iconPaths } from "./icon-paths";
  import { noticeQueue, dismissNotice, runNoticeAction, notifyError, undoNotice, runUndoAction, dismissUndo } from "./notices";
  import { recordException } from "./app-log";
  import { collectNoticeReport } from "./notice-report";
  import ModalDialog from "@karatala/ui-rachana/ModalDialog.svelte";
  import TextEditor from "./TextEditor.svelte";
  import { onDestroy } from "svelte";
  let { ownerId }: { ownerId?: number } = $props();
  const notice = $derived(ownerId ? $noticeQueue.find(item => item.ownerId === ownerId) : $noticeQueue[0]);
  const russian = document.documentElement.lang === "ru";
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
  <aside class="app-notice ui-notice ui-toast has-close is-error" class:dialog-notice={!!ownerId} role="alert">
    <p>{notice.message}{#if $noticeQueue.length > 1}<small> · +{$noticeQueue.length - 1}</small>{/if}</p>
    {#if notice.action}<UiButton label={notice.action.label} text={notice.action.label} path={iconPaths.refresh} disabled={notice.busy} onclick={() => { const target = notice; void runNoticeAction(target).catch(problem => { recordException("notice.action", problem); notifyError(russian ? "Не удалось выполнить действие." : "Cannot complete this action.", target.ownerId, target.action); }); }} />{/if}
    <UiButton variant="icon" path={iconPaths[copiedId === notice.id ? "check" : "copy"]} label={copiedId === notice.id ? (russian ? "Отчёт скопирован" : "Report copied") : (russian ? "Копировать сообщение и журнал" : "Copy message and log")} disabled={copying} onclick={copyReport} />
    <UiButton class="ui-notice-close" variant="icon" tone="close" path={iconPaths.close} label={russian ? "Закрыть уведомление" : "Dismiss notification"} onclick={() => dismissNotice(notice.id)} />
  </aside>
{/if}
{#if !ownerId && $undoNotice}{@const undo = $undoNotice}<aside class="app-undo ui-notice ui-toast has-close" role="status" style:bottom={`${undo.bottomOffset + 8}px`}><p>{undo.message}</p><UiButton text={undo.label} label={undo.label} path={iconPaths.undo} disabled={undo.busy} onclick={() => { void runUndoAction(undo).catch(problem => recordException("trash.undo", problem)); }} /><UiButton class="ui-notice-close" variant="icon" tone="close" label={russian ? "Закрыть" : "Close"} path={iconPaths.close} onclick={() => { dismissUndo(undo.ownerId); undo.dismiss(); }} /></aside>{/if}
{#if reportDraft !== null}<ModalDialog title={russian ? "Диагностический отчёт" : "Diagnostic report"} layoutKey="notice-report" onclose={() => reportDraft = null}><TextEditor readOnly value={reportDraft} label={russian ? "Выделите и скопируйте отчёт" : "Select and copy the report"} rows={16} />{#snippet actions()}<UiButton label={russian ? "Копировать отчёт" : "Copy report"} text={russian ? "Копировать" : "Copy"} path={iconPaths.copy} onclick={() => { void navigator.clipboard.writeText(reportDraft!).then(() => reportDraft = null).catch(() => {}); }} />{/snippet}</ModalDialog>{/if}

<style>
  .app-notice { position: fixed; z-index: 200; top: calc(var(--app-nav-height) + env(safe-area-inset-top) + 6px); left: 50%; transform: translateX(-50%); width: min(600px, calc(100% - 16px)); }
  .app-undo { position: fixed; z-index: 180; left: 50%; transform: translateX(-50%); width: min(500px, calc(100% - 16px)); }
  :global(body:has([role="dialog"][aria-modal="true"])) .app-notice:not(.dialog-notice) { display: none; }
  :global(body:has([role="dialog"][aria-modal="true"])) .app-undo { display: none; }
  p { margin: 0; font-size: 12px; line-height: 1.45; }
  small { opacity: .7; }
</style>
