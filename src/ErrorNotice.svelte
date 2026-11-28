<script lang="ts">
  import AppNotice from "./AppNotice.svelte";
  import { onDestroy } from "svelte";
  import { notifyError, noticeOwner, dismissNoticeOwner } from "./notices";
  let { message }: { message?: string | null } = $props();
  const ownerId = noticeOwner();
  let anchor = $state<HTMLElement>();
  let insideDialog = $state(false);
  let reportedMessage = "";
  $effect(() => {
    if (!anchor) return;
    insideDialog = !!anchor.closest('[role="dialog"]');
    const next = message ?? "";
    if (next === reportedMessage) return;
    reportedMessage = next;
    dismissNoticeOwner(ownerId);
    if (next) notifyError(next, ownerId);
  });
  onDestroy(() => dismissNoticeOwner(ownerId));
</script>

<span hidden bind:this={anchor}></span>
{#if insideDialog}<AppNotice {ownerId} />{/if}
