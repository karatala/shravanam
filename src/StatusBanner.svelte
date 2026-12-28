<script lang="ts">
  import UiButton from "@karatala/ui/UiButton.svelte";
  import UiIcon from "@karatala/ui-rachana/UiIcon.svelte";
  import InlineSpinner from "./InlineSpinner.svelte";
  import WorkBanner from "./WorkBanner.svelte";
  import { iconPaths } from "./icon-paths";
  /**
   * A status in the common banner (owner note of 2026-12-28, in place of the status row of the Player): a spinner while the work runs, the text, a short
   * note such as "Taking longer than usual", one action such as Retry and Close.
   */
  let { text, facts = "", busy = false, action, closeLabel, bottomOffset = 0, height = $bindable(0), onclose }: { text: string; facts?: string; busy?: boolean; action?: { label: string; run: () => unknown }; closeLabel: string; bottomOffset?: number; height?: number; onclose: () => void } = $props();
</script>

<WorkBanner title={text} {facts} label={text} {bottomOffset} bind:height>
  {#snippet icon()}{#if busy}<InlineSpinner label={text} delay={false} />{:else}<UiIcon path={iconPaths.waiting} size={20} />{/if}{/snippet}
  {#snippet actions()}
    {#if action}<UiButton size="medium" label={action.label} text={action.label} onclick={() => void action?.run()} />{/if}
    <UiButton size="medium" variant="icon" label={closeLabel} path={iconPaths.close} onclick={onclose} />
  {/snippet}
</WorkBanner>
