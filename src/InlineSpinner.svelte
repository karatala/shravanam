<script lang="ts">
  import UiLoading from "@karatala/ui-rachana/UiLoading.svelte";

  // The shared UiLoading spinner at a small inline size for status lines and busy buttons.
  // A status line shows it only after 300 ms, so a fast operation does not blink; its place is kept from the start, so nothing moves. A busy button passes delay={false}, because its content is hidden at once.
  // tone "current" takes the color of the parent, for a spinner on a colored surface.
  let { label, class: className = "", delay = true, tone = "accent" }: { label: string; class?: string; delay?: boolean; tone?: "accent" | "current" } = $props();
</script>

<span class="inline-spinner {className}" class:delayed={delay}><UiLoading {label} size={16} inline {tone} /></span>

<style>
  .inline-spinner { display: inline-flex; flex: none; width: 16px; height: 16px; vertical-align: middle; }
  .delayed { animation: spinner-appear 0s 300ms both; }
  @keyframes spinner-appear { from { visibility: hidden; } to { visibility: visible; } }
</style>
