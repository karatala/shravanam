<script lang="ts">
  // One sample of an open playlist or channel for the development gallery (2026-12-28): the real tabs Recordings, Description and Note (TextTabs), the pencil of the description (the note is written without it, 2026-12-29),
  // the common More button with "Other versions" only when a lost version exists, the read view with links and times (LinkedText) and the versions list (TextVersions). Fake data; nothing is saved.
  import { untrack } from "svelte";
  import UiButton from "@karatala/ui/UiButton.svelte";
  import UiContextMenu from "@karatala/ui-rachana/UiContextMenu.svelte";
  import LinkedText from "./LinkedText.svelte";
  import TextTabs from "./TextTabs.svelte";
  import TextVersions from "./TextVersions.svelte";
  import { iconPaths } from "./icon-paths";

  let { russian, channel }: { russian: boolean; channel: boolean } = $props();
  const isChannel = untrack(() => channel);
  const text = (english: string, translation: string) => russian ? translation : english;
  type Tab = "items" | "description" | "note";
  let tab = $state<Tab>(isChannel ? "note" : "description");
  let editing = $state(false);
  let showVersions = $state(false);
  let texts = $state<Record<"description" | "note", string>>(isChannel
    ? { description: "Беседы о внимании и памяти. Начать с 3:15, сайт https://example.org/channel", note: "Слушать по выходным.\n\n12:40\nХороший пример для группы." }
    : { description: "Курс из восьми лекций. Вопросы в конце: 1:02:30.", note: "" });
  let versions = $state(isChannel ? [{ text: "Старая заметка канала с телефона", changed: Math.floor(Date.now() / 1000) - 3600 }] : []);
  const shown = $derived(tab === "items" ? "" : texts[tab]);
  const tabVersions = $derived(tab === "note" ? versions : []);
  let menu = $state<{ openFromTrigger: (trigger: HTMLElement, keyboard: boolean) => boolean }>();
  const entries = ["Глава 1. Начало", "Глава 2. Внимание", "Глава 3. Память"];
</script>

<article class="list-sample">
  <header class="list-head"><span class="list-title">{isChannel ? text("Sample channel: Talks", "Пример канала: Беседы") : text("Course on attention", "Курс о внимании")}</span><small>{isChannel ? text("Channel", "Канал") : text("Playlist", "Плейлист")} · 3</small></header>
  <div class="list-tabs">
    <TextTabs label={text("Playlist pages", "Страницы плейлиста")} value={tab} onchange={value => { tab = value; editing = false; showVersions = false; }} options={[{ value: "items", label: text("Recordings", "Записи") }, { value: "description", label: text("Description", "Описание"), empty: !texts.description.trim() }, { value: "note", label: text("Note", "Заметка"), empty: !texts.note.trim() }]} />
    {#if tab === "description"}<UiButton size="medium" label={editing ? text("Finish editing", "Завершить правку") : text("Edit", "Изменить")} variant="icon" path={editing ? iconPaths.check : iconPaths.edit} active={editing} onclick={() => editing = !editing} />{/if}
    {#if tabVersions.length}<UiContextMenu bind:this={menu} label={text("More actions", "Другие действия")} holdOnControls={false} actionsFor={() => [{ label: `${text("Other versions", "Другие версии")} · ${tabVersions.length}`, path: iconPaths.history, disabled: false, run: () => { showVersions = !showVersions; } }]}><UiButton size="medium" label={text("More actions", "Другие действия")} path={iconPaths.more} variant="icon" onclick={event => menu?.openFromTrigger(event.currentTarget as HTMLElement, event.detail === 0)} /></UiContextMenu>{/if}
  </div>
  {#if tab === "items"}<ol class="list-items">{#each entries as entry}<li>{entry}</li>{/each}</ol>
  {:else}<div class="list-text">
    {#if showVersions && tabVersions.length}<TextVersions versions={tabVersions} {russian} ontake={value => { texts.note = value; versions = []; showVersions = false; }} />{/if}
    {#if editing || tab === "note" && !shown.trim()}<textarea class="list-editor" onblur={() => { if (tab === "note") editing = false; }} aria-label={tab === "note" ? text("Note", "Заметка") : text("Description", "Описание")} rows="5" bind:value={texts[tab]}></textarea>
    {:else if shown.trim()}<LinkedText value={shown} onseek={() => {}} onopenlink={() => {}} onedit={tab === "note" ? () => { editing = true; } : undefined} />
    {:else}<p class="empty">{text("No description yet. Press the pencil to write one.", "Описания пока нет. Нажмите карандаш, чтобы написать.")}</p>{/if}
  </div>{/if}
</article>

<style>
  /* The colors of an open playlist in SourceFeedsPanel. */
  .list-sample { display: grid; gap: var(--app-space-2); min-width: 0; padding: var(--app-space-2); border-radius: var(--app-radius-panel); background: color-mix(in srgb, var(--karatala-color-focus) 30%, var(--karatala-color-background)); color: var(--karatala-color-text); }
  .list-head { display: flex; align-items: baseline; justify-content: space-between; gap: var(--app-space-2); }
  .list-title { font-size: var(--ui-font-heading); font-weight: 600; }
  .list-head small { color: var(--karatala-color-muted); }
  .list-tabs { display: flex; align-items: center; gap: var(--app-space-1); }
  .list-text { display: grid; gap: var(--app-space-2); padding: var(--app-space-2); font-size: var(--ui-font-normal); }
  .list-items { margin: 0; padding-inline-start: var(--app-space-4); font-size: var(--ui-font-normal); }
  .list-editor { width: 100%; box-sizing: border-box; padding: var(--app-space-2); border: none; border-radius: var(--app-radius-control); background: var(--karatala-color-surface); color: var(--karatala-color-text); font: inherit; }
  .empty { margin: 0; color: var(--karatala-color-muted); }
</style>
