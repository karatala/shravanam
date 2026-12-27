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
  <div class="date-format-control">
    <UiTextInput id="settings-date-format" type="text" spellcheck="false" maxlength={64} value={draft} aria-invalid={!valid} oninput={event => { draft = event.currentTarget.value; setDateFormat(draft); }} />
    <small class="date-format-preview">{valid ? formatDateTime(Date.now(), $dateFormat, russian ? "ru" : "en") : text("Use a format such as DD MMM YYYY HH:ii(:ss) or MM/DD/YYYY hh:ii(:ss) A.", "Используйте формат вида DD MMM YYYY HH:ii(:ss) или MM/DD/YYYY hh:ii(:ss) A.")}</small>
  </div>
</div>

<style>
  /* The row layout comes from the Settings .setting-row rule; the preview stays under the field in the control column. */
  .date-format-setting > span { display: inline-flex; align-items: center; gap: var(--app-space-1); min-width: 0; }
  .date-format-control { display: grid; gap: var(--app-space-half); min-width: 0; }
  .date-format-preview { color: var(--karatala-color-muted); font-size: var(--ui-font-small); overflow-wrap: anywhere; }
</style>
