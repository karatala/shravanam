<script lang="ts">
  import UiButton from "@karatala/ui/UiButton.svelte";
  import UiSegmentedGroup from "@karatala/ui-rachana/UiSegmentedGroup.svelte";
  import UiSegmentedButton from "@karatala/ui-rachana/UiSegmentedButton.svelte";
  import SettingsGroup from "./SettingsGroup.svelte";
  import { iconPaths } from "./icon-paths";
  import { defaultPlayerButtons, moveButton, playerButtonIcons, playerButtonIds, playerButtonLimits, playerButtonName, playerButtons, setPlayerButtons, splitButtons, type PlayerButtonId, type PlayerButtonPlace } from "./player-buttons";

  /** Settings, View, "Player buttons": a live preview, the place, the buttons on view in their order and the buttons to add. Everything not on view is in the More popup of the Player. */
  let { russian }: { russian: boolean } = $props();
  const text = (english: string, translation: string) => russian ? translation : english;
  let place = $state<PlayerButtonPlace>("title");
  const places: [PlayerButtonPlace, string, string][] = [["title", "Near the title", "У названия"], ["side", "Beside Play", "Рядом с «Играть»"], ["mini", "Mini player", "Мини-плеер"]];
  const list = $derived($playerButtons[place]);
  const full = $derived(list.length >= playerButtonLimits[place]);
  const rest = $derived(playerButtonIds.filter(id => !list.includes(id)));
  const side = $derived(splitButtons($playerButtons.side)), mini = $derived(splitButtons($playerButtons.mini));
  const name = (id: PlayerButtonId) => playerButtonName(id, russian);
  function save(next: PlayerButtonId[]) { setPlayerButtons({ ...$playerButtons, [place]: next }); }
  /** A button is never twice in the Player, so adding it near the title takes it away from beside Play, and the other way. */
  function add(id: PlayerButtonId) {
    if (full) return;
    const other = place === "title" ? "side" : place === "side" ? "title" : null;
    setPlayerButtons({ ...$playerButtons, [place]: [...list, id], ...(other ? { [other]: $playerButtons[other].filter(item => item !== id) } : {}) });
  }
  // The icon of a row is its handle: a finger, a pen or the mouse drags the row to another place, as in the queue; the arrows do the same from the keyboard.
  let dragged = $state<PlayerButtonId | null>(null);
  let listElement = $state<HTMLUListElement>();
  function beginDrag(event: PointerEvent, id: PlayerButtonId) { dragged = id; (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId); event.preventDefault(); }
  function moveDrag(event: PointerEvent) {
    if (!dragged || !listElement) return;
    const rows = [...listElement.querySelectorAll<HTMLElement>("li[data-button]")];
    const target = rows.findIndex(row => { const box = row.getBoundingClientRect(); return event.clientY >= box.top && event.clientY < box.bottom; });
    if (target < 0 || target === list.indexOf(dragged)) return;
    const next = list.filter(item => item !== dragged);
    next.splice(target, 0, dragged);
    save(next);
  }
  function endDrag() { dragged = null; }
  const placeName = (id: PlayerButtonPlace) => { const entry = places.find(item => item[0] === id)!; return russian ? entry[2] : entry[1]; };
</script>

{#snippet icon(id: PlayerButtonId)}{#if id === "speed"}<span class="speed-mark" aria-hidden="true">1×</span>{:else}<svg aria-hidden="true" viewBox="0 0 24 24" width="20" height="20"><path d={iconPaths[playerButtonIcons[id]]} fill="currentColor" /></svg>{/if}{/snippet}
{#snippet preview(ids: readonly PlayerButtonId[])}{#each ids as id (id)}<span class="preview-button" role="img" aria-label={name(id)} title={name(id)}>{@render icon(id)}</span>{/each}{/snippet}

<div id="player-buttons-setting">
<SettingsGroup title={text("Player buttons", "Кнопки плеера")}>
  <div class="preview" aria-label={text("Preview", "Как получится")}>
    <div class="preview-meta"><span class="preview-caption">{text("Near the title", "У названия")}</span><span class="preview-row">{@render preview($playerButtons.title)}<span class="preview-button" role="img" aria-label={text("More", "Ещё")}><svg aria-hidden="true" viewBox="0 0 24 24" width="20" height="20"><path d={iconPaths.more} fill="currentColor" /></svg></span></span></div>
    <div class="preview-grid"><span class="preview-row">{@render preview(side.left)}</span><span class="preview-play" aria-hidden="true"><svg viewBox="0 0 24 24" width="20" height="20"><path d={iconPaths.play} fill="currentColor" /></svg></span><span class="preview-row end">{@render preview(side.right)}</span></div>
    <div class="preview-grid mini"><span class="preview-row">{@render preview(mini.left)}</span><span class="preview-play small" aria-hidden="true"><svg viewBox="0 0 24 24" width="16" height="16"><path d={iconPaths.play} fill="currentColor" /></svg></span><span class="preview-row end">{@render preview(mini.right)}</span></div>
  </div>
  <UiSegmentedGroup label={text("Place of the buttons", "Место кнопок")} class="place-group">
    {#each places as entry (entry[0])}<UiSegmentedButton label={russian ? entry[2] : entry[1]} text={russian ? entry[2] : entry[1]} labelMode="all" fillWidth active={place === entry[0]} onclick={() => place = entry[0]} />{/each}
  </UiSegmentedGroup>
  <div class="list-head"><span class="caption">{text("On view", "На виду")}</span><span class="count">{list.length} {text("of", "из")} {playerButtonLimits[place]}{#if full}, {text("no free place", "место занято")}{/if}</span></div>
  <ul class="on-view" bind:this={listElement} aria-label={`${text("On view", "На виду")}: ${placeName(place)}`}>
    {#each list as id, idx (id)}
      <li data-button={id} class:dragged={dragged === id}>
        <UiButton class="row-handle" label={`${text("Drag to reorder", "Потяните, чтобы переставить")}: ${name(id)}`} title={text("Drag to reorder", "Потяните, чтобы переставить")} variant="icon" filled={false} size="large" path={iconPaths[playerButtonIcons[id]]}
          onpointerdown={event => beginDrag(event, id)} onpointermove={moveDrag} onpointerup={endDrag} onpointercancel={endDrag} onlostpointercapture={endDrag} /><span class="row-name">{name(id)}</span>
        <UiButton label={`${text("Earlier", "Раньше")}: ${name(id)}`} variant="icon" filled={false} size="large" path={iconPaths.collapse} disabled={idx === 0} onclick={() => save(moveButton(list, id, -1))} />
        <UiButton label={`${text("Later", "Позже")}: ${name(id)}`} variant="icon" filled={false} size="large" path={iconPaths.expand} disabled={idx === list.length - 1} onclick={() => save(moveButton(list, id, 1))} />
        <UiButton label={`${text("Remove", "Убрать")}: ${name(id)}`} variant="icon" filled={false} size="large" path={iconPaths.close} onclick={() => save(list.filter(item => item !== id))} />
      </li>
    {:else}<li class="empty">{text("No buttons here yet", "Здесь пока нет кнопок")}</li>{/each}
  </ul>
  <span class="caption">{text("Add here", "Добавить сюда")}</span>
  <div class="add-list">{#each rest as id (id)}<UiButton size="medium" label={`${text("Add", "Добавить")}: ${name(id)}`} text={name(id)} path={iconPaths[playerButtonIcons[id]]} disabled={full} onclick={() => add(id)} />{/each}</div>
  <div class="reset"><UiButton size="medium" label={text("Restore the usual buttons", "Вернуть как было")} text={text("Restore", "Вернуть как было")} path={iconPaths.restore} disabled={JSON.stringify($playerButtons) === JSON.stringify(defaultPlayerButtons)} onclick={() => setPlayerButtons(defaultPlayerButtons)} /></div>
</SettingsGroup>
</div>

<style>
  /* Customize buttons scrolls here; the margin keeps the heading below the page navigation. */
  #player-buttons-setting { scroll-margin-top: calc(var(--app-nav-height, 40px) + 56px); }
  .preview { display: grid; gap: var(--app-space-2); padding: var(--app-space-2); border-radius: var(--app-radius-control); background: var(--karatala-color-background); }
  .preview-meta { display: flex; align-items: center; justify-content: space-between; gap: var(--app-space-2); min-width: 0; }
  .preview-caption { color: var(--karatala-color-muted); font-size: var(--ui-font-small); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .preview-row { display: flex; align-items: center; gap: var(--app-space-half); min-width: 0; }
  .preview-row.end { justify-content: flex-end; }
  .preview-grid { display: grid; grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr); align-items: center; gap: var(--app-space-1); }
  .preview-grid.mini { padding: var(--app-space-half) var(--app-space-1); border-radius: var(--app-radius-control); background: var(--karatala-color-surface); }
  .preview-button { display: grid; place-items: center; width: 32px; height: 32px; color: var(--karatala-color-text); }
  .preview-play { display: grid; place-items: center; width: var(--karatala-control-large); height: var(--karatala-control-large); border-radius: 50%; background: var(--karatala-color-accent); color: var(--app-on-cover); }
  .preview-play.small { width: var(--karatala-control-medium); height: var(--karatala-control-medium); }
  .speed-mark { font-weight: 600; font-size: var(--ui-font-small); }
  #player-buttons-setting :global(.place-group) { display: flex; width: 100%; margin-block: var(--app-space-2) var(--app-space-half); }
  #player-buttons-setting :global(.place-group .ui-button) { flex: 1 1 0 !important; width: auto !important; min-width: 0 !important; max-width: none !important; white-space: nowrap; }
  .list-head { display: flex; align-items: baseline; justify-content: space-between; gap: var(--app-space-2); margin-block-start: var(--app-space-2); }
  .caption { color: var(--karatala-color-muted); font-size: var(--ui-font-small); font-weight: 600; }
  .count { color: var(--karatala-color-muted); font-size: var(--ui-font-small); }
  .on-view { display: grid; gap: var(--app-space-half); margin: 0; padding: 0; list-style: none; }
  .on-view li { display: flex; align-items: center; gap: var(--app-space-1); min-height: var(--karatala-row-double); border-radius: var(--app-radius-control); background: var(--karatala-color-background); }
  .on-view :global(.row-handle) { flex: none; touch-action: none; cursor: grab; }
  .on-view li.dragged { opacity: .5; }
  .on-view li.empty { color: var(--karatala-color-muted); cursor: default; padding-block: var(--app-space-2); }
  .row-name { flex: 1; min-width: 0; overflow-wrap: anywhere; }
  .add-list { display: flex; flex-wrap: wrap; gap: var(--app-space-2); }
  .reset { display: flex; justify-content: flex-end; margin-block-start: var(--app-space-2); }
</style>
