<script lang="ts">
  import UiButton from "@karatala/ui/UiButton.svelte";
  import UiMiniPopup from "@karatala/ui-rachana/UiMiniPopup.svelte";
  import { localization } from "./localization";

  /** A button for an action that cannot be taken back. A small popup next to it says what changes, and only its red button runs the action. */
  let { label, text: caption, path, variant, disabled = false, message, confirm, run }: { label: string; text?: string; path?: string; variant?: "control" | "icon"; disabled?: boolean; message: string; confirm: string; run: () => unknown } = $props();
  const russian = $derived($localization.language === "ru");
  let open = $state(false), pending = $state(false);
  async function accept() {
    pending = true;
    try { await run(); } finally { pending = false; open = false; }
  }
</script>

<UiMiniPopup bind:open {label} {pending} width={260} align="end">
  {#snippet trigger(props)}<UiButton size="medium" {...props} {label} text={caption} {path} {variant} {disabled} />{/snippet}
  <p class="confirm-text">{message}</p>
  <div class="confirm-actions"><UiButton size="medium" label={russian ? "Отмена" : "Cancel"} text={russian ? "Отмена" : "Cancel"} disabled={pending} onclick={() => { open = false; }} /><UiButton size="medium" label={confirm} text={confirm} tone="danger" disabled={pending || disabled} onclick={accept} /></div>
</UiMiniPopup>

<style>
  .confirm-text { margin: 0 0 var(--app-space-2); line-height: 1.4; overflow-wrap: anywhere; }
  .confirm-actions { display: flex; justify-content: flex-end; flex-wrap: wrap; gap: var(--app-space-1); }
</style>
