<script lang="ts">
  import UiButton from "@karatala/ui/UiButton.svelte";
  import UiTextInput from "@karatala/ui-rachana/UiTextInput.svelte";
  import Icon from "./Icon.svelte";
  import SettingsGroup from "./SettingsGroup.svelte";
  import { iconPaths } from "./icon-paths";
  import { findSettings, settingsBlocks, settingsTitles, type SettingsEntry, type SettingsPlace, type SettingsSectionId } from "./settings-sections";

  /** The list of settings sections with the search. Each row shows the current state of its section in one line. */
  let { russian, current = "", summaries, places, query = $bindable(""), onopen }: { russian: boolean; current?: SettingsSectionId | ""; summaries: Partial<Record<SettingsSectionId, string>>; places: ReadonlySet<SettingsPlace>; query?: string; onopen: (section: SettingsSectionId, found?: SettingsEntry, keyboard?: boolean) => void } = $props();
  const text = (english: string, translation: string) => russian ? translation : english;
  const title = (section: SettingsSectionId) => russian ? settingsTitles[section].ru : settingsTitles[section].en;
  const found = $derived(findSettings(query, places, russian));
</script>

<div class="settings-home">
  <UiTextInput type="search" path={iconPaths.search} bind:value={query} aria-label={text("Search in settings", "Поиск в настройках")} placeholder={text("Search settings", "Поиск настроек")} autocomplete="off" spellcheck="false" />
  {#if query.trim()}
    <SettingsGroup title={text("Found", "Найдено")}>
      {#each found as item (item.section + item.en)}
        <UiButton variant="row" class="section-row" label={`${russian ? item.ru : item.en} · ${title(item.section)}`} onclick={event => onopen(item.section, item, event.detail === 0)}>
          <Icon name={settingsTitles[item.section].icon} size={20} /><span class="texts"><span class="name">{russian ? item.ru : item.en}</span><small>{title(item.section)}</small></span>
        </UiButton>
      {:else}<p class="empty">{text("Nothing found. Try another word, for example sleep or folder.", "Ничего не найдено. Попробуйте другое слово, например «сон» или «папка».")}</p>{/each}
    </SettingsGroup>
  {:else}
    {#each settingsBlocks as block (block.id)}
      <SettingsGroup title={russian ? block.ru : block.en}>
        {#each block.sections as section (section)}
          <UiButton variant="row" class="section-row" data-settings-open={section} active={current === section} label={title(section)} title={summaries[section] ? `${title(section)} · ${summaries[section]}` : title(section)} onclick={event => onopen(section, undefined, event.detail === 0)}>
            <Icon name={settingsTitles[section].icon} size={20} /><span class="texts"><span class="name">{title(section)}</span>{#if summaries[section]}<small>{summaries[section]}</small>{/if}</span>
          </UiButton>
        {/each}
      </SettingsGroup>
    {/each}
  {/if}
</div>

<style>
  .settings-home { display: grid; align-content: start; gap: var(--app-space-3); min-width: 0; }
  .settings-home :global(.section-row) { display: grid; grid-template-columns: 24px minmax(0, 1fr); align-items: center; gap: var(--app-space-2); width: 100%; min-height: var(--karatala-row-double); padding: var(--app-space-1); border: none; border-radius: var(--app-radius-control); color: var(--karatala-color-text); background: transparent; text-align: start; cursor: pointer; }
  .settings-home :global(.section-row[aria-pressed="true"]) { background: var(--karatala-color-neutral); }
  .settings-home :global(.section-row:hover:where([data-ui-hover="true"] *)) { background: var(--karatala-color-neutral); }
  .settings-home :global(.section-row[aria-pressed="true"]:hover:where([data-ui-hover="true"] *)) { background: var(--karatala-color-neutral-hover); }
  .settings-home :global(.section-row .ui-icon) { color: var(--karatala-color-focus); }
  .texts { display: grid; gap: 0; min-width: 0; }
  .name { font-size: var(--ui-font-normal); overflow-wrap: anywhere; }
  small { color: var(--karatala-color-muted); font-size: var(--ui-font-small); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .empty { margin: var(--app-space-2) var(--app-space-1); color: var(--karatala-color-muted); font-size: var(--ui-font-normal); line-height: 1.4; }
</style>
