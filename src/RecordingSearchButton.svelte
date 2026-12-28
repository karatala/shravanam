<script lang="ts">
  import UiButton from "@karatala/ui/UiButton.svelte";
  import UiMiniPopup from "@karatala/ui-rachana/UiMiniPopup.svelte";
  import SearchPanel from "./SearchPanel.svelte";
  import { iconPaths } from "./icon-paths";
  import type { Library } from "./data/model";
  import type { SearchResult } from "./search-results";
  /** The search button beside More in the recording details (owner request of 2026-12-28): a popup searches the markers, texts, description, notes and comments of this recording, and a result opens its place. */
  let { library, mediaId, russian, onopen }: { library: Library | null; mediaId: string | null; russian: boolean; onopen: (result: SearchResult) => unknown } = $props();
  const label = $derived(russian ? "Поиск в этой записи" : "Search in this recording");
  let open = $state(false);
</script>

<UiMiniPopup bind:open {label} title={label} width={360} align="end" viewportPadding={8}>
  {#snippet trigger(props)}<UiButton size="medium" {...props} {label} path={iconPaths.search} variant="icon" disabled={!library || !mediaId} />{/snippet}
  {#if open && mediaId}<div class="recording-search"><SearchPanel {library} {mediaId} {russian} onopen={result => { open = false; onopen(result); }} /></div>{/if}
</UiMiniPopup>

<style>
  .recording-search { max-height: min(60vh, 520px); overflow: auto; }
</style>
