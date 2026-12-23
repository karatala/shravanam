<script lang="ts">
  import { formatDateTime } from "@karatala/karatala-ts/date-format";
  import { dateFormat } from "./date-format";
  import { onMount, onDestroy } from "svelte";
  import UiButton from "@karatala/ui/UiButton.svelte";
  import UiCheckboxButton from "@karatala/ui-rachana/UiCheckboxButton.svelte";
  import UiNumberStepper from "@karatala/ui-rachana/UiNumberStepper.svelte";
  import UiHelp from "@karatala/ui-rachana/UiHelp.svelte";
  import ErrorNotice from "./ErrorNotice.svelte";
  import TransferQueuePanel from "./TransferQueuePanel.svelte";
  import { backgroundWork, backgroundWorkAvailable, backgroundFailure, onBackgroundWorkChanged, type BackgroundWorkCommand, type BackgroundWorkState } from "./background-client";
  import { iconPaths } from "./icon-paths";
  import { EditorAutosave } from "./editor-autosave";
  import { registerApplicationWriter } from "./application-writes";

  let { active = false, russian = false, onreview }: { active?: boolean; russian?: boolean; onreview?: () => void } = $props();
  const text = (english: string, translation: string) => russian ? translation : english;
  let workState = $state.raw<BackgroundWorkState | null>(null), failure = $state(""), busy = $state(false), supported = $state(false), interval = $state(60), saving = $state(false);
  let polling = false;
  let saveFailed = $state(false);
  const autosave = new EditorAutosave(status => { saving = status.pending > 0; saveFailed = !!status.error; if (status.error) failure = backgroundFailure(status.error, russian); else if (!status.pending) failure = ""; });
  onDestroy(registerApplicationWriter(async () => { await autosave.finish(); if (busy || saving) throw new Error(text("Finish background settings before continuing.", "Завершите изменение фоновых настроек перед продолжением.")); }));
  onDestroy(() => { void autosave.finish(); });
  async function refresh() { if (polling || busy || !supported || document.hidden) return; polling = true; try { workState = await backgroundWork.state(); if (!saving) interval = workState.intervalMinutes; } catch (error) { failure = backgroundFailure(error, russian); } finally { polling = false; } }
  async function action(command: BackgroundWorkCommand) { if (busy) return; busy = true; failure = ""; try { workState = await backgroundWork.command(command); } catch (error) { failure = backgroundFailure(error, russian); throw error; } finally { busy = false; } }
  function changeInterval(value: number) { interval = value; autosave.schedule("interval", async () => { workState = await backgroundWork.command({ type: "configure", intervalMinutes: value }); }); }
  onMount(() => {
    let disposed = false;
    void backgroundWorkAvailable().then(value => { if (!disposed) { supported = value; return refresh(); } }).catch(error => { failure = backgroundFailure(error, russian); });
    const timer = setInterval(() => { if (active) void refresh(); }, 5000);
    const unsubscribe = onBackgroundWorkChanged(() => { if (active) void refresh(); });
    return () => { disposed = true; clearInterval(timer); unsubscribe(); };
  });
</script>

{#if workState?.supported}
<section aria-label={text("Android background work", "Фоновая работа Android")}>
  <div class="toolbar"><UiCheckboxButton label={text("Background sync", "Фоновая синхронизация")} checked={workState.enabled} disabled={busy} onchange={checked => { void action({ type: "configure", enabled: checked }).catch(() => {}); }} /><span class="spacer"></span><div class="retry-slot" class:inactive={!saveFailed} aria-hidden={!saveFailed}><UiButton variant="icon" path={iconPaths.refresh} label={text("Retry background settings", "Повторить сохранение фоновых настроек")} disabled={!saveFailed || busy} onclick={() => autosave.retry()} /></div><UiHelp label={text("Background work help", "Справка о фоновой работе")} sections={[{ title: text("Android", "Android"), text: text("The system schedules work while the interface is closed. Its timing can be delayed by battery and network restrictions. Force-stop requires opening the app again. Conflicting edits wait for review; playback is not started by synchronization.", "Система запускает работу при закрытом интерфейсе. Экономия заряда и ограничения сети могут отложить запуск. После принудительной остановки нужно снова открыть приложение. Конфликтующие правки ждут выбора; синхронизация не запускает воспроизведение.") }]} /><UiButton variant="icon" path={iconPaths[workState.reviewRequired ? "library" : "refresh"]} label={workState.reviewRequired ? text("Review different edits", "Посмотреть разные правки") : text("Sync now", "Синхронизировать сейчас")} disabled={busy || workState.running && !workState.reviewRequired} onclick={() => { if (workState?.reviewRequired && onreview) onreview(); else void action({ type: "run" }).catch(() => {}); }} /></div>
  <div class="toolbar"><div class="control-field">{text("Every", "Каждые")}<UiNumberStepper label={text("Background interval, min", "Интервал фоновой работы, мин")} min={15} max={1440} step={15} value={interval} suffix={text("min", "мин")} field={{ required: true, oninput: event => { if (event.currentTarget.validity.valid) changeInterval(event.currentTarget.valueAsNumber); } }} /></div><span class="spacer"></span><small role="status">{workState.running ? text("Working", "Выполняется") : saving ? text("Saving…", "Сохранение…") : workState.lastSuccess ? formatDateTime(workState.lastSuccess, $dateFormat, russian ? "ru" : "en") : ""}</small></div>
  <TransferQueuePanel queue={workState.queue} {russian} disabled={busy} oncommand={command => action({ type: "queue", command })} />
  <ErrorNotice message={failure || (workState.lastError ? backgroundFailure(new Error(workState.lastError), russian) : "")} />
</section>
{/if}

<style>
  section{min-width:0;margin:8px 0}.toolbar{display:flex;align-items:center;flex-wrap:wrap;gap:6px;margin:5px 0}.spacer{flex:1}.control-field {display:flex;align-items:center;gap:6px;font-size:var(--ui-font-normal)}small{font-size:var(--ui-font-small);color:var(--karatala-color-muted)}
  .retry-slot{display:flex;width:26px;height:26px}.inactive{visibility:hidden}
</style>
