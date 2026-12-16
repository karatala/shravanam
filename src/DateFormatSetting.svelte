<script lang="ts">
  import UiHelp from "@karatala/ui-rachana/UiHelp.svelte";
  import UiTextInput from "@karatala/ui-rachana/UiTextInput.svelte";
  import { formatDateTime, isDateFormat } from "@karatala/karatala-ts/date-format";
  import { dateFormat, setDateFormat } from "./date-format";

  let { russian }: { russian: boolean } = $props();
  const text = (english: string, translation: string) => russian ? translation : english;
  let draft = $state($dateFormat);
  const valid = $derived(isDateFormat(draft));
</script>

<div class="setting-row date-format-setting">
  <span>
    <label for="settings-date-format">{text("Date and time format", "Формат даты и времени")}</label>
    <UiHelp label={text("Help", "Справка")} sections={[{ title: text("Date and time format", "Формат даты и времени"), text: text("Variables: YYYY year, MM month, MMM short month name, DD day, HH hour 00-23, hh hour 01-12 with A for AM or PM, ii minutes, ss seconds. Text in parentheses is shown dimmed in tables. Example: DD.MM.YYYY HH:ii", "Переменные: YYYY год, MM месяц, MMM краткое название месяца, DD день, HH час 00-23, hh час 01-12 вместе с A для AM или PM, ii минуты, ss секунды. Текст в скобках в таблицах показывается приглушённо. Пример: DD.MM.YYYY HH:ii") }]} />
  </span>
  <UiTextInput id="settings-date-format" type="text" spellcheck="false" maxlength={64} value={draft} aria-invalid={!valid} oninput={event => { draft = event.currentTarget.value; setDateFormat(draft); }} />
</div>
<small class="date-format-preview">{valid ? formatDateTime(Date.now(), $dateFormat, russian ? "ru" : "en") : text("Use a format such as DD MMM YYYY HH:ii(:ss) or MM/DD/YYYY hh:ii(:ss) A.", "Используйте формат вида DD MMM YYYY HH:ii(:ss) или MM/DD/YYYY hh:ii(:ss) A.")}</small>

<style>
  .date-format-setting { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
  .date-format-setting > span { display: inline-flex; align-items: center; gap: 4px; min-width: 0; }
  .date-format-setting :global(.ui-text-input) { flex: 0 0 min(52%, 180px); width: min(52%, 180px); }
  .date-format-preview { display: block; margin-top: 2px; color: var(--ui-text-muted); text-align: end; }
</style>
