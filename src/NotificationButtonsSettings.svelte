<script lang="ts">
  import UiHelp from "@karatala/ui-rachana/UiHelp.svelte";
  import UiSelect from "@karatala/ui-rachana/UiSelect.svelte";
  import Icon from "./Icon.svelte";
  import type { IconName } from "./icon-paths";
  import { canBeEmpty, notificationActions, notificationPlaces, setNotificationButton, type NotificationAction, type NotificationButtons } from "./notification-buttons";

  let { buttons, russian, disabled, onsave }: { buttons: NotificationButtons; russian: boolean; disabled: boolean; onsave: (buttons: NotificationButtons) => void } = $props();
  const text = (english: string, translation: string) => russian ? translation : english;
  const places = $derived({ backSecondary: text("Far left", "Крайняя слева"), back: text("Left of Play", "Слева от паузы"), forward: text("Right of Play", "Справа от паузы"), forwardSecondary: text("Far right", "Крайняя справа") });
  const actions = $derived<Record<NotificationAction, string>>({
    none: text("Empty", "Пусто"), "seek-back": text("Back", "Назад"), "seek-forward": text("Forward", "Вперёд"),
    previous: text("Previous recording", "Предыдущая запись"), next: text("Next recording", "Следующая запись"), bookmark: text("Bookmark", "Закладка"),
    repeat: text("Repeat", "Повтор"), shuffle: text("Shuffle", "Случайный порядок"), "ab-loop": text("A-B repeat", "Повтор A-B"), stop: text("Stop", "Стоп"),
  });
  const icons: Record<Exclude<NotificationAction, "none">, IconName> = { "seek-back": "rewind", "seek-forward": "forward", previous: "previous", next: "next", bookmark: "bookmarkAdd", repeat: "repeat", shuffle: "shuffle", "ab-loop": "abLoop", stop: "stop" };
</script>

{#snippet preview(action: NotificationAction)}<span class="place" class:empty={action === "none"} title={actions[action]}>{#if action !== "none"}<Icon name={icons[action]} size={20} />{/if}</span>{/snippet}

<div class="heading"><h3>{text("Notification buttons", "Кнопки в уведомлении")}</h3>
  <UiHelp label={text("Notification buttons help", "Справка о кнопках в уведомлении")} sections={[{ title: text("Notification and lock screen", "Уведомление и экран блокировки"), text: text("Play/Pause always stays in the middle. An action has one place: if you choose an action that is already shown, the two places change. Android decides how many buttons are visible; the collapsed notification can show only the middle ones. Headset buttons do not change.", "Кнопка «Пауза» всегда в середине. У действия одно место: если выбрать уже показанное действие, места поменяются. Сколько кнопок видно, решает Android; в свёрнутом уведомлении могут быть только средние. Кнопки гарнитуры не меняются.") }]} />
</div>
<div class="preview" role="img" aria-label={notificationPlaces.map(place => `${places[place]}: ${actions[buttons[place]]}`).join(", ")}>
  {@render preview(buttons.backSecondary)}{@render preview(buttons.back)}<span class="place main"><Icon name="pause" size={24} /></span>{@render preview(buttons.forward)}{@render preview(buttons.forwardSecondary)}
</div>
{#each notificationPlaces as place (place)}
  <div class="setting-row"><span>{places[place]}</span><UiSelect label={text("Notification button", "Кнопка в уведомлении") + " · " + places[place]} value={buttons[place]} {disabled} onchange={event => onsave(setNotificationButton(buttons, place, event.currentTarget.value as NotificationAction))}>
    {#each notificationActions.filter(action => action !== "none" || canBeEmpty(place)) as action (action)}<option value={action}>{actions[action]}</option>{/each}
  </UiSelect></div>
{/each}

<style>
  .heading { display: flex; align-items: center; justify-content: space-between; gap: 6px; margin-block-start: 14px; }
  .heading h3 { margin: 0; font-size: var(--ui-font-normal); font-weight: 600; color: var(--karatala-color-muted); }
  .preview { display: flex; align-items: center; justify-content: center; gap: 8px; padding: 8px; border-radius: 10px; background: var(--karatala-color-surface); color: var(--karatala-color-text); }
  .place { display: grid; place-items: center; width: 34px; height: 34px; border-radius: 50%; }
  .place.main { background: var(--karatala-color-neutral); }
  .place.empty { background: color-mix(in srgb, var(--karatala-color-neutral) 40%, transparent); }
</style>
