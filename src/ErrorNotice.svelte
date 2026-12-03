<script lang="ts">
  import AppNotice from "./AppNotice.svelte";
  import { localization } from "./localization";
  import { onDestroy, tick, untrack } from "svelte";
  import { notifyError, noticeOwner, dismissNoticeOwner, updateNoticeAction, noticeSummary, type NoticeAction } from "./notices";
  let { message, action }: { message?: string | null; action?: NoticeAction } = $props();
  const ownerId = noticeOwner();
  let anchor = $state<HTMLElement>();
  let insideDialog = $state(false);
  let reportedMessage = "";
  async function openSource() {
    if (!anchor) return;
    anchor.dispatchEvent(new CustomEvent("notice-source", { bubbles: true }));
    await tick();
    const scope = anchor.closest("form, section, dialog, [role=dialog]") ?? anchor.parentElement;
    scope?.scrollIntoView({ block: "nearest", inline: "nearest" });
    Array.from(scope?.querySelectorAll<HTMLElement>('input:invalid, textarea:invalid, input:not(:disabled):not([type=hidden]), button:not(:disabled)') ?? []).find(element => element.getClientRects().length && getComputedStyle(element).visibility !== "hidden")?.focus({ preventScroll: true });
  }
  function recoveryAction(): NoticeAction {
    return action ? { ...action, dismissOnSuccess: action.dismissOnSuccess ?? false } : { label: $localization.language === "ru" ? "Открыть" : "Open", dismissOnSuccess: true, run: openSource };
  }
  $effect(() => {
    if (!anchor) return;
    insideDialog = !!anchor.closest('dialog, [role="dialog"]');
    const next = message ?? "";
    if (next === reportedMessage) return;
    reportedMessage = next;
    dismissNoticeOwner(ownerId);
    if (next) notifyError(noticeSummary(next), ownerId, untrack(recoveryAction), next);
  });
  $effect(() => { updateNoticeAction(ownerId, recoveryAction()); });
  onDestroy(() => dismissNoticeOwner(ownerId));
</script>

<span hidden bind:this={anchor}></span>
{#if insideDialog}<AppNotice {ownerId} />{/if}
