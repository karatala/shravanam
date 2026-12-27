<script lang="ts">
  import { formatDateTime } from "@karatala/karatala-ts/date-format";
  import { dateFormat } from "./date-format";
  import { localization } from "./localization";
  import { onMount, tick } from "svelte";
  import { Capacitor } from "@capacitor/core";
  import { backgroundWork } from "./background-client";
  import { uiScale } from "./ui-scale";
  import UiButton from "@karatala/ui/UiButton.svelte";
  import UiSelect from "@karatala/ui-rachana/UiSelect.svelte";
  import UiTextInput from "@karatala/ui-rachana/UiTextInput.svelte";
  import TextEditor from "./TextEditor.svelte";
  import ErrorNotice from "./ErrorNotice.svelte";
  import ConfirmButton from "./ConfirmButton.svelte";
  import { appLog, clearAppLog, recordLog } from "./app-log";
  import { boundedLog, groupLogEntries, type LogEntry } from "./local-log";
  import { requestLibrary } from "./library-client";
  import { iconPaths } from "./icon-paths";
  let { active = true, bottomOffset = 0 }: { active?: boolean; bottomOffset?: number } = $props();
  const russian = $derived($localization.language === "ru"), text = (english: string, translation: string) => russian ? translation : english;
  const dates = $derived({ format: (value: number) => formatDateTime(value, $dateFormat, $localization.language) });
  const desktop = Boolean(window.shravanamDesktopHost || window.shravanamBunHost);
  const android = Capacitor.getPlatform() === "android" && Capacitor.isPluginAvailable("ShravanamBackground");
  const host = desktop || android;
  async function hostLog(command: "read" | "clear") {
    if (desktop) return requestLibrary({type:"log",command});
    if (!android) return { entries: [] };
    try { return await backgroundWork.log(command); }
    catch (error) {
      if (error && typeof error === "object" && "code" in error && ["UNIMPLEMENTED", "UNAVAILABLE"].includes(String(error.code))) return { entries: [] };
      throw error;
    }
  }
  let section = $state<HTMLElement>();
  let logTop = $state(120);
  function measureTop() {
    if (!active || !section?.getClientRects().length) return;
    logTop = Math.max(0, Math.round((section.getBoundingClientRect().top + window.scrollY) / ($uiScale / 100)));
  }
  $effect(() => { if (active && $uiScale) void tick().then(measureTop); });
  onMount(() => {
    const observer = new ResizeObserver(measureTop);
    if (section) observer.observe(section);
    return () => observer.disconnect();
  });
  let hostEntries = $state<LogEntry[]>([]), level = $state("all"), query = $state(""), busy = $state(false), failure = $state("");
  let retry = $state<() => Promise<void>>(refresh);
  const entries = $derived(boundedLog([...$appLog, ...hostEntries].sort((first, second) => first.at - second.at)));
  const groups = $derived(groupLogEntries(entries.filter(entry => (level === "all" || entry.level === level) && `${entry.event} ${entry.message}`.toLowerCase().includes(query.trim().toLowerCase()))));
  const report = $derived(groups.map(entry => {
    const repeat = entry.repeats > 1 ? ` ×${entry.repeats}` : "";
    const first = entry.firstAt < entry.at ? `\n${text("First seen", "Первый раз")} · ${dates.format(entry.firstAt)}` : "";
    return `${dates.format(entry.at)} · ${entry.source} ${entry.level.toUpperCase()} ${entry.event}${repeat}\n${entry.message}${first}`;
  }).join("\n\n"));
  async function refresh() { if (!host) return; busy = true; failure = ""; retry = refresh; try { const result = await hostLog("read"); hostEntries = boundedLog(result.entries); } catch (problem) { recordLog("warning", "log.read", problem); failure = text("Cannot read the local log.", "Не удалось прочитать локальный журнал."); } finally { busy = false; } }
  async function copy() { failure = ""; retry = copy; try { await navigator.clipboard.writeText(report); } catch { failure = text("Cannot copy the log.", "Не удалось скопировать журнал."); } }
  async function clear() { busy = true; failure = ""; retry = clear; try { if (host) await hostLog("clear"); hostEntries = []; clearAppLog(); } catch { failure = text("Cannot clear the log.", "Не удалось очистить журнал."); } finally { busy = false; } }
  $effect(() => { if (active) void refresh(); });
</script>
<section bind:this={section} style:--log-top={`${logTop}px`} style:--log-footer={`${bottomOffset > 0 ? bottomOffset + 18 : 12}px`} data-ui-owner="LogSettings" aria-label={text("Local log", "Локальный журнал")}>
  <div class="toolbar"><UiButton size="medium" variant="icon" label={text("Refresh log", "Обновить журнал")} path={iconPaths.refresh} disabled={busy || !host} onclick={refresh} /><UiButton size="medium" variant="icon" label={text("Copy log", "Копировать журнал")} path={iconPaths.copy} disabled={!report} onclick={copy} /><ConfirmButton variant="icon" label={text("Clear log", "Очистить журнал")} path={iconPaths.delete} disabled={busy || !entries.length} message={text("Delete all entries of the log on this device? Copy the log first if you need it for a report.", "Удалить все записи журнала на этом устройстве? Если журнал нужен для отчёта, сначала скопируйте его.")} confirm={text("Clear", "Очистить")} run={clear} /><small>{text(`Groups ${groups.length} · entries ${entries.length}`, `Групп ${groups.length} · записей ${entries.length}`)}</small></div>
  <div class="filters"><UiSelect label={text("Log level", "Уровень журнала")} bind:value={level}><option value="all">{text("All", "Все")}</option><option value="error">{text("Errors", "Ошибки")}</option><option value="warning">{text("Warnings", "Предупреждения")}</option><option value="info">{text("Information", "Сведения")}</option></UiSelect><UiTextInput aria-label={text("Search log", "Поиск в журнале")} path={iconPaths.search} placeholder={text("Search", "Поиск")} bind:value={query} /></div>
  <TextEditor fill readOnly label={text("Local log", "Локальный журнал")} value={report} />
  <ErrorNotice message={failure} action={{label:text("Retry", "Повторить"),run:() => retry()}} />
</section>
<style>
  section { display: grid; grid-template-rows: auto auto minmax(0, 1fr); min-width: 0; height: max(160px, calc(var(--app-viewport-height, 100dvh) - var(--log-top) - var(--log-footer) - var(--app-safe-bottom))); }
  .toolbar { display: flex; align-items: center; flex-wrap: wrap; gap: var(--app-space-1); margin-bottom: var(--app-space-2); }
  .toolbar small { margin-left: auto; font-size: var(--ui-font-small); color: var(--karatala-color-muted); }
  .filters { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: var(--app-space-2); margin-bottom: var(--app-space-2); }
</style>
