<script lang="ts">
  import { linkedParts } from "./details-tabs";

  /**
   * A description or a note in read mode: plain text with web links and times such as 12:34 (2026-12-28). A time is a button that goes to that place when `onseek` is given; else it stays text, as in the description of a list.
   * The description and the note of a recording and of a list use this one view.
   * `onedit` (a note or a description, owner request of 2026-12-29): a press on the plain text starts editing; times and links keep their own action, and a scroll touch or a text selection does not edit. The editor stays reachable from the keyboard through the edit mode of the details.
   */
  let { value, duration = Infinity, disabled = false, onseek, onopenlink, onedit, class: className = "" }: { value: string; duration?: number; disabled?: boolean; onseek?: (time: number) => void; onopenlink?: (url: string) => void; onedit?: () => void; class?: string } = $props();
  /** A press that moved more than 8 px (a scroll or a drag) or that selected text does not start editing. */
  let pressAt: { x: number; y: number } | null = null;
  function pressText(event: MouseEvent) {
    const moved = pressAt !== null && Math.hypot(event.clientX - pressAt.x, event.clientY - pressAt.y) > 8;
    pressAt = null;
    if (!onedit || moved || !!globalThis.getSelection?.()?.toString() || event.target instanceof Element && event.target.closest("a, button")) return;
    onedit();
  }
</script>

<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions (a pointer shortcut only; the keyboard opens the same editor through the edit mode) -->
<p class="linked-text {className}" class:editable={!!onedit} onpointerdown={event => { pressAt = { x: event.clientX, y: event.clientY }; }} onclick={pressText}>{#each linkedParts(value, onseek ? duration : 0) as part, idx (idx)}{#if part.kind === "time" && onseek}<button type="button" class="linked-time" {disabled} onclick={() => onseek(part.time)}>{part.text}</button>{:else if part.kind === "link" && onopenlink}<a href={part.url} rel="noopener noreferrer" onclick={event => { event.preventDefault(); onopenlink?.(part.url); }}>{part.text}</a>{:else}{part.text}{/if}{/each}</p>

<style>
  .linked-text { white-space: pre-wrap; overflow-wrap: anywhere; }
  .linked-text.editable { cursor: text; }
  .linked-text a { color: var(--karatala-color-focus); overflow-wrap: anywhere; }
  .linked-time { padding: 0; border: none; background: none; color: var(--karatala-color-focus); font: inherit; font-variant-numeric: tabular-nums; cursor: pointer; }
  .linked-time:not(:disabled):hover:where(:global([data-ui-hover="true"] *)) { text-decoration: underline; }
  .linked-time:disabled { color: var(--karatala-color-muted); cursor: default; }
</style>
