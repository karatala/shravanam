<script lang="ts">
  import UiButton from "@karatala/ui-rachana/UiButton.svelte";
  import UiSelect from "@karatala/ui-rachana/UiSelect.svelte";
  import UiTextInput from "@karatala/ui-rachana/UiTextInput.svelte";
  import TextEditor from "./TextEditor.svelte";
  import ErrorNotice from "./ErrorNotice.svelte";
  import { appLog, clearAppLog, recordLog } from "./app-log";
  import { boundedLog, type LogEntry } from "./local-log";
  import { requestLibrary } from "./library-client";
  import { iconPaths } from "./icon-paths";
  let { active = true, nativeDiagnostics }: { active?: boolean; nativeDiagnostics?: () => unknown | Promise<unknown> } = $props();
  const russian = document.documentElement.lang === "ru", text = (english: string, translation: string) => russian ? translation : english;
  const host = Boolean(window.shravanamDesktopHost || window.shravanamBunHost);
  let hostEntries = $state<LogEntry[]>([]), level = $state("all"), query = $state(""), busy = $state(false), failure = $state("");
  let retry = $state<() => Promise<void>>(refresh);
  const entries = $derived(boundedLog([...$appLog, ...hostEntries].sort((first, second) => first.at - second.at)).filter(entry => (level === "all" || entry.level === level) && `${entry.event} ${entry.message}`.toLowerCase().includes(query.toLowerCase())));
  const report = $derived(entries.map(entry => `${new Date(entry.at).toISOString()} ${entry.source} ${entry.level.toUpperCase()} ${entry.event}${entry.repeats > 1 ? ` ×${entry.repeats}` : ""}\n${entry.message}`).join("\n\n"));
  async function refresh() { if (!host) return; busy = true; failure = ""; retry = refresh; try { const result = await requestLibrary({type:"log",command:"read"}); hostEntries = boundedLog(result.entries); } catch (problem) { recordLog("warning", "log.read", problem); failure = text("Cannot read the local log.", "Не удалось прочитать локальный журнал."); } finally { busy = false; } }
  async function copy() { failure = ""; retry = copy; try { await navigator.clipboard.writeText(report); } catch { failure = text("Cannot copy the log.", "Не удалось скопировать журнал."); } }
  async function clear() { busy = true; failure = ""; retry = clear; try { if (host) await requestLibrary({type:"log",command:"clear"}); hostEntries = []; clearAppLog(); } catch { failure = text("Cannot clear the log.", "Не удалось очистить журнал."); } finally { busy = false; } }
  $effect(() => { if (active) void refresh(); });
</script>
<section data-ui-owner="LogSettings" aria-label={text("Local log", "Локальный журнал")}>
  <div class="toolbar"><UiButton variant="icon" label={text("Refresh log", "Обновить журнал")} path={iconPaths.refresh} disabled={busy || !host} onclick={refresh} /><UiButton variant="icon" label={text("Copy log", "Копировать журнал")} path={iconPaths.copy} disabled={!report} onclick={copy} /><UiButton variant="icon" label={text("Clear log", "Очистить журнал")} path={iconPaths.delete} disabled={busy || !entries.length} onclick={clear} />{#if nativeDiagnostics}<UiButton label={text("Android diagnostics", "Диагностика Android")} text="Android" path={iconPaths.code} onclick={nativeDiagnostics} />{/if}<small>{entries.length} / 200</small></div>
  <div class="filters"><UiSelect label={text("Log level", "Уровень журнала")} bind:value={level}><option value="all">{text("All", "Все")}</option><option value="error">{text("Errors", "Ошибки")}</option><option value="warning">{text("Warnings", "Предупреждения")}</option><option value="info">{text("Information", "Сведения")}</option></UiSelect><UiTextInput aria-label={text("Search log", "Поиск в журнале")} path={iconPaths.search} placeholder={text("Search", "Поиск")} bind:value={query} /></div>
  <TextEditor class="log-content" readOnly label={text("Local log", "Локальный журнал")} value={report} rows={18} />
  <ErrorNotice message={failure} action={{label:text("Retry", "Повторить"),run:() => retry()}} />
</section>
<style>
  section { min-width: 0; }
  .toolbar { display: flex; align-items: center; flex-wrap: wrap; gap: 4px; margin-bottom: 6px; }
  .toolbar small { margin-left: auto; font-size: 10px; color: var(--ui-text-muted); }
  .filters { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 6px; margin-bottom: 6px; }
  :global([data-ui-owner="LogSettings"]) :global(.log-content) { height: max(160px, calc(var(--app-viewport-height, 100dvh) - 260px)); }
</style>
