<script lang="ts">
  import UiHelp from "@karatala/ui-rachana/UiHelp.svelte";
  import UiSelect from "@karatala/ui-rachana/UiSelect.svelte";
  import UiSwitch from "@karatala/ui-rachana/UiSwitch.svelte";
  import SettingsGroup from "./SettingsGroup.svelte";
  import { volumeKeyActions, volumeKeysChanged, type VolumeKeyAction, type VolumeKeys } from "./volume-keys";

  let { keys, russian, disabled, onsave }: { keys: VolumeKeys; russian: boolean; disabled: boolean; onsave: (keys: VolumeKeys) => void } = $props();
  const text = (english: string, translation: string) => russian ? translation : english;
  const actions = $derived<Record<VolumeKeyAction, string>>({
    volume: text("Sound volume", "Громкость"), "seek-back": text("Back", "Назад"), "seek-forward": text("Forward", "Вперёд"),
    previous: text("Previous recording", "Предыдущая запись"), next: text("Next recording", "Следующая запись"),
    bookmark: text("Bookmark", "Закладка"), "play-pause": text("Play or pause", "Пуск или пауза"),
  });
  const places = $derived([{ id: "up" as const, label: text("Volume up key", "Кнопка «Громче»") }, { id: "down" as const, label: text("Volume down key", "Кнопка «Тише»") }]);
</script>

<SettingsGroup title={text("Volume keys", "Кнопки громкости")}>
  {#snippet help()}<UiHelp label={text("Volume keys help", "Справка о кнопках громкости")} sections={[
    { title: text("In the application", "В приложении"), text: text("A short press does the chosen action. Hold the key to change the volume as usual. In other applications the keys always change the volume.", "Короткое нажатие выполняет выбранное действие. Удерживайте кнопку, чтобы менять громкость как обычно. В других приложениях кнопки всегда меняют громкость.") },
    { title: text("With the screen off", "При погашенном экране"), text: text("The actions work only while a recording plays. A key with an action does not change the volume then: turn the screen on for that. Some phones do not give these keys to applications when the screen is off. Each press also tells the sleep timer that you are awake.", "Действия работают, только пока запись играет. Кнопка с действием в это время не меняет громкость: для этого включите экран. Некоторые телефоны не передают эти кнопки приложениям при погашенном экране. Каждое нажатие также сообщает таймеру сна, что вы не спите.") },
  ]} />{/snippet}
{#each places as place (place.id)}
  <div class="setting-row"><span>{place.label}</span><UiSelect label={place.label} value={keys[place.id]} {disabled} onchange={event => onsave({ ...keys, [place.id]: event.currentTarget.value as VolumeKeyAction })}>
    {#each volumeKeyActions as action (action)}<option value={action}>{actions[action]}</option>{/each}
  </UiSelect></div>
{/each}
{#if volumeKeysChanged(keys)}<div class="setting-row natural"><span>{text("Also with the screen off", "И при погашенном экране")}</span><UiSwitch text="" label={text("Also with the screen off", "И при погашенном экране")} checked={keys.screenOff} {disabled} onchange={screenOff => onsave({ ...keys, screenOff })} /></div>{/if}
</SettingsGroup>
