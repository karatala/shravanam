<script lang="ts">
  import AppNotice from "./AppNotice.svelte";
  import { notifyError, noticeOwner } from "./notices";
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
    if (next) notifyError(next, insideDialog ? ownerId : undefined);
  });
</script>

<span hidden bind:this={anchor}></span>
{#if insideDialog}<AppNotice {ownerId} />{/if}
