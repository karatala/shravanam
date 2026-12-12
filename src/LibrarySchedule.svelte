<script lang="ts">
  import { formatDateTime } from "@karatala/karatala-ts/date-format";
  import { dateFormat } from "./date-format";
  import { localization } from "./localization";
  import ErrorNotice from "./ErrorNotice.svelte";
  import BusyButton from "./BusyButton.svelte";
  import { iconPaths } from "./icon-paths";
  import UiButton from "@karatala/ui-rachana/UiButton.svelte";
  import UiSelect from "@karatala/ui-rachana/UiSelect.svelte";
  import SegmentedControl from "./SegmentedControl.svelte";
  import { onMount } from "svelte";
  import { Capacitor } from "@capacitor/core";
  import { libraryFailure, requestLibrary, type NativeLibraryState } from "./library-client";
  import { backupCounts, backupDays, backupMinutes, due, maintainLibrary, syncMinutes, type MaintenanceCommand, type MaintenanceState, type Schedule } from "./data/library-maintenance";

  let { view, blocked, playing, webdav, onbusy, onrefresh, onrestore }: {
    view: string; blocked: boolean; playing: boolean; webdav: NativeLibraryState["webdav"];
    onbusy: (value: boolean) => void; onrefresh: () => Promise<void>; onrestore: (archive: string) => Promise<void>;
  } = $props();
  const russian = $derived($localization.language === "ru");
  const text = (english: string, translation: string) => russian ? translation : english;
  let stored = $state.raw<MaintenanceState | null>(null);
  let working = $state(false);
  // Names the explicit operation whose button shows the spinner; empty for scheduled work.
  let workingAction = $state("");
  let selected = $state("");
  let failure = $state("");
  let needsReview = $state(false);
  let nextSyncAttempt = 0;
  let ownPreview = "";
  let nextBackupAttempt = 0;
  let mounted = false;
  let checkingSchedule = false;

  async function maintenance(command: MaintenanceCommand) {
    if (Capacitor.getPlatform() !== "android") return requestLibrary({ type: "maintenance", command });
    const { readAndroidData, writeAndroidData } = await import("./android-data");
    return maintainLibrary({ read: readAndroidData, write: writeAndroidData }, command, async () => (await requestLibrary({ type: "export" })).archive);
  }
  async function update(command: MaintenanceCommand) {
    stored = await maintenance(command) as MaintenanceState;
    if (!stored.backups.some(entry => entry.id === selected)) selected = stored.backups[0]?.id ?? "";
  }
  async function run(operation: () => Promise<void>, key = "") {
    if (working || blocked || !mounted) return;
    working = true; workingAction = key; onbusy(true); failure = "";
    try { await operation(); }
    catch (error) { const detail = libraryFailure(error).split(" / "); failure = russian ? detail.at(-1)! : detail[0]; }
    finally { working = false; workingAction = ""; onbusy(false); }
  }
  function configure(key: keyof Schedule, value: number) {
    if (!stored) return;
    void run(() => update({ type: "settings", key, value })).then(tick);
  }
  async function tick() {
    if (!mounted || document.hidden || working || blocked || checkingSchedule) return;
    if (!stored) { if (!failure) await run(() => update({ type: "state" })); return; }
    checkingSchedule = true;
    try {
      // Other controls of this playback host can change the schedule while this page stays open.
      const { settings } = await maintenance({ type: "schedule" });
      if (!mounted || working || blocked || document.hidden) return;
      stored = { ...stored, settings };
    } catch (error) {
      const detail = libraryFailure(error).split(" / "); failure = russian ? detail.at(-1)! : detail[0];
      return;
    } finally { checkingSchedule = false; }
    const now = Date.now();
    const backupDue = now >= nextBackupAttempt && due(stored.settings.backup, stored.checkedAt, now);
    const syncDue = !playing && webdav.connected && navigator.onLine !== false && now >= nextSyncAttempt && due(stored.settings.sync, webdav.lastSync, now);
    if (!backupDue && !syncDue) return;
    void run(async () => {
      if (backupDue) { nextBackupAttempt = now + 300000; await update({ type: "create" }); }
      if (!syncDue || playing || !mounted || document.hidden) return;
      nextSyncAttempt = now + 300000;
      let preview = webdav.preview;
      if (preview && preview.token !== ownPreview) return; // A manual review is open.
      if (!preview) {
        const inspected: NativeLibraryState = await requestLibrary({ type: "sync-preview" });
        preview = inspected.webdav.preview;
        ownPreview = preview?.token ?? "";
      }
      needsReview = !!preview?.autoConflicts;
      if (preview && !needsReview && mounted && !playing && !document.hidden) {
        const { applied } = await requestLibrary({ type: "sync-apply-idle", token: preview.token });
        if (applied) ownPreview = "";
      }
      await onrefresh();
    });
  }
  onMount(() => {
    mounted = true;
    void run(() => update({ type: "state" })).then(tick);
    const interval = setInterval(tick, 30000);
    document.addEventListener("visibilitychange", tick);
    window.addEventListener("online", tick);
    return () => { mounted = false; clearInterval(interval); document.removeEventListener("visibilitychange", tick); window.removeEventListener("online", tick); };
  });

  function intervalLabel(minutes: number) {
    if (minutes === 0) return text("Off", "Выкл.");
    if (minutes < 60) return minutes + text(" min", " мин");
    if (minutes < 1440) return minutes / 60 + text(" h", " ч");
    return minutes / 1440 + text(" d", " дн.");
  }
</script>

{#if stored}
  {#if view === "backup"}
    <section class="schedule" aria-label={text("Local backups", "Локальные копии")}>
      <div class="heading">
        <h3>{text("Local backups", "Локальные копии")}</h3>
        <BusyButton busy={workingAction === "create"} label={text("Creating local copy…", "Создание локальной копии…")}><UiButton label={text("Create local copy", "Создать локальную копию")} text={text("Create now", "Создать сейчас")} disabled={blocked || working} onclick={() => run(() => update({ type: "create" }), "create")} path={iconPaths.save} /></BusyButton>
      </div>
      <div class="settings">
        <div class="setting"><span>{text("Automatic backup", "Автокопирование")}</span><SegmentedControl label={text("Automatic backup", "Автокопирование")} disabled={blocked || working} value={stored.settings.backup} options={backupMinutes.map(minutes => ({ value: minutes, label: intervalLabel(minutes) }))} onchange={value => configure("backup", value)} /></div>
        <div class="setting"><span>{text("Max copies", "Лимит копий")}</span><SegmentedControl label={text("Max copies", "Лимит копий")} disabled={blocked || working} value={stored.settings.count} options={backupCounts.map(count => ({ value: count, label: String(count), title: `${count} ${text("copies", "шт.")}` }))} onchange={value => configure("count", value)} /></div>
        <div class="setting"><span>{text("Keep copies for", "Хранить копии")}</span><SegmentedControl label={text("Keep copies for", "Хранить копии")} disabled={blocked || working} value={stored.settings.days} options={backupDays.map(days => ({ value: days, label: intervalLabel(days * 1440) }))} onchange={value => configure("days", value)} /></div>
      </div>
    {#if stored.backups.length}
      <div class="versions">
        <UiSelect label={text("Saved local copies", "Сохранённые локальные копии")} disabled={blocked || working} bind:value={selected}>{#each stored.backups as entry}<option value={entry.id}>{formatDateTime(entry.createdAt, $dateFormat, russian ? "ru" : "en")} · {entry.records} {text("records", "зап.")}</option>{/each}</UiSelect>
        <BusyButton busy={workingAction === "restore"} label={text("Reading local copy…", "Чтение локальной копии…")}><UiButton label={text("Review local copy to restore", "Проверить локальную копию для восстановления")} text={text("Restore…", "Восстановить…")} disabled={blocked || working} onclick={() => run(async () => onrestore((await maintenance({ type: "read", id: selected })).archive), "restore")} path={iconPaths.history} /></BusyButton>
      </div>
    {/if}
    </section>
  {:else}
    <div class="schedule setting"><span>{text("Automatic synchronization", "Автосинхронизация")}</span><SegmentedControl label={text("Automatic synchronization", "Автосинхронизация")} disabled={blocked || working} value={stored.settings.sync} options={syncMinutes.map(minutes => ({ value: minutes, label: intervalLabel(minutes) }))} onchange={value => configure("sync", value)} /></div>
  {/if}
  <ErrorNotice message={view === "sync" && needsReview && webdav.preview?.autoConflicts ? text("Conflicting edits found. Select Review synchronization.", "Есть разные версии записей. Нажмите «Проверить синхронизацию».") : ""} />
{/if}
<ErrorNotice message={failure} action={!stored ? {label: text("Reload settings", "Повторить загрузку"), run: () => run(() => update({ type: "state" })).then(tick)} : undefined} />

<style>
  .schedule { min-width: 0; margin-top: 10px; padding-top: 6px; border-top: 1px solid var(--ui-control-surface); }
  .schedule > .heading { display: flex; align-items: center; flex-wrap: wrap; justify-content: space-between; gap: 4px 8px; margin-bottom: 5px; }
  h3 { margin: 0; font-size: 13px; font-weight: 500; }
  .settings { display: flex; flex-wrap: wrap; gap: 6px 12px; }
  .setting { display: flex; flex-direction: column; align-items: start; gap: 3px; min-width: 0; }
  .setting > span { font-size: 11px; color: var(--ui-text, #bbb); }
  .versions { display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: center; gap: 6px; margin-top: 6px; max-width: 500px; }

</style>
