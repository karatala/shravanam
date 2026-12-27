<script lang="ts">
  import type { Snippet } from "svelte";
  import UiButton from "@karatala/ui/UiButton.svelte";
  import SettingsHome from "./SettingsHome.svelte";
  import { iconPaths } from "./icon-paths";
  import { settingsParent, settingsTitles, type SettingsEntry, type SettingsPlace, type SettingsSectionId } from "./settings-sections";

  /** The Settings page: the list of sections and the open section; on a wide panel they stand side by side. Player gives the sections as children. */
  let { russian, hidden, wide, shown, summaries, places, stickyTop, width = $bindable(0), query = $bindable(""), onopen, onclose, children }: { russian: boolean; hidden: boolean; wide: boolean; shown: SettingsSectionId | ""; summaries: Partial<Record<SettingsSectionId, string>>; places: ReadonlySet<SettingsPlace>; stickyTop: string; width?: number; query?: string; onopen: (section: SettingsSectionId, found?: SettingsEntry, keyboard?: boolean) => void; onclose: (keyboard: boolean) => void; children: Snippet } = $props();
  const text = (english: string, translation: string) => russian ? translation : english;
</script>

<div class="workspace-panel settings" class:wide data-notice-page="settings" {hidden} style:--settings-sticky-top={stickyTop} bind:clientWidth={width}>
  <nav class="settings-list" aria-label={text("Settings sections", "Разделы настроек")} hidden={wide ? shown === "scripts" : shown !== ""}><SettingsHome {russian} current={shown} {summaries} {places} bind:query {onopen} /></nav>
  <div class="settings-content" hidden={shown === ""}>
    {#if shown}<div class="settings-head" class:plain={wide && !settingsParent(shown)}>{#if !wide || settingsParent(shown)}<UiButton size="medium" variant="icon" path={iconPaths.back} label={settingsParent(shown) ? text("Back to More", "Назад в «Дополнительно»") : text("Back to settings", "Назад к настройкам")} onclick={event => onclose(event.detail === 0)} />{/if}<h2>{text(settingsTitles[shown].en, settingsTitles[shown].ru)}</h2></div>{/if}
    {@render children()}
  </div>
</div>

<style>
  .workspace-panel { min-width: 0; max-width: 1080px; }
  .workspace-panel[hidden] { display: none; }
  .workspace-panel.wide { display: grid; grid-template-columns: minmax(240px, 300px) minmax(0, 760px); align-items: start; gap: var(--app-space-4); }
  .workspace-panel.wide .settings-list { position: sticky; top: calc(var(--settings-sticky-top) + 8px); }
  .settings-list[hidden], .settings-content[hidden] { display: none; }
  .settings-content { min-width: 0; max-width: 760px; }
  .settings-content :global(.settings-section) { display: flex; flex-direction: column; gap: var(--app-space-3); min-width: 0; padding-bottom: var(--app-space-3); }
  .settings-content :global(.settings-section[hidden]) { display: none; }
  .settings-content :global(.settings-section > div:empty) { display: none; }
  .settings-head { display: flex; align-items: center; gap: var(--app-space-2); min-height: var(--karatala-control-large); margin-bottom: var(--app-space-2); position: sticky; top: var(--settings-sticky-top); z-index: 23; background: var(--karatala-color-background); box-shadow: 0 -8px 0 var(--karatala-color-background); }
  .settings-head.plain { position: static; }
  .settings-head h2 { flex: 1; min-width: 0; margin: 0; font-size: var(--ui-font-large, 1.15em); font-weight: 600; overflow-wrap: anywhere; }
  .workspace-panel.settings :global(.setting-row > span:first-child) { min-width: 0; overflow-wrap: anywhere; }
  .workspace-panel.settings :global(.setting-row > span:first-child small) { display: block; margin-top: 1px; color: var(--karatala-color-muted); font-size: var(--ui-font-small); line-height: 1.3; }
  .workspace-panel.settings :global(.setting-found) { animation: setting-found 1.6s ease-out; border-radius: var(--app-radius-control); }
  @keyframes setting-found { 0%, 40% { background: color-mix(in srgb, var(--karatala-color-accent) 28%, transparent); } 100% { background: transparent; } }
  @media (prefers-reduced-motion: reduce) { .workspace-panel.settings :global(.setting-found) { animation: none; background: color-mix(in srgb, var(--karatala-color-accent) 20%, transparent); } }
  /* Every settings page (also Site scripts, which Player shows in its own .source-panel) shares the width and the row layout: the label at the left and the control in one right column of the same width. */
  .workspace-panel.settings, :global(.workspace-panel.source-panel) { --settings-control-width: min(52%, 200px); }
  .workspace-panel.settings :global(.setting-row), :global(.workspace-panel.source-panel .setting-row) { display: grid; grid-template-columns: minmax(0, 1fr) var(--settings-control-width); align-items: center; gap: var(--app-space-2); min-height: var(--karatala-row-single); }
  .workspace-panel.settings :global(.setting-row > :last-child), :global(.workspace-panel.source-panel .setting-row > :last-child) { width: 100%; min-width: 0; }
  .workspace-panel.settings :global(.setting-row.natural > :last-child), :global(.workspace-panel.source-panel .setting-row.natural > :last-child) { width: auto; justify-self: end; }
  /* A wide row keeps its control at its natural width at the right; when the label leaves too little room, the control goes to the next line. */
  .workspace-panel.settings :global(.setting-row.wide), :global(.workspace-panel.source-panel .setting-row.wide) { display: flex; flex-wrap: wrap; justify-content: space-between; column-gap: var(--app-space-2); row-gap: var(--app-space-1); padding-block: var(--app-space-half); }
  .workspace-panel.settings :global(.setting-row.wide > :last-child), :global(.workspace-panel.source-panel .setting-row.wide > :last-child) { width: auto; max-width: 100%; margin-inline-start: auto; }
</style>
