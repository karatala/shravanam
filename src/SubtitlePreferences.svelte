<script lang="ts">
  import ErrorNotice from "./ErrorNotice.svelte";
  import UiButton from "@karatala/ui/UiButton.svelte";
  import UiSelect from "@karatala/ui-rachana/UiSelect.svelte";
  import { iconPaths } from "./icon-paths";
  import { automaticSubtitlePreferences, languageOptions, saveSubtitlePreferences, subtitleLanguageCodes, subtitlePreferences } from "./subtitle-preferences";
  let { russian = false }: { russian?: boolean } = $props();
  const text = (english: string, translation: string) => russian ? translation : english;
  let nextLanguage = $state("");
  let failure = $state("");
  const options = $derived(languageOptions($subtitlePreferences.preferred, subtitleLanguageCodes, russian));
  const available = $derived(options.filter(option => !$subtitlePreferences.preferred.includes(option.value)));
  function save(preferred: string[] | null) {
    failure = "";
    try { saveSubtitlePreferences(preferred ? { preferred } : null); nextLanguage = ""; }
    catch { failure = text("Cannot save subtitle languages. Allow local storage and try again.", "Не удалось сохранить языки. Разрешите локальное хранилище и повторите попытку."); }
  }
  function move(idx: number, offset: number) {
    const preferred = [...$subtitlePreferences.preferred];
    [preferred[idx], preferred[idx + offset]] = [preferred[idx + offset], preferred[idx]];
    save(preferred);
  }
</script>

<section aria-label={text("Preferred subtitle languages", "Предпочитаемые языки субтитров")}>
  <div class="language-heading">
    <h3>{text("Subtitle languages", "Языки субтитров")}</h3>
    <UiButton label={text("Detect subtitle languages automatically", "Определять языки субтитров автоматически")} text={text("Automatic order", "Автопорядок")} active={$automaticSubtitlePreferences} disabled={$automaticSubtitlePreferences} onclick={() => save(null)} />
  </div>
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
    <UiSelect label={text("Add subtitle language", "Добавить язык субтитров")} value={nextLanguage} onchange={event => nextLanguage = event.currentTarget.value}><option value="" disabled>{text("Choose language…", "Выберите язык…")}</option>{#each available as option}<option value={option.value}>{option.label}</option>{/each}</UiSelect>
    <UiButton label={text("Add language", "Добавить язык")} path={iconPaths.plus} variant="icon" disabled={!available.some(option => option.value === nextLanguage)} onclick={() => save([...$subtitlePreferences.preferred, nextLanguage])} />
  </div>{/if}
  {#if failure}<ErrorNotice message={failure} />{/if}
</section>

<style>
  section { min-width: 0; }
  .language-heading { display: flex; align-items: center; justify-content: space-between; gap: 6px; max-width: 440px; margin-bottom: 6px; }
  h3 { font-size: var(--ui-font-normal); font-weight: 500; margin: 0; }
  .languages { display: grid; gap: 4px; }
  .language-row { display: grid; grid-template-columns: 16px minmax(0, 1fr) auto auto auto; align-items: center; gap: 4px; max-width: 440px; }
  .priority { color: var(--karatala-color-muted); font-size: var(--ui-font-small); }
  .add-language { margin-top: 4px; }
  @media (max-width: 540px) { .language-row { grid-template-columns: 12px minmax(0, 1fr) auto auto auto; gap: 3px; } }
</style>
