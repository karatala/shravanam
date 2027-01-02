<script lang="ts">
  import type { Snippet } from "svelte";
  import type { HTMLAttributes } from "svelte/elements";
  import UiTextInput from "@karatala/ui-rachana/UiTextInput.svelte";
  import UiCheckboxButton from "@karatala/ui-rachana/UiCheckboxButton.svelte";
  import Icon from "./Icon.svelte";
  import { showField } from "./keyboard-room";
  import type { IconName } from "./icon-paths";

  /**
   * One row of a marker list: the name at the left, then optional actions, then the colored icon of the kind and the time in one even right column.
   * The Player marker list, the Editor chapter and bookmark lists and the subtitle lines of the Text tab use this row, so the lists look and work the same.
   * A press on the time goes to the place. A press on the name opens the name field when `onrename` is given, otherwise it also goes to the place.
   */
  let { color, icon, timeText, timeLabel, name, placeholder = "", current = false, strong = false, seekDisabled = false, onseek, editing = false, inputLabel = "", maxlength = 160, disabled = false, onrename, onnameinput, oncommit, oncancel, selecting = false, checked = false, checkLabel = "", checkDisabled = false, oncheck, detail = "", extra, actions, input = $bindable(), ...rest }: {
    /** No icon: a subtitle line, which has no kind. */
    color: string; icon?: IconName; timeText: string; timeLabel: string;
    /** The name of the person; empty shows the quiet placeholder. */
    name: string; placeholder?: string;
    current?: boolean; strong?: boolean; seekDisabled?: boolean; onseek: () => unknown;
    editing?: boolean; inputLabel?: string; maxlength?: number; disabled?: boolean;
    onrename?: () => unknown; onnameinput?: (value: string) => unknown; oncommit?: () => unknown; oncancel?: () => unknown;
    selecting?: boolean; checked?: boolean; checkLabel?: string; checkDisabled?: boolean; oncheck?: (value: boolean) => unknown;
    /** A second line under the name, such as the text of a note; two lines at most. */
    detail?: string;
    extra?: Snippet; actions?: Snippet; input?: HTMLInputElement;
  } & Omit<HTMLAttributes<HTMLElement>, "color"> = $props();
  // A row that starts editing takes the focus itself and comes into view, so the keyboard of a phone does not cover the field.
  let ownInput = $state<HTMLInputElement>();
  // It waits two frames: the button that started the edit releases its pointer focus one frame after the press.
  $effect(() => { const field = ownInput; if (!editing || !field) return; let frame = requestAnimationFrame(() => { frame = requestAnimationFrame(() => { field.focus({ preventScroll: true }); field.select(); showField(field); }); }); return () => cancelAnimationFrame(frame); });
  $effect(() => { input = ownInput; });
  function pressName() {
    if (disabled) return;
    if (selecting) { if (!checkDisabled) oncheck?.(!checked); return; }
    if (onrename) onrename(); else if (!seekDisabled) onseek();
  }
</script>

<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<article {...rest} class={["marker-row", rest.class]} class:current class:strong class:selecting style:--marker-color={color}>
  <form class="marker-row-heading" onsubmit={event => { event.preventDefault(); oncommit?.(); }}>
    {#if selecting && oncheck}<span class="marker-select"><UiCheckboxButton compact appearance="mark" label={checkLabel} {checked} disabled={checkDisabled} onchange={value => oncheck(value)} text="" /></span>{/if}
    {#if editing && onnameinput}
      <div class="name-field"><UiTextInput bind:input={ownInput} type="text" aria-label={inputLabel} {maxlength} {placeholder} value={name} oninput={event => onnameinput(event.currentTarget.value)} onkeydown={event => { if (event.key === "Escape") { event.preventDefault(); oncancel?.(); } }} onblur={() => oncommit?.()} {disabled} /></div>
    {:else}
      <!-- The name is plain text, so a swipe over it works; it is not a button, because the shared swipe does not start on buttons.
        It has no touch hint (data-tooltip-disabled): a hint took the hold of the finger, so the hold did not start the selection and a stroke (owner note of 2026-12-30). -->
      <span class="marker-name-zone" class:placeholder={!name.trim()} role="button" tabindex="0" data-tooltip-disabled aria-label={onrename ? inputLabel : timeLabel} onclick={pressName} onkeydown={event => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); pressName(); } }}>{name.trim() || placeholder}</span>
    {/if}
    {@render extra?.()}
    <div class="marker-actions">{@render actions?.()}</div>
    <button type="button" class="row-time marker-time" aria-label={timeLabel} title={timeLabel} disabled={seekDisabled} onclick={() => onseek()}>{#if icon}<Icon name={icon} size={16} />{/if}<span class="time-text">{timeText}</span></button>
  </form>
  {#if detail}<p class="marker-detail">{detail}</p>{/if}
</article>

<style>
  .marker-row { width: 100%; box-sizing: border-box; max-width: 100%; min-height: 32px; padding: var(--app-space-half) var(--app-space-1); border-radius: var(--app-radius-control); background: var(--karatala-color-background); touch-action: pan-y; transition: transform .15s, opacity .15s; }
  .marker-row.strong .marker-name-zone { font-weight: 600; }
  .marker-row.current { color: var(--karatala-color-on-accent); background: var(--karatala-color-accent); }
  .marker-row.current .marker-name-zone.placeholder, .marker-row.current .row-time { color: inherit; }
  .marker-row.current .row-time :global(svg) { fill: currentColor; }
  /* In selection mode a held stroke selects rows; the page does not take the gesture. */
  .marker-row.selecting { user-select: none; -webkit-user-select: none; }
  .marker-row-heading { display: flex; align-items: center; gap: var(--app-space-1); margin: 0; }
  .marker-name-zone { flex: 1; min-width: 0; min-height: 28px; display: flex; align-items: center; padding-inline: var(--app-space-2); overflow-wrap: anywhere; font-size: var(--ui-font-normal); cursor: text; }
  .marker-name-zone.placeholder { color: var(--karatala-color-muted); }
  .marker-name-zone:has(+ :global(.segment-end)) { flex: 0 1 auto; }
  .name-field { flex: 1; min-width: 0; }
  .marker-actions { display: flex; align-items: center; gap: var(--app-space-1); margin-left: auto; }
  .marker-actions:empty { display: none; }
  .marker-select { display: flex; flex: 0 0 26px; align-items: center; justify-content: center; }
  /* On the accent row of the current place a checked mark takes the on-accent color, so it does not melt into the row. */
  .marker-row.current .marker-select :global(.ui-check-mark.checked) { color: var(--karatala-color-accent); background: var(--karatala-color-on-accent); }
  /* The right column of every row: the colored icon of the kind, then the time in one even column (it fits h:mm:ss in a long recording). No badge around the time. */
  .row-time { display: inline-flex; flex: 0 0 auto; align-items: center; gap: var(--app-space-2); margin-inline-start: auto; color: var(--karatala-color-muted); font-weight: 400; font-variant-numeric: tabular-nums; }
  .row-time :global(svg) { fill: var(--marker-color); }
  .time-text { min-width: var(--time-width, 5ch); text-align: end; }
  .marker-time { padding: var(--app-space-1) var(--app-space-half); border: none; border-radius: var(--app-radius-control); background: transparent; font: inherit; cursor: pointer; }
  .marker-time:hover:where(:global([data-ui-hover="true"] *)):not(:disabled) { color: var(--karatala-color-text); background: color-mix(in srgb, var(--karatala-color-text) 12%, transparent); }
  .marker-row.current .marker-time:hover:where(:global([data-ui-hover="true"] *)):not(:disabled) { color: inherit; }
  .marker-detail { display: -webkit-box; margin: 0; padding-inline: var(--app-space-2); overflow: hidden; color: var(--karatala-color-muted); font-size: var(--ui-font-small); overflow-wrap: anywhere; -webkit-line-clamp: 2; line-clamp: 2; -webkit-box-orient: vertical; }
  .marker-row.current .marker-detail { color: inherit; }
  .marker-time:disabled { color: var(--karatala-color-on-disabled); cursor: not-allowed; }
</style>
