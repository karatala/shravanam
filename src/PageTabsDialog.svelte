<script lang="ts">
  import UiButton from "@karatala/ui/UiButton.svelte";
  import UiCheckboxButton from "@karatala/ui-rachana/UiCheckboxButton.svelte";
  import UiModalDialog from "@karatala/ui-rachana/UiModalDialog.svelte";
  import Icon from "./Icon.svelte";
  import { iconPaths } from "./icon-paths";
  import { appPageIcons, appPageLabel, defaultTabs, setTabPreferences, tabPreferences, type AppPageId } from "./app-pages";

  let { russian, available, onclose }: { russian: boolean; available: (page: AppPageId) => boolean; onclose: () => void } = $props();
  const text = (english: string, translation: string) => russian ? translation : english;
  const pages = $derived($tabPreferences.order.filter(available));
  function toggle(page: AppPageId, visible: boolean) {
    const next = visible ? [...$tabPreferences.visible, page] : $tabPreferences.visible.filter(item => item !== page);
    setTabPreferences({ order: $tabPreferences.order, visible: next });
  }
  function move(page: AppPageId, offset: -1 | 1) {
    const neighbor = pages[pages.indexOf(page) + offset];
    if (!neighbor) return;
    const order = [...$tabPreferences.order], from = order.indexOf(page), to = order.indexOf(neighbor);
    [order[from], order[to]] = [order[to], order[from]];
    setTabPreferences({ order, visible: $tabPreferences.visible });
  }
</script>

<UiModalDialog title={text("Tabs", "Вкладки")} layoutKey="page-tabs" {onclose}>
  <p class="hint">{text("Checked pages are tabs at the top. Other pages are in the menu at the right.", "Отмеченные страницы видны вкладками сверху. Остальные находятся в меню справа.")}</p>
  <ul class="tab-list">
    {#each pages as page, idx (page)}
      {@const label = appPageLabel(page, russian)}
      <li>
        <UiCheckboxButton compact label={text("Show as tab", "Показывать вкладкой") + " · " + label} checked={$tabPreferences.visible.includes(page)} onchange={checked => toggle(page, checked)} text="" />
        <Icon name={appPageIcons[page]} size={18} />
        <span class="name">{label}</span>
        <UiButton size="medium" label={text("Move up", "Выше") + " · " + label} variant="icon" path={iconPaths.arrowUp} disabled={idx === 0} onclick={() => move(page, -1)} />
        <UiButton size="medium" label={text("Move down", "Ниже") + " · " + label} variant="icon" path={iconPaths.arrowDown} disabled={idx === pages.length - 1} onclick={() => move(page, 1)} />
      </li>
    {/each}
  </ul>
  {#snippet actions()}
    <UiButton size="medium" label={text("Reset tabs", "Сбросить вкладки")} text={text("Reset", "Сбросить")} path={iconPaths.undo} onclick={() => setTabPreferences(defaultTabs)} />
    <UiButton size="medium" label={text("Close", "Закрыть")} text={text("Close", "Закрыть")} tone="primary" onclick={onclose} />
  {/snippet}
</UiModalDialog>

<style>
  .hint { margin: 0 0 var(--app-space-2); color: var(--karatala-color-muted); }
  .tab-list { display: grid; gap: var(--app-space-half); margin: 0; padding: 0; list-style: none; }
  li { display: flex; align-items: center; gap: var(--app-space-2); min-height: 32px; padding: 0 var(--app-space-1); border-radius: var(--app-radius-control); background: var(--karatala-color-surface); }
  .name { flex: 1; min-width: 0; overflow-wrap: anywhere; }
</style>
