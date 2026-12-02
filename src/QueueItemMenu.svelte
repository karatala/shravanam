<script lang="ts">
  import UiButton from "@karatala/ui-rachana/UiButton.svelte";
  import UiContextMenu from "@karatala/ui-rachana/UiContextMenu.svelte";
  import { iconPaths } from "./icon-paths";

  let { mediaIds, russian, disabled = false, onqueue }: { mediaIds: string[]; russian: boolean; disabled?: boolean; onqueue: (mediaIds: string[], afterCurrent: boolean) => Promise<unknown> } = $props();
  let menu = $state<{ openFromTrigger: (trigger: HTMLElement, keyboard: boolean) => boolean }>();
  const label = $derived(russian ? "Действия с очередью" : "Queue actions");
  function queue(afterCurrent: boolean) { void onqueue(mediaIds, afterCurrent).catch(() => undefined); }
</script>

<UiContextMenu bind:this={menu} {label} holdOnControls={false} actionsFor={() => [
  { label: russian ? "После текущей" : "Play next", path: iconPaths.forward, run: () => queue(true) },
  { label: russian ? "В конец очереди" : "Add to end of queue", path: iconPaths.playlist, run: () => queue(false) },
]}>
  <UiButton {label} {disabled} path={iconPaths.more} variant="icon" size={24} onclick={event => menu?.openFromTrigger(event.currentTarget as HTMLElement, event.detail === 0)} />
</UiContextMenu>
