<script lang="ts">
  import UiButton from "@karatala/ui-rachana/UiButton.svelte";
  import { iconPaths } from "./icon-paths";
  import { noticeQueue, dismissNotice, runNoticeAction, notifyError } from "./notices";
  let { ownerId }: { ownerId?: number } = $props();
  const notice = $derived(ownerId ? $noticeQueue.find(item => item.ownerId === ownerId) : $noticeQueue[0]);
  const russian = document.documentElement.lang === "ru";
</script>

{#if notice}
  <aside class="app-notice ui-notice ui-toast has-close is-error" class:dialog-notice={!!ownerId} role="alert">
    <p>{notice.message}{#if $noticeQueue.length > 1}<small> · +{$noticeQueue.length - 1}</small>{/if}</p>
    {#if notice.action}<UiButton label={notice.action.label} text={notice.action.label} path={iconPaths.refresh} disabled={notice.busy} onclick={() => { void runNoticeAction(notice).catch(() => notifyError(russian ? "Не удалось выполнить действие." : "Cannot complete this action.", notice.ownerId, notice.action)); }} />{/if}
    <UiButton class="ui-notice-close" variant="icon" tone="close" path={iconPaths.close} label={russian ? "Закрыть уведомление" : "Dismiss notification"} onclick={() => dismissNotice(notice.id)} />
  </aside>
{/if}

<style>
  .app-notice { position: fixed; z-index: 200; top: calc(var(--app-nav-height) + env(safe-area-inset-top) + 6px); left: 50%; transform: translateX(-50%); width: min(600px, calc(100% - 16px)); }
  :global(body:has([role="dialog"][aria-modal="true"])) .app-notice:not(.dialog-notice) { display: none; }
  p { margin: 0; font-size: 12px; line-height: 1.45; }
  small { opacity: .7; }
</style>
