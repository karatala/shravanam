<script lang="ts">
  import UiCheckboxButton from "@karatala/ui-rachana/UiCheckboxButton.svelte";
  import UiSelect from "@karatala/ui-rachana/UiSelect.svelte";
  import ErrorNotice from "./ErrorNotice.svelte";
  import SettingsGroup from "./SettingsGroup.svelte";
  import { cardSwipes, isSwipeAction, setCardSwipe, swipeActionIds, swipeActionLabel, type SwipeActionId, type SwipeDirection } from "./card-swipes";

  let { russian }: { russian: boolean } = $props();
  const text = (english: string, translation: string) => russian ? translation : english;
  const labels = $derived(Object.fromEntries(swipeActionIds.map(id => [id, swipeActionLabel(id, russian)])) as Record<SwipeActionId, string>);
  const sides = $derived([{ side: "right" as const, label: text("Swipe right", "Свайп вправо") }, { side: "left" as const, label: text("Swipe left", "Свайп влево") }]);
  let retry = $state<(() => void) | null>(null);

  function save(side: SwipeDirection, order: SwipeActionId[]) {
    try { setCardSwipe(side, order); retry = null; }
    catch { retry = () => save(side, order); }
  }
  function changePrimary(side: SwipeDirection, value: string) {
    const actions = $cardSwipes[side];
    save(side, isSwipeAction(value) ? [value, ...actions.slice(1).filter(id => id !== value)] : []);
  }
</script>

<SettingsGroup title={text("Recording card swipes", "Свайпы по карточкам")}>
  {#each sides as { side, label } (side)}
    {@const actions = $cardSwipes[side]}
    <div class="setting-row"><span>{label}</span>
      <UiSelect label={`${label}: ${text("full swipe", "полный свайп")}`} value={actions[0] ?? ""} onchange={event => changePrimary(side, event.currentTarget.value)}>
        <option value="">{text("Swipe off", "Свайп выключен")}</option>
        {#each swipeActionIds as id}<option value={id}>{labels[id]}</option>{/each}
      </UiSelect>
    </div>
    {#if actions.length}
      <div class="extras" role="group" aria-label={`${label}: ${text("extra buttons on a short swipe", "дополнительные кнопки при коротком свайпе")}`}>
        <small>{text("Extra buttons on a short swipe", "Дополнительные кнопки при коротком свайпе")}</small>
        {#each swipeActionIds.filter(id => id !== actions[0]) as id (id)}
          <UiCheckboxButton compact label={labels[id]} checked={actions.includes(id)} onchange={checked => save(side, checked ? [...actions, id] : actions.filter(item => item !== id))} />
        {/each}
      </div>
    {/if}
  {/each}
</SettingsGroup>
{#if retry}<ErrorNotice message={text("Cannot save swipe settings.", "Не удалось сохранить настройки свайпов.")} action={{label:text("Retry", "Повторить"), run:retry}} />{/if}

<style>
  .extras { display: flex; flex-wrap: wrap; align-items: center; gap: var(--app-space-1); padding-block: var(--app-space-half) var(--app-space-2); }
  .extras small { flex-basis: 100%; color: var(--karatala-color-muted); font-size: var(--ui-font-small); }
</style>
