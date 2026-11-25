<script lang="ts">
  import Icon from "./Icon.svelte";
  import SegmentedControl from "./SegmentedControl.svelte";
  import { onMount } from "svelte";
  import { Capacitor } from "@capacitor/core";
  import { libraryFailure, requestLibrary, type NativeLibraryState } from "./library-client";
  import { backupCounts, backupDays, backupMinutes, due, maintainLibrary, syncMinutes, type MaintenanceCommand, type MaintenanceState, type Schedule } from "./data/library-maintenance";
  import { releasePointerFocus } from "@karatala/dom-input";

  let { view, blocked, playing, webdav, onbusy, onrefresh, onrestore }: {
    view: string; blocked: boolean; playing: boolean; webdav: NativeLibraryState["webdav"];
    onbusy: (value: boolean) => void; onrefresh: () => Promise<void>; onrestore: (archive: string) => Promise<void>;
  } = $props();
  const russian = document.documentElement.lang === "ru";
  const text = (english: string, translation: string) => russian ? translation : english;
  let stored = $state.raw<MaintenanceState | null>(null);
  let working = $state(false);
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
  async function run(operation: () => Promise<void>) {
    if (working || blocked || !mounted) return;
    working = true; onbusy(true); failure = "";
    try { await operation(); }
    catch (error) { const detail = libraryFailure(error).split(" / "); failure = russian ? detail.at(-1)! : detail[0]; }
    finally { working = false; onbusy(false); }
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
  <div class="row">
  {#if view === "backup"}
    <div class="setting"><span>{text("Local backups", "Локальные копии")}</span><SegmentedControl label={text("Local backups", "Локальные копии")} disabled={blocked || working} value={stored.settings.backup} options={backupMinutes.map(minutes => ({ value: minutes, label: intervalLabel(minutes) }))} onchange={value => configure("backup", value)} /></div>
    <div class="setting"><span>{text("Keep up to", "Хранить до")}</span><SegmentedControl label={text("Keep up to", "Хранить до")} disabled={blocked || working} value={stored.settings.count} options={backupCounts.map(count => ({ value: count, label: `${count} ${text("copies", "шт.")}` }))} onchange={value => configure("count", value)} /></div>
    <div class="setting"><span>{text("Retention period", "Срок хранения")}</span><SegmentedControl label={text("Retention period", "Срок хранения")} disabled={blocked || working} value={stored.settings.days} options={backupDays.map(days => ({ value: days, label: `${days} ${text("days", "дн.")}` }))} onchange={value => configure("days", value)} /></div>
    <button disabled={blocked || working} data-icon-action aria-label={text("Back up now", "Создать копию")} title={text("Back up now", "Создать копию")} onclick={() => run(() => update({ type: "create" }))} onpointerup={releasePointerFocus}><Icon name="save" /></button>
    {#if stored.backups.length}
      <select aria-label={text("Saved local versions", "Сохранённые версии")} disabled={blocked || working} bind:value={selected}>{#each stored.backups as entry}<option value={entry.id}>{new Date(entry.createdAt).toLocaleString(russian ? "ru" : "en")} · {entry.records} {text("records", "зап.")}</option>{/each}</select>
      <button disabled={blocked || working} data-icon-action aria-label={text("Review restore", "Проверить восстановление")} title={text("Review restore", "Проверить восстановление")} onclick={() => run(async () => onrestore((await maintenance({ type: "read", id: selected })).archive))} onpointerup={releasePointerFocus}><Icon name="history" /></button>
    {/if}
  {:else}
    <div class="setting"><span>{text("Automatic synchronization", "Автосинхронизация")}</span><SegmentedControl label={text("Automatic synchronization", "Автосинхронизация")} disabled={blocked || working} value={stored.settings.sync} options={syncMinutes.map(minutes => ({ value: minutes, label: intervalLabel(minutes) }))} onchange={value => configure("sync", value)} /></div>
  {/if}
  </div>
  {#if view === "backup"}<p>{text("On this device · up to 48 MiB · with the interface open", "На устройстве · до 48 МиБ · при открытом интерфейсе")}</p>
  {:else if stored.settings.sync}<p>{text("With the interface open, on pause and connected", "При открытом интерфейсе, на паузе и с подключённым WebDAV")}</p>
  {/if}
  {#if view === "sync" && needsReview && webdav.preview?.autoConflicts}<p role="status">{text("Conflicting edits found. Select Review synchronization.", "Есть разные версии записей. Нажмите «Проверить синхронизацию».")}</p>{/if}
{/if}
{#if failure}<p role="alert">{failure} {#if !stored}<button data-icon-action aria-label={text("Retry", "Повторить")} title={text("Retry", "Повторить")} disabled={blocked || working} onclick={() => run(() => update({ type: "state" })).then(tick)}><Icon name="refresh" /></button>{/if}</p>{/if}

<style>
  button[data-icon-action] { display: inline-flex; align-items: center; justify-content: center; gap: 3px; min-width: 28px; height: 28px; padding: 3px; flex: 0 0 auto; }
  .row { display: flex; flex-wrap: wrap; gap: 6px; align-items: end; margin-top: 6px; }
  .setting { display: flex; flex-direction: column; gap: 3px; min-width: 0; }
  .setting > span, p { font-size: 11px; color: var(--ui-text, #bbb); }
  select, button { min-height: 28px; padding: 5px 7px; background: var(--ui-control-surface, #242424); color: var(--ui-text-bright, #eee); border: none; border-radius: 4px; }
  button:disabled, select:disabled { opacity: 0.5; }
  p[role="alert"] { color: #ffb3a7; }
</style>
