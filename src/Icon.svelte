<script lang="ts">
  import UiIcon from "@karatala/ui-rachana/UiIcon.svelte";
  import { iconPaths, type IconName } from "./icon-paths";
  let { name, size = 20 }: { name: IconName; size?: number } = $props();
</script>
<UiIcon path={iconPaths[name]} {size} class="shravanam-icon" />
<style>:global(svg.shravanam-icon) { display: block; flex: 0 0 auto; pointer-events: none; }</style>
