<script lang="ts">
  import { linkedParts } from "./details-tabs";

  /**
   * A description or a note in read mode: plain text with web links and times such as 12:34 (2026-12-28). A time is a button that goes to that place when `onseek` is given; else it stays text, as in the description of a list.
   * The description and the note of a recording and of a list use this one view.
   */
  let { value, duration = Infinity, disabled = false, onseek, onopenlink, class: className = "" }: { value: string; duration?: number; disabled?: boolean; onseek?: (time: number) => void; onopenlink?: (url: string) => void; class?: string } = $props();
</script>

<p class="linked-text {className}">{#each linkedParts(value, onseek ? duration : 0) as part, idx (idx)}{#if part.kind === "time" && onseek}<button type="button" class="linked-time" {disabled} onclick={() => onseek(part.time)}>{part.text}</button>{:else if part.kind === "link" && onopenlink}<a href={part.url} rel="noopener noreferrer" onclick={event => { event.preventDefault(); onopenlink?.(part.url); }}>{part.text}</a>{:else}{part.text}{/if}{/each}</p>

<style>
  .linked-text { white-space: pre-wrap; overflow-wrap: anywhere; }
  .linked-text a { color: var(--karatala-color-focus); overflow-wrap: anywhere; }
  .linked-time { padding: 0; border: none; background: none; color: var(--karatala-color-focus); font: inherit; font-variant-numeric: tabular-nums; cursor: pointer; }
  .linked-time:disabled { color: var(--karatala-color-muted); cursor: default; }
</style>
