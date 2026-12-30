<script lang="ts">
  import { formatDateTime } from "@karatala/karatala-ts/date-format";
  import UiButton from "@karatala/ui/UiButton.svelte";
  import UiHelp from "@karatala/ui-rachana/UiHelp.svelte";
  import ErrorNotice from "./ErrorNotice.svelte";
  import SettingsGroup from "./SettingsGroup.svelte";
  import { iconPaths } from "./icon-paths";
  import { readTimings, resetTimings, slowOperationMs, subscribeTimings } from "./timing-log";

  /** Settings, More, Action timers: how long the actions of this window took, as Diagnostics, Performance of Rachana. */
  let { russian, active }: { russian: boolean; active: boolean } = $props();
  const text = (english: string, translation: string) => russian ? translation : english;
  const recentRows = 50;
  let timings = $state.raw(readTimings()), failure = $state("");
  $effect(() => { if (!active) return; const update = () => { timings = readTimings(); }; update(); return subscribeTimings(update); });
  const stats = $derived([...timings.stats].sort((first, second) => second.maxMs - first.maxMs)), recent = $derived(timings.recent.slice(-recentRows).reverse());
  const milliseconds = (value: number) => String(Math.round(value));
  // Milliseconds matter here, so the time has a fixed form and not the date form of the person.
  const time = (value: number) => `${formatDateTime(value, "HH:ii:ss", russian ? "ru" : "en", false)}.${String(value % 1000).padStart(3, "0")}`;
  async function copy() {
    failure = "";
    const rows = stats.map(stat => `${stat.name}\tcount=${stat.count}\tavg=${milliseconds(stat.totalMs / stat.count)}\tmin=${milliseconds(stat.minMs)}\tmax=${milliseconds(stat.maxMs)}\tlast=${milliseconds(stat.lastMs)}\tfailed=${stat.failed}`);
    try { await navigator.clipboard.writeText([...rows, "", ...recent.map(entry => `${time(entry.time)}\t${entry.name}\t${milliseconds(entry.ms)} ms${entry.failed ? "\tfailed" : ""}`)].join("\n")); }
    catch { failure = text("Cannot copy the timers.", "Не удалось скопировать таймеры."); }
  }
</script>
<div class="timings" data-ui-owner="TimingSettings">
<SettingsGroup title={text("Actions, milliseconds", "Действия, миллисекунды")}>
  {#snippet help()}<UiHelp label={text("About action timers", "О таймерах действий")} sections={[{ title: text("What is measured", "Что измеряется"), text: text(`Each line is one kind of action since the application started. "library", "player", "sleep", "folder", "sources" and "settings" are complete actions, "page" is the opening of a page, "step" is a part of a library action, "android", "desktop" and "browser" are calls with their answers, "native" is the save in the database of the phone. Requests that repeat by themselves are only in this table. The time of a system window that waits for you is not measured. An action of ${slowOperationMs} ms or longer is also in the log.`, `Каждая строка - один вид действия с запуска приложения. «library», «player», «sleep», «folder», «sources» и «settings» - действия целиком, «page» - открытие страницы, «step» - часть действия с библиотекой, «android», «desktop» и «browser» - вызовы вместе с ответом, «native» - сохранение в базу телефона. Запросы, которые повторяются сами, есть только в этой таблице. Время системного окна, которое ждёт вас, не измеряется. Действие от ${slowOperationMs} мс попадает и в журнал.`) }]} />{/snippet}
  {#snippet actions()}<UiButton size="medium" variant="icon" label={text("Copy the timers", "Копировать таймеры")} path={iconPaths.copy} disabled={!stats.length} onclick={copy} /><UiButton size="medium" variant="icon" label={text("Reset the timers", "Сбросить таймеры")} path={iconPaths.delete} disabled={!stats.length} onclick={resetTimings} />{/snippet}
  {#if stats.length}<div class="ui-table-scroll"><table class="ui-data-table"><thead><tr><th>{text("Action", "Действие")}</th><th data-align="end">{text("Last", "Посл.")}</th><th data-align="end">{text("Avg", "Сред.")}</th><th data-align="end">{text("Max", "Макс.")}</th><th data-align="end">{text("Count", "Раз")}</th></tr></thead>
    <tbody>{#each stats as stat (stat.name)}<tr class:failed={stat.failed > 0}><td>{stat.name}</td><td data-align="end">{milliseconds(stat.lastMs)}</td><td data-align="end">{milliseconds(stat.totalMs / stat.count)}</td><td data-align="end">{milliseconds(stat.maxMs)}</td><td data-align="end">{stat.count}</td></tr>{/each}</tbody></table></div>
  {:else}<span class="empty">{text("No measurements yet. Add a bookmark and return here.", "Измерений пока нет. Добавьте закладку и вернитесь сюда.")}</span>{/if}
</SettingsGroup>
{#if recent.length}<SettingsGroup title={text("Last actions", "Последние действия")}>
  <div class="ui-table-scroll"><table class="ui-data-table recent"><thead><tr><th>{text("Time", "Время")}</th><th>{text("Action", "Действие")}</th><th data-align="end">{text("ms", "мс")}</th></tr></thead>
    <tbody>{#each recent as entry (entry.id)}<tr class:failed={entry.failed}><td>{time(entry.time)}</td><td>{entry.name}</td><td data-align="end">{milliseconds(entry.ms)}</td></tr>{/each}</tbody></table></div>
</SettingsGroup>{/if}
<ErrorNotice message={failure} action={{ label: text("Retry", "Повторить"), run: copy }} />
</div>
<style>
  .timings { display: grid; gap: var(--app-space-2); min-width: 0; }
  .timings :global(table.ui-data-table) { --ui-table-surface: var(--karatala-color-surface); font-variant-numeric: tabular-nums; }
  td { overflow-wrap: anywhere; }
  th:not(:first-child) { width: 44px; }
  .recent th:first-child { width: 88px; }
  .recent th:nth-child(2) { width: auto; }
  .failed td { color: var(--karatala-color-danger-text); }
  .empty { font-size: var(--ui-font-small); color: var(--karatala-color-muted); }
</style>