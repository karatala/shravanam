<script lang="ts">
  import Icon from "./Icon.svelte";
  import { Capacitor } from "@capacitor/core";
  import { canonical, DataError, MAX_BYTES } from "./data/model";
  import { libraryFailure, requestLibrary, type NativeLibraryState } from "./library-client";
  import { releasePointerFocus } from "@karatala/dom-input";
  import LibrarySchedule from "./LibrarySchedule.svelte";

  let { state: libraryState, playing, onrefresh }: { state: NativeLibraryState; playing: boolean; onrefresh: () => Promise<void> } = $props();
  const russian = document.documentElement.lang === "ru";
  const text = (english: string, translation: string) => russian ? translation : english;
  const date = (value: number) => new Date(value).toLocaleString(russian ? "ru" : "en");
  let busy = $state(false);
  let scheduleBusy = $state(false);
  let failure = $state("");
  let message = $state("");
  let dialogOpen = $state(false);
  let preferIncoming = $state(false);
  let preview = $state.raw<{ type: "import"; added: number; conflicts: number; duplicates: number; createdAt: number; token: string } | { type: "restore"; expected: string; createdAt: number } | { type: "version"; token: string; createdAt: number; records: number } | { type: "sync"; token: string } | null>(null);
  let webdavUrl = $state("");
  let username = $state("");
  let password = $state("");
  let settingsDirty = $state(false);
  let view = $state("backup");
  let archiveInput: HTMLInputElement;
  let dialog: HTMLDialogElement;
  const unavailable = $derived(busy || scheduleBusy || libraryState.webdav.busy);
  $effect(() => { if (!settingsDirty) { webdavUrl = libraryState.webdav.url; username = libraryState.webdav.username; } });

  function report(error: unknown) {
    console.error("Native library operation failed", error);
    const message = libraryFailure(error).split(" / ");
    failure = russian ? message.at(-1)! : message[0];
  }
  async function action(operation: () => Promise<unknown>) {
    if (unavailable) return;
    busy = true; failure = ""; message = "";
    try { await operation(); }
    catch (error) { report(error); }
    finally { busy = false; }
  }
  function showPreview(value: NonNullable<typeof preview>) {
    preview = value; preferIncoming = false; dialogOpen = true; dialog.showModal();
  }
  async function exportArchive() {
    const result = await requestLibrary({ type: "export" }) as { archive: string };
    const filename = `shravanam-data-${new Date().toISOString().replace(/[:.]/g, "-")}.json`;
    if (Capacitor.getPlatform() === "android") {
      const { androidData } = await import("./android-data");
      const { saved } = await androidData.saveArchive({ archive: result.archive, filename });
      if (saved) message = text("Archive saved.", "Архив сохранён.");
      return;
    }
    const url = URL.createObjectURL(new Blob([result.archive], { type: "application/json" }));
    const link = document.createElement("a");
    link.href = url; link.download = filename;
    document.body.append(link); link.click(); link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    message = text("Archive prepared. Keep the downloaded file in a separate backup location.", "Архив подготовлен. Сохраните скачанный файл отдельно как резервную копию.");
  }
  async function inspectArchive(file?: File) {
    if (!file) return;
    try {
      if (file.size > MAX_BYTES) throw new DataError("size");
      let archive: string;
      try { archive = JSON.stringify(JSON.parse(await file.text())); } catch { throw new DataError("format"); }
      const result = await requestLibrary({ type: "preview-import", archive }) as { added: number; conflicts: number; duplicates: number; createdAt: number; token: string };
      showPreview({ type: "import", ...result });
    } finally { archiveInput.value = ""; }
  }
  async function configureSync() {
    try {
      await requestLibrary({ type: "sync-configure", url: webdavUrl, username, password });
      await onrefresh(); settingsDirty = false;
      message = text("WebDAV connected for this app session. Review changes before synchronization.", "WebDAV подключён на время работы приложения. Перед синхронизацией проверьте изменения.");
    } finally { password = ""; }
  }
  async function inspectSync() {
    const result = await requestLibrary({ type: "sync-preview" }) as NativeLibraryState;
    await onrefresh();
    if (result.webdav.preview) showPreview({ type: "sync", token: result.webdav.preview.token });
  }
  async function applyPreview() {
    if (!preview) return;
    if (preview.type === "import") await requestLibrary({ type: "import", preferIncoming, token: preview.token });
    else if (preview.type === "restore") await requestLibrary({ type: "restore", expected: preview.expected });
    else if (preview.type === "version") await requestLibrary({ type: "restore-archive", token: preview.token });
    else await requestLibrary({ type: "sync-apply", preferIncoming, token: preview.token });
    await onrefresh(); dialog.close();
    message = text("Library data saved.", "Данные библиотеки сохранены.");
  }
  async function inspectVersion(archive: string) {
    const inspected = await requestLibrary({ type: "preview-import", archive });
    showPreview({ type: "version", token: inspected.token, createdAt: inspected.createdAt, records: JSON.parse(archive).payload.records.length });
  }
</script>

<section class="library-tools" aria-label={text("Data and synchronization", "Данные и синхронизация")}>
  <nav class="view-nav" aria-label={text("Data tools", "Работа с данными")}><button type="button" aria-pressed={view === "backup"} onclick={() => { view = "backup"; }} onpointerup={releasePointerFocus}>{text("Backups", "Резервные копии")}</button><button type="button" aria-pressed={view === "sync"} onclick={() => { view = "sync"; }} onpointerup={releasePointerFocus}>WebDAV</button></nav>
  <div hidden={view !== "backup"}>
  <p class="scope">{text("Library and positions · media stays on this device", "Библиотека и позиции · медиа остаётся на устройстве")}</p>
  <div class="actions">
    <button data-icon-action aria-label={text("Export data", "Экспорт данных")} title={text("Export data", "Экспорт данных")} type="button" disabled={unavailable} onclick={() => action(exportArchive)} onpointerup={releasePointerFocus}><Icon name="download" /></button>
    <button data-icon-action aria-label={text("Import archive", "Импорт архива")} title={text("Import archive", "Импорт архива")} type="button" disabled={unavailable} onclick={() => archiveInput.click()} onpointerup={releasePointerFocus}><Icon name="upload" /></button>
    {#if libraryState.recovery}<button data-icon-action aria-label={text("Previous local copy", "Предыдущая локальная копия")} title={text("Previous local copy", "Предыдущая локальная копия")} type="button" disabled={unavailable} onclick={() => { failure = ""; showPreview({ type: "restore", expected: canonical(libraryState.recovery), createdAt: libraryState.recovery!.createdAt }); }} onpointerup={releasePointerFocus}><Icon name="history" /></button>{/if}
  </div>
  <input hidden type="file" accept=".json,application/json" bind:this={archiveInput} onchange={() => void action(() => inspectArchive(archiveInput.files?.[0]))} />
  {#if libraryState.recovery}<p>{text("Previous copy", "Предыдущая копия")}: {date(libraryState.recovery.createdAt)}</p>{/if}
  </div>

  <div hidden={view !== "sync"}>
    <p class="scope">{text("Shared folder across devices · session password · unencrypted archives", "Общая папка для устройств · пароль на сеанс · архивы без шифрования")}</p>
    <form class="sync-form" onsubmit={event => { event.preventDefault(); void action(configureSync); }}>
      <label class="full">{text("WebDAV folder", "Папка WebDAV")}<input type="url" required maxlength="8192" placeholder="https://cloud.example/Shravanam/" bind:value={webdavUrl} oninput={() => { settingsDirty = true; }} /></label>
      <label>{text("Username", "Имя пользователя")}<input maxlength="1024" autocomplete="username" bind:value={username} oninput={() => { settingsDirty = true; }} /></label>
      <label>{text("Session password", "Пароль на сеанс")}<input type="password" maxlength="4096" autocomplete="off" bind:value={password} /></label>
      <div class="actions full"><button disabled={unavailable} onpointerup={releasePointerFocus}>{libraryState.webdav.connected ? text("Reconnect", "Переподключить") : text("Connect", "Подключить")}</button>
        <button data-icon-action aria-label={text("Review synchronization", "Проверить синхронизацию")} title={text("Review synchronization", "Проверить синхронизацию")} type="button" disabled={unavailable || !libraryState.webdav.connected} onclick={() => action(inspectSync)} onpointerup={releasePointerFocus}><Icon name="refresh" /></button>
        <button data-icon-action aria-label={text("Disconnect", "Отключить")} title={text("Disconnect", "Отключить")} type="button" disabled={unavailable || !libraryState.webdav.connected} onclick={() => action(async () => { await requestLibrary({ type: "sync-disconnect" }); await onrefresh(); password = ""; message = text("Disconnected. Local library data is kept.", "Отключено. Локальные данные библиотеки сохранены."); })} onpointerup={releasePointerFocus}><Icon name="disconnect" /></button>
      </div>
    </form>
    <p role="status">{libraryState.webdav.connected ? text("Connected for this session", "Подключено на время работы") : text("Disconnected", "Отключено")}{libraryState.webdav.busy ? text(" · synchronizing", " · синхронизация") : ""}</p>
    {#if libraryState.webdav.lastSync !== null}<p>{text("Last synchronization", "Последняя синхронизация")}: {date(libraryState.webdav.lastSync)}</p>{/if}
  </div>
  <LibrarySchedule {view} {playing} blocked={busy || dialogOpen || libraryState.webdav.busy} webdav={libraryState.webdav} onbusy={value => { scheduleBusy = value; }} {onrefresh} onrestore={inspectVersion} />
  {#if message}<p role="status">{message}</p>{/if}
  {#if failure && !dialogOpen}<p class="error" role="alert">{failure}</p>{/if}
</section>

<dialog bind:this={dialog} aria-label={text("Review library changes", "Проверка изменений библиотеки")} oncancel={event => { if (unavailable) event.preventDefault(); }} onclose={() => { dialogOpen = false; preview = null; }}>
  {#if preview}
    <h2>{preview.type === "import" ? text("Import archive", "Импорт архива") : preview.type === "sync" ? text("Synchronize library", "Синхронизировать библиотеку") : text("Restore a backup", "Восстановить копию")}</h2>
    {#if preview.type === "restore" || preview.type === "version"}
      <p>{text("Created", "Создано")}: {date(preview.createdAt)}</p>
      {#if preview.type === "version"}<p>{text("Library records in this copy", "Записей в выбранной копии")}: {preview.records}</p>{/if}
      <p>{text("The previous library will become active. Current data will stay in the local recovery copy.", "Предыдущая библиотека станет активной. Текущие данные останутся в локальной копии для восстановления.")}</p>
    {:else}
      {@const counts = preview.type === "import" ? preview : libraryState.webdav.preview}
      {#if preview.type === "import"}<p>{text("Created", "Создано")}: {date(preview.createdAt)}</p>{/if}
      {#if counts}<p>{text("New records", "Новых записей")}: {counts.added}. {text("Different versions", "Разных версий")}: {counts.conflicts}. {text("Already present", "Уже есть")}: {counts.duplicates}.</p>{/if}
      {#if preview.type === "sync" && libraryState.webdav.preview}<p>{text("Device snapshots", "Снимков устройств")}: {libraryState.webdav.preview.devices}</p>{/if}
      <p>{text("Different versions are both retained. Current versions remain active unless you select the option below. Local data is kept before applying changes.", "Разные версии сохраняются обе. Текущие версии остаются активными, если не выбрать пункт ниже. Перед применением изменений сохраняется локальная копия.")}</p>
      <label class="checkbox"><input type="checkbox" disabled={unavailable} bind:checked={preferIncoming} />{text("Use incoming versions for matching records", "Для совпадающих записей использовать входящие версии")}</label>
    {/if}
    <p>{text("Media files are excluded. Files from another device may need to be opened again on this device.", "Медиафайлы не входят в данные. Файлы с другого устройства может потребоваться открыть заново на этом устройстве.")}</p>
    {#if failure}<p class="error" role="alert">{failure}</p>{/if}
    <div class="actions"><button type="button" disabled={unavailable} onclick={() => action(applyPreview)} onpointerup={releasePointerFocus}>{text("Apply", "Применить")}</button><button type="button" disabled={unavailable} onclick={() => dialog.close()} onpointerup={releasePointerFocus}>{text("Cancel", "Отмена")}</button></div>
  {/if}
</dialog>

<style>
  button[data-icon-action] { display: inline-flex; align-items: center; justify-content: center; gap: 3px; min-width: 28px; height: 28px; padding: 3px; flex: 0 0 auto; }
  .library-tools { min-width: 0; }
  .view-nav { display: flex; flex-wrap: wrap; gap: 4px; margin-bottom: 6px; }
  .view-nav button { color: var(--ui-text-muted, #aaa); background: transparent; }
  .view-nav button[aria-pressed="true"] { color: var(--ui-accent, #fec965); background: var(--ui-subtle-surface, #2c271d); }
  p, label { font-size: 12px; line-height: 1.45; color: var(--ui-text, #bbb); }
  p { margin: 5px 0; }
  .scope { font-size: 11px; color: var(--ui-text-muted, #aaa); }
  label { display: flex; flex-direction: column; align-items: stretch; gap: 6px; }
  .checkbox { flex-direction: row; align-items: start; }
  .sync-form { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 6px; }
  .full { grid-column: 1 / -1; }
  .actions { display: flex; flex-wrap: wrap; gap: 6px; }
  button { min-height: 28px; padding: 4px 7px; background: var(--ui-control-surface, #242424); border-radius: 4px; font-size: 12px; }
  button:disabled { opacity: 0.5; cursor: default; }
  button:focus-visible, input:focus-visible { outline: 2px solid #fec965; outline-offset: 2px; }
  button:hover:where([data-ui-hover="true"] *):not(:disabled) { background: var(--ui-control-hover, #383838); }
  input:not([type="checkbox"]) { box-sizing: border-box; min-height: 28px; min-width: 0; padding: 5px 7px; background: var(--ui-control-surface, #242424); color: var(--ui-text-bright, #eee); border: none; border-radius: 4px; font-size: 12px; }
  dialog { width: min(520px, calc(100vw - 48px)); max-height: calc(100vh - 48px); overflow: auto; border: none; border-radius: 10px; padding: 16px; background: #171717; color: var(--ui-text-bright, #eee); box-shadow: 0 12px 48px #0008; }
  dialog::backdrop { background: #0009; }
  h2 { margin: 0 0 10px; font-size: 16px; }
  .error { color: #ffb3a7; }
  @media (max-width: 540px) { .sync-form { grid-template-columns: minmax(0, 1fr); } }
</style>
