<script lang="ts">
  import { formatDateTime } from "@karatala/karatala-ts/date-format";
  import UiButton from "@karatala/ui/UiButton.svelte";
  import type { TextVersion } from "./data/model";
  import { dateFormat } from "./date-format";

  /**
   * Other versions of a note, a description or a subtitle track (2026-12-28): texts that lost a conflict of the exchange on this device (data/db/versions.ts).
   * The More menu of the tab opens this list; "Use this version" makes the text current, and its save removes it from the versions. One view for recordings, playlists and channels.
   */
  let { versions, russian, disabled = false, ontake }: { versions: TextVersion[]; russian: boolean; disabled?: boolean; ontake: (text: string) => void } = $props();
  const text = (english: string, translation: string) => russian ? translation : english;
</script>

<div class="text-versions">
  <p>{text("These texts were changed on another device at the same time and lost to the later change. Take one back or keep the current text.", "Эти тексты изменили на другом устройстве в то же время, и их заменило более позднее изменение. Верните нужный или оставьте текущий текст.")}</p>
  <ul>{#each versions as version}<li><span class="version-text">{formatDateTime(version.changed * 1000, $dateFormat, russian ? "ru" : "en")} · {version.text}</span><UiButton size="medium" label={text("Use this version", "Взять эту версию")} {disabled} onclick={() => ontake(version.text)} text={text("Use this version", "Взять эту версию")} /></li>{/each}</ul>
</div>

<style>
  .text-versions p, .text-versions li { font-size: var(--ui-font-normal); line-height: 1.45; color: var(--karatala-color-text); }
  .text-versions ul { padding: 0; margin: var(--app-space-2) 0 0; list-style: none; }
  .text-versions li { display: flex; flex-wrap: wrap; gap: var(--app-space-2); align-items: center; margin-top: var(--app-space-1); overflow-wrap: anywhere; }
  .version-text { flex: 1 1 12rem; white-space: pre-wrap; }
</style>
