<script lang="ts">
  import ErrorNotice from "./ErrorNotice.svelte";
  import UiButton from "@karatala/ui-rachana/UiButton.svelte";
  import UiSelect from "@karatala/ui-rachana/UiSelect.svelte";
  import { iconPaths } from "./icon-paths";
  import { languageOptions, saveSubtitlePreferences, subtitleLanguageCodes, subtitlePreferences } from "./subtitle-preferences";
  let { russian = false }: { russian?: boolean } = $props();
  const text = (english: string, translation: string) => russian ? translation : english;
  let nextLanguage = $state("en");
  let failure = $state("");
  const options = $derived(languageOptions($subtitlePreferences.preferred, subtitleLanguageCodes, russian));
  const available = $derived(options.filter(option => !$subtitlePreferences.preferred.includes(option.value)));
  function save(preferred: string[]) {
    failure = "";
    try { saveSubtitlePreferences({ preferred }); }
    catch { failure = text("Cannot save subtitle languages. Allow local storage and try again.", "Не удалось сохранить языки. Разрешите локальное хранилище и повторите попытку."); }
  }
  function move(idx: number, offset: number) {
    const preferred = [...$subtitlePreferences.preferred];
    [preferred[idx], preferred[idx + offset]] = [preferred[idx + offset], preferred[idx]];
    save(preferred);
  }
</script>

<section aria-label={text("Preferred subtitle languages", "Предпочитаемые языки субтитров")}>
  <h3>{text("Subtitle languages", "Языки субтитров")}</h3>
  <div class="languages">{#each $subtitlePreferences.preferred as language, idx (idx)}<div class="language-row">
    <span class="priority">{idx + 1}</span>
    <UiSelect label={idx === 0 ? text("Primary subtitle language", "Основной язык субтитров") : text(`Preferred language ${idx + 1}`, `Предпочитаемый язык ${idx + 1}`)} value={language} onchange={event => save($subtitlePreferences.preferred.map((value, itemIdx) => itemIdx === idx ? event.currentTarget.value : value))}>
      {#each options.filter(option => option.value === language || !$subtitlePreferences.preferred.includes(option.value)) as option}<option value={option.value}>{option.label}</option>{/each}
    </UiSelect>
    <UiButton label={text("Move earlier", "Выше")} path={iconPaths.arrowUp} variant="icon" disabled={idx === 0} onclick={() => move(idx, -1)} />
    <UiButton label={text("Move later", "Ниже")} path={iconPaths.arrowDown} variant="icon" disabled={idx === $subtitlePreferences.preferred.length - 1} onclick={() => move(idx, 1)} />
    <UiButton label={text("Remove language", "Убрать язык")} path={iconPaths.close} variant="icon" disabled={$subtitlePreferences.preferred.length === 1} onclick={() => save($subtitlePreferences.preferred.filter((_, itemIdx) => itemIdx !== idx))} />
  </div>{/each}</div>
  {#if $subtitlePreferences.preferred.length < 6}<div class="language-row add-language"><span></span>
    <UiSelect label={text("Add subtitle language", "Добавить язык субтитров")} value={available.some(option => option.value === nextLanguage) ? nextLanguage : available[0]?.value ?? ""} onchange={event => nextLanguage = event.currentTarget.value}>{#each available as option}<option value={option.value}>{option.label}</option>{/each}</UiSelect>
    <UiButton label={text("Add language", "Добавить язык")} path={iconPaths.plus} variant="icon" disabled={!available.length} onclick={() => save([...$subtitlePreferences.preferred, available.some(option => option.value === nextLanguage) ? nextLanguage : available[0].value])} />
  </div>{/if}
  {#if failure}<ErrorNotice message={failure} />{/if}
</section>

<style>
  section { min-width: 0; }
  h3 { font-size: 12px; font-weight: 500; margin: 0 0 6px; }
  .languages { display: grid; gap: 4px; }
  .language-row { display: grid; grid-template-columns: 16px minmax(0, 1fr) auto auto auto; align-items: center; gap: 4px; max-width: 440px; }
  .priority { color: var(--ui-text-muted); font-size: 10px; }
  .add-language { margin-top: 4px; }
  @media (max-width: 540px) { .language-row { grid-template-columns: 12px minmax(0, 1fr) auto auto auto; gap: 3px; } }
</style>
