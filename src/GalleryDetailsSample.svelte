<script lang="ts">
  // One sample of the Player details (option 3 "One page", owner choice of 2026-12-28) for the development gallery: the real tabs Markers, Text, Description and FX with the common More button at their right, and the real markers list of PlaybackTimeline, with fake data. Nothing is saved and nothing plays.
  import { untrack } from "svelte";
  import UiButton from "@karatala/ui/UiButton.svelte";
  import UiContextMenu from "@karatala/ui-rachana/UiContextMenu.svelte";
  import PlaybackTimeline from "./PlaybackTimeline.svelte";
  import DetailsTabsBar from "./DetailsTabsBar.svelte";
  import LinkedText from "./LinkedText.svelte";
  import { iconPaths } from "./icon-paths";
  import type { SleepTimelineMarker } from "./sleep";
  import type { DetailsOption, DetailsTab, MarkerFilterKind } from "./details-tabs";

  let { russian, full }: { russian: boolean; full: boolean } = $props();
  /** A sample keeps the data that it opened with. */
  const filled = untrack(() => full);
  const text = (english: string, translation: string) => russian ? translation : english;
  const duration = 3600;
  let time = $state(700);
  let editing = $state(false);
  const now = Date.now();
  const marker = (id: string, kind: SleepTimelineMarker["kind"], at: number, extra: Partial<SleepTimelineMarker> = {}): SleepTimelineMarker => ({ id, kind, time: at, createdAt: now - 1000 * (3600 - at), ...extra });
  const chapters = filled ? [
    { id: "c1", time: 0, end: 600, title: "Вступление" }, { id: "c2", time: 600, end: 1500, title: "Что значит слушать внимательно" },
    { id: "c3", time: 1500, end: 2700, title: "Память и повторение" }, { id: "c4", time: 2700, end: 3600, title: "Вопросы слушателей" },
  ] : [];
  const bookmarks = filled ? [marker("b1", "bookmark", 655, { label: "Пример с учеником" }), marker("b2", "bookmark", 2005), marker("a1", "ab", 1210, { end: 1290, label: "Упражнение" })] : [];
  let timeline = $state<SleepTimelineMarker[]>(filled ? [marker("p1", "pause", 300), marker("r1", "rewind", 420, { from: 450 }), marker("p2", "pause", 1800), marker("s1", "signal", 3000), marker("s2", "signal", 3060), marker("z1", "sleep", 3100, { from: 3000 })] : []);
  const cues: [number, string, string][] = filled ? [[0, "Good evening, today we speak about attention.", "Добрый вечер, сегодня говорим о внимании."], [6, "Let us start with a short story.", "Начнём с короткой истории."], [700, "A student asked his teacher how to listen.", "Ученик спросил учителя, как слушать."], [706, "The teacher answered: listen as if for the first time.", "Учитель ответил: слушай как в первый раз."]] : [];
  const options: DetailsOption[] = [{ value: "marks", count: chapters.length + bookmarks.length + (filled ? 5 : 0), empty: !filled }, { value: "text", count: filled ? 1 : 0, empty: !filled }, { value: "about", empty: false }, { value: "note", empty: !filled }, { value: "fx", empty: false }];
  let menu = $state<{ openFromTrigger: (trigger: HTMLElement, keyboard: boolean) => boolean }>();
  const menuItems = () => [{ label: editing ? text("Finish editing", "Закончить правку") : text("Edit the recording", "Править запись"), path: editing ? iconPaths.check : iconPaths.edit, run: () => { editing = !editing; } }, ...(tab === "marks" ? [{ label: text("New chapter", "Новая глава"), path: iconPaths.plus, run: () => {} }, { label: text("Import timestamps from description", "Импорт таймстампов из описания"), path: iconPaths.description, run: () => {} }] : [])];
  let tab = $state<DetailsTab>("marks");
  let filter = $state<MarkerFilterKind[]>([]);
  let commentsOpen = $state(false);
  const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;
</script>

<div class="sample" data-tab={tab}>
  <div class="sample-cover"><span class="sample-title">{full ? "Беседа о внимании, часть 3" : "Новая запись без материалов"}</span></div>
  <div class="sample-tabs"><DetailsTabsBar {russian} {options} value={tab} onchange={value => tab = value} /><span class="sample-menu"><UiContextMenu bind:this={menu} label={text("Recording actions", "Действия с записью")} holdOnControls={false} actionsFor={menuItems}><UiButton size="medium" label={text("More actions", "Другие действия")} path={iconPaths.more} variant="icon" onclick={event => menu?.openFromTrigger(event.currentTarget as HTMLElement, event.detail === 0)} /></UiContextMenu></span></div>
  <PlaybackTimeline {time} {duration} navigationDisabled={false} paused {timeline} {bookmarks} {chapters} saved={[[0, 0.55], [0.8, 0.9]]} stickyTop={0} editMode={editing}
    kinds={filter.length ? filter : undefined} onkinds={kinds => filter = kinds as MarkerFilterKind[]}
    onseek={value => time = value} onresume={value => time = value} onname={async () => {}} ondelete={async gone => { timeline = timeline.filter(item => !gone.some(entry => entry.id === item.id)); }} onpaste={async () => {}}>
    {#snippet header()}{/snippet}
  </PlaybackTimeline>
  {#if tab === "marks" && !full}<p class="sample-text sample-page">{text("No markers yet. Press + to add a bookmark at the current time.", "Меток пока нет. Нажмите +, чтобы добавить закладку на текущей позиции.")}</p>{/if}
  {#if tab === "text"}<div class="sample-page">
    {#each cues as [at, english, translation]}<button type="button" class="sample-cue" class:current={time >= at && time < at + 6} onclick={() => time = at}><span class="cue-time">{clock(at)}</span>{text(english, translation)}</button>{/each}
    {#if !cues.length}<p class="sample-text">{text("No text for this recording.", "У записи нет текста.")}</p><div class="sample-actions"><UiButton size="medium" text={text("Find subtitles", "Найти субтитры")} path={iconPaths.search} /><UiButton size="medium" text={text("Import SRT / VTT", "Импорт SRT / VTT")} path={iconPaths.upload} /><UiButton size="medium" text={text("Recognize speech", "Распознать речь")} path={iconPaths.microphone} /></div>{/if}
  </div>{/if}
  {#if tab === "about"}<div class="sample-page">
    <p class="sample-text"><b>{full ? "Беседа о внимании, часть 3" : "Новая запись без материалов"}</b><br />{full ? "Лектор · Курс о внимании" : text("No author", "Автор не указан")}</p>
    <p class="sample-text">{full ? text("A talk about listening to long recordings without losing the thread.", "Беседа о том, как слушать длинные записи и не терять нить.") : text("No description", "Описания нет")}</p>
    {#if editing}<p class="sample-text muted">{text("Edit mode: the title, author, album, description, source link and cover become fields here.", "Режим правки: здесь становятся полями название, автор, альбом, описание, ссылка на источник и обложка.")}</p>{/if}
    {#if full}<UiButton size="medium" text={`${text("Comments", "Комментарии")}, 12`} path={iconPaths.comment} onclick={() => commentsOpen = !commentsOpen} />
      {#if commentsOpen}<p class="sample-text">Анна: Лучшее место на 33:25.</p><p class="sample-text">Игорь: Спасибо, слушаю третий раз.</p>{/if}{/if}
  </div>{/if}
  {#if tab === "note"}<div class="sample-page">{#if filled}<LinkedText class="sample-text" value={"Главное: слушать как в первый раз.\n\n11:40\n> The teacher answered: listen as if for the first time.\nЗаписать упражнение и повторить завтра утром."} {duration} onseek={value => time = value} />{:else}<textarea class="sample-note" aria-label={text("Note", "Заметка")} rows="6"></textarea>{/if}</div>{/if}
  {#if tab === "fx"}<div class="sample-page"><p class="sample-text muted">{text("Sound effects of this recording: cassette correction, equalizer, compressor, limiter, noise reduction.", "Звуковые эффекты записи: коррекция кассеты, эквалайзер, компрессор, лимитер, подавление шума.")}</p></div>{/if}
</div>

<style>
  /* The cover line, the tabs and the content of the chosen tab, one under the other, as on a phone. */
  .sample { display: flex; flex-direction: column; gap: var(--app-space-2); min-width: 0; padding: var(--app-space-2); border-radius: var(--app-radius-panel); background: var(--karatala-color-background); }
  .sample-cover { order: 0; display: flex; align-items: center; justify-content: space-between; gap: var(--app-space-2); }
  .sample :global(.player-dock) { order: 1; position: static; }
  .sample-tabs { order: 2; min-width: 0; display: flex; align-items: center; gap: var(--app-space-1); }
  .sample-menu { display: flex; flex: none; }
  .sample :global(.marker-list), .sample :global(.marker-tools) { order: 3; }
  .sample-page { order: 3; display: grid; gap: var(--app-space-1); }
  .sample:not([data-tab="marks"]) :global(.marker-list), .sample:not([data-tab="marks"]) :global(.marker-tools) { display: none; }
  .sample-title { font-size: var(--ui-font-heading); font-weight: 600; }
  .sample-text { margin: 0; color: var(--karatala-color-text); font-size: var(--ui-font-normal); }
  .muted { color: var(--karatala-color-muted); }
  .sample-note { width: 100%; box-sizing: border-box; padding: var(--app-space-2); border: none; border-radius: var(--app-radius-control); background: var(--karatala-color-surface); color: var(--karatala-color-text); font: inherit; resize: none; }
  .sample-actions { display: flex; flex-wrap: wrap; gap: var(--app-space-1); }
  .sample-cue { display: flex; gap: var(--app-space-2); padding: var(--app-space-1); border: none; border-radius: var(--app-radius-control); background: none; color: var(--karatala-color-text); font: inherit; font-size: var(--ui-font-normal); text-align: start; }
  .sample-cue.current { background: var(--karatala-color-surface); }
  .cue-time { color: var(--karatala-color-muted); font-variant-numeric: tabular-nums; }
</style>
