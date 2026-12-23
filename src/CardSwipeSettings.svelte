<script lang="ts">
  import UiCheckboxButton from "@karatala/ui-rachana/UiCheckboxButton.svelte";
  import UiSelect from "@karatala/ui-rachana/UiSelect.svelte";
  import ErrorNotice from "./ErrorNotice.svelte";
  import UiSegmentedControl from "@karatala/ui-rachana/UiSegmentedControl.svelte";
  import { iconPaths } from "./icon-paths";
  import { cardSwipes, isSwipeAction, setCardSwipe, swipeActionIds, type SwipeActionId, type SwipeDirection } from "./card-swipes";

  let { russian }: { russian: boolean } = $props();
  const text = (english: string, translation: string) => russian ? translation : english;
  const labels = $derived({
    append: text("Add to queue", "В конец очереди"), next: text("Play next", "После текущей"),
    edit: text("Edit", "Изменить"), share: text("Share", "Поделиться"), trash: text("Move to Trash", "В корзину"),
  });
  let direction = $state<SwipeDirection>("right");
  const actions = $derived($cardSwipes[direction]);
  let retry = $state<(() => void) | null>(null);

  function save(side: SwipeDirection, order: SwipeActionId[]) {
    try { setCardSwipe(side, order); retry = null; }
    catch { retry = () => save(side, order); }
  }
  function changePrimary(value: string) {
    save(direction, isSwipeAction(value) ? [value, ...actions.slice(1).filter(id => id !== value)] : []);
  }
</script>

<details class="swipe-settings">
  <summary>{text("Recording card swipes", "Свайпы по карточкам")}</summary>
  <div class="swipe-options">
    <div class="setting-row"><span>{text("Direction", "Направление")}</span><UiSegmentedControl hover="color" fillWidth showLabels label={text("Swipe direction", "Направление свайпа")} value={direction} options={[{ value: "left", label: text("Left", "Влево") }, { value: "right", label: text("Right", "Вправо") }]} icons={{ left: iconPaths.back, right: iconPaths.browserForward }} onchange={value => direction = value === "left" ? "left" : "right"} /></div>
    <div class="setting-row"><span>{text("Full swipe", "Полный свайп")}</span>
      <UiSelect label={text("Full swipe action", "Действие полного свайпа")} value={actions[0] ?? ""} onchange={event => changePrimary(event.currentTarget.value)}>
        <option value="">{text("Swipe off", "Свайп выключен")}</option>
        {#each swipeActionIds as id}<option value={id}>{labels[id]}</option>{/each}
      </UiSelect>
    </div>
    {#if actions.length}
      <span>{text("Extra buttons on a short swipe", "Дополнительные кнопки при коротком свайпе")}</span>
      <div class="extras">{#each swipeActionIds.filter(id => id !== actions[0]) as id (id)}
        <UiCheckboxButton compact label={labels[id]} checked={actions.includes(id)} onchange={checked => save(direction, checked ? [...actions, id] : actions.filter(item => item !== id))} />
      {/each}</div>
    {/if}
  </div>
</details>
{#if retry}<ErrorNotice message={text("Cannot save swipe settings.", "Не удалось сохранить настройки свайпов.")} action={{label:text("Retry", "Повторить"), run:retry}} />{/if}

<style>
  .swipe-settings { margin-block-start: 10px; }
  summary { cursor: pointer; font-size: var(--ui-font-normal); font-weight: 600; color: var(--karatala-color-muted); }
  /* Rows inside use the General settings .setting-row layout. */
  .swipe-options { display: grid; gap: 4px; margin-block: 6px; }
  .swipe-options > span { color: var(--karatala-color-muted); font-size: var(--ui-font-normal); }
  .extras { display: flex; flex-wrap: wrap; gap: 4px; }
</style>
