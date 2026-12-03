<script lang="ts">
  import UiCheckboxButton from "@karatala/ui-rachana/UiCheckboxButton.svelte";
  import UiSelect from "@karatala/ui-rachana/UiSelect.svelte";
  import ErrorNotice from "./ErrorNotice.svelte";
  import SegmentedControl from "./SegmentedControl.svelte";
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
    <SegmentedControl label={text("Swipe direction", "Направление свайпа")} value={direction} options={[{ value: "left", label: text("Swipe left", "Влево"), icon: "back" }, { value: "right", label: text("Swipe right", "Вправо"), icon: "browserForward" }]} onchange={value => direction = value} />
    <div class="primary"><span>{text("Full swipe", "Полный свайп")}</span>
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
  .swipe-settings { margin-block: 8px; max-width: 400px; }
  summary { cursor: pointer; font-weight: 500; }
  .swipe-options { display: grid; justify-items: start; gap: 6px; margin-block: 6px; }
  .primary { display: grid; grid-template-columns: auto minmax(0, 1fr); align-items: center; gap: 8px; width: 100%; }
  .extras { display: flex; flex-wrap: wrap; gap: 4px; }
</style>
