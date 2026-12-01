<script lang="ts">
  import UiIcon from "@karatala/ui-rachana/UiIcon.svelte";
  import { iconPaths, type IconName } from "./icon-paths";
  let { name, size = 20, label }: { name: IconName; size?: number; label?: string } = $props();
</script>
<UiIcon path={iconPaths[name]} {size} {label} class="shravanam-icon" />
<style>:global(svg.shravanam-icon) { display: block; flex: 0 0 auto; pointer-events: none; }</style>
