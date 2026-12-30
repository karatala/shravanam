<script lang="ts">
  import { localization } from "./localization";
  import { onMount, onDestroy } from "svelte";
  import { registerApplicationWriter } from "./application-writes";
  import { Capacitor } from "@capacitor/core";
  import UiButton from "@karatala/ui/UiButton.svelte";
  import UiHelp from "@karatala/ui-rachana/UiHelp.svelte";
  import UiModalDialog from "@karatala/ui-rachana/UiModalDialog.svelte";
  import { dataFolder } from "./data-folder-client";
  import type { DataFolderState, EarlierLibrary } from "./data/folder-sync";
  import { recordLog } from "./app-log";
  import { libraryFailure } from "./library-client";
  import { iconPaths } from "./icon-paths";
  import ErrorNotice from "./ErrorNotice.svelte";
  import BusyButton from "./BusyButton.svelte";
  import LibraryExchangeSettings from "./LibraryExchangeSettings.svelte";
  import ConfirmButton from "./ConfirmButton.svelte";
  import SettingsGroup from "./SettingsGroup.svelte";
  import { localOnlyReminder } from "./local-only-reminder";
  import WebDavDialog from "./WebDavDialog.svelte";
  import EarlierLibraryDialog from "./EarlierLibraryDialog.svelte";

  let { active = false, connectionStatus = "", onrefresh, onsummary }: { active?: boolean; connectionStatus?: string; onrefresh: () => Promise<unknown>; /** Gets the folder and the state of the exchange in a few words, for the list of settings sections. */ onsummary?: (value: string) => void } = $props();
  const russian = $derived($localization.language === "ru");
  const text = (english: string, translation: string) => russian ? translation : english;
  const android = Capacitor.getPlatform() === "android";
  let folder = $state<DataFolderState | null>(null);
  let busy = $state(false);
  // Names the long operation whose button shows the spinner; empty for other actions.
  let busyAction = $state("");
  let failure = $state("");
  let setup = $state(false), connecting = $state(false), localOnly = $state(false);
  let exchangeSummary = $state("");
  $effect(() => { if (folder) onsummary?.(folder.configured ? [folder.webdav?.url ? "WebDAV" : (folder.label ?? "").split(/[\\/]/).filter(Boolean).at(-1) ?? "", exchangeSummary].filter(Boolean).join(" · ") : text("On this device", "На этом устройстве")); });

  let earlier = $state<EarlierLibrary | null>(null);
  onDestroy(registerApplicationWriter(async () => { if (busy || setup || earlier) throw new Error(text("Finish the folder operation before continuing.", "Завершите действие с папкой перед продолжением.")); }));
  async function action(operation: () => Promise<void>, key = "") {
    if (busy) return;
    busy = true; busyAction = key; failure = "";
    try { await operation(); }
    catch (error) { const label = libraryFailure(error).split(" / "); failure = russian ? label.at(-1)! : label[0]; }
    finally { busy = false; busyAction = ""; }
  }
  async function choose() {
    if (busy) return;
    // dataFolder.choose invokes the browser picker before its first await.
    const result = dataFolder.choose();
    await action(async () => { folder = await result; if (folder.earlier) earlier = folder.earlier; else if (folder.configured) setup = false; }, "choose");
  }
  const answer = (take: number | null) => action(async () => { folder = await dataFolder.answerEarlier(take); if (folder.configured) setup = false; earlier = null; });
  onMount(() => {
    let disposed = false;
    void action(async () => {
      folder = await dataFolder.state();
      if (disposed) return;
      setup = folder.supported && !folder.prompted;
      localOnly = android && localOnlyReminder(folder);
      // A folder in the cloud can answer slowly, so the other controls do not wait for it.
      if (folder.supported) void dataFolder.earlier().then(found => { if (found && !disposed && !earlier) earlier = found; }, error => { recordLog("warning", "data-folder.earlier", error); });
    });
    return () => { disposed = true; };
  });
</script>

{#if active}
<SettingsGroup title={text("Library folder", "Папка библиотеки")}>
  {#snippet help()}<UiHelp label={text("Library folder help", "Справка о папке библиотеки")} sections={[
      { title: text("Exchange between devices", "Обмен между устройствами"), text: text("Choose any folder. To exchange between devices, choose one that a sync app keeps equal on them. Shravanam writes the library of this device there and reads the libraries of your other devices. The later change of a recording, note or cover wins, a removal is repeated on each device, and listening counts take the larger value. Changes of other devices wait while a recording plays.", "Выберите любую папку. Для обмена между устройствами выберите ту, которую программа синхронизации держит на них одинаковой. Shravanam записывает туда библиотеку этого устройства и читает библиотеки других. Побеждает более позднее изменение записи, заметки или обложки, удаление повторяется на каждом устройстве, а из счётчиков прослушивания берётся больший. Во время воспроизведения изменения других устройств ждут.") },
      { title: text("Encryption", "Шифрование"), text: text("All files in the folder are usual files, and no password is needed. If other people can open the folder, turn on “Encrypt the library file”: then the library of this device goes there encrypted with a password. This is one file with your list, history and notes. Covers, subtitles, copies of recordings and the settings are never encrypted. Each device has its own switch; a device that meets an encrypted library asks for the password one time. Copies of audio and video go to the folder only when you ask for them or turn on Auto.", "Все файлы в папке обычные, пароль не нужен. Если папку могут открыть другие люди, включите «Шифровать файл библиотеки»: тогда библиотека этого устройства попадает туда зашифрованной паролем. Это один файл с вашим списком, историей и заметками. Обложки, субтитры, копии записей и настройки не шифруются никогда. Переключатель у каждого устройства свой, а устройство, которое встретило зашифрованную библиотеку, один раз спросит пароль. Копии аудио и видео попадают в папку, только если вы их попросите или включите «Авто».") },
      ...(folder?.webdav ? [{ title: "WebDAV", text: text("Without a sync app, the folder can be on your WebDAV server, for example Nextcloud or a home NAS with HTTPS. Shravanam then sends and reads the same files itself. The password of the server is kept only in the protected storage of this device, or until the application ends. A phone sends automatic copies of audio and video to the server only through a network without a data limit.", "Без программы синхронизации папка может лежать на вашем сервере WebDAV, например Nextcloud или домашнем NAS с HTTPS. Тогда Shravanam сам отправляет и читает те же файлы. Пароль сервера хранится только в защищённом хранилище этого устройства или до закрытия приложения. Телефон отправляет автоматические копии аудио и видео на сервер только через сеть без ограничения трафика.") }] : []),
      ...(android ? [{ title: text("New installation", "Новая установка"), text: text("Install Shravanam and choose the same folder. The settings return at once and the application starts again. Then the library, positions, notes and bookmarks return. If the library is encrypted, type the folder password first. Changes made after the last exchange are not in the folder.", "Установите Shravanam и выберите ту же папку. Настройки вернутся сразу, и приложение откроется заново. Затем вернутся библиотека, позиции, заметки и закладки. Если библиотека зашифрована, сначала введите пароль папки. Изменений после последнего обмена в папке нет.") }] : []),
      ...(connectionStatus ? [{title: text("Connection", "Подключение"), text: connectionStatus}] : []),
    ]} />{/snippet}
  <div class="folder-choice">
    {#if folder?.configured}<small class="location" title={folder.label}>{folder.label}</small>
    {:else if folder}<small>{folder.supported ? text("Stored on this device", "На этом устройстве") : text("Folder access unavailable", "Папки недоступны")}</small>{/if}
    <BusyButton busy={busyAction === "choose"} label={text("Connecting folder…", "Подключение папки…")}><UiButton size="medium" path={iconPaths.folderOpen} text={folder?.configured && !folder.webdav?.url ? text("Change folder", "Сменить папку") : text("Choose folder", "Выбрать папку")} label={folder?.configured ? text("Change library folder", "Сменить папку библиотеки") : text("Choose library folder", "Выбрать папку библиотеки")} disabled={busy || !folder?.supported} onclick={choose} /></BusyButton>
    {#if android && folder?.configured && !folder.webdav?.url}<BusyButton busy={busyAction === "earlier"} label={text("Looking for an earlier library…", "Ищу прежнюю библиотеку…")}><UiButton size="medium" path={iconPaths.history} label={text("Take the library of an earlier version from this folder", "Взять из этой папки библиотеку прежней версии")} text={text("Earlier library…", "Прежняя библиотека…")} disabled={busy} onclick={() => action(async () => { earlier = await dataFolder.earlierHere(); }, "earlier")} /></BusyButton>{/if}
    {#if folder?.webdav}<UiButton size="medium" path={iconPaths.cloud} label={text("Use a folder on a WebDAV server", "Использовать папку на сервере WebDAV")} text="WebDAV…" disabled={busy} onclick={() => { connecting = true; }} />{/if}
    {#if folder?.configured}<ConfirmButton label={folder.webdav?.url ? text("Disconnect the server and keep its files", "Отключить сервер и сохранить файлы на нём") : text("Disconnect folder and keep files", "Отключить папку и сохранить файлы")} text={folder.webdav?.url ? text("Disconnect", "Отключить") : text("Disconnect folder", "Отключить папку")} path={iconPaths.disconnect} disabled={busy} message={text("Stop the exchange with this folder? The files in it stay. The library stays on this device.", "Остановить обмен с этой папкой? Файлы в ней останутся. Библиотека останется на этом устройстве.")} confirm={text("Disconnect", "Отключить")} run={() => action(async () => { folder = await dataFolder.disconnect(); })} />{/if}
  </div>
</SettingsGroup>
{/if}
{#if folder}<LibraryExchangeSettings {active} folder={folder.label} server={Boolean(folder.webdav?.url)} {russian} {onrefresh} onsignin={() => { connecting = true; }} onsummary={value => { exchangeSummary = value; }} />{/if}
{#if connecting && folder?.webdav}<WebDavDialog server={folder.webdav} {russian} onclose={() => { connecting = false; }} ondone={() => { connecting = false; void action(async () => { folder = await dataFolder.state(); }); }} />{/if}
{#if earlier}<EarlierLibraryDialog {earlier} {busy} {failure} {russian} onanswer={answer} onclose={() => { earlier = null; failure = ""; }} />{:else}<ErrorNotice message={failure} />{/if}
{#if localOnly && !folder?.configured}<ErrorNotice message={text("Your data is only on this phone: without the phone, the library, notes and positions are lost.", "Данные есть только на этом телефоне: вместе с ним пропадут библиотека, заметки и позиции.")} action={{ label: text("Choose folder", "Выбрать папку"), dismissOnSuccess: true, run: choose }} />{/if}
{#if setup && !earlier}
<UiModalDialog layoutKey="data-folder-setup" title={text("Where to keep your library?", "Где хранить библиотеку?")} onclose={() => action(async () => { folder = await dataFolder.dismissSetup(); setup = false; })}>
  <ErrorNotice message={failure} />
  <p>{text("Choose any folder for the library, also in the storage of this device. A sync app can transfer it between devices. You can change it in Settings, Library and sync.", "Выберите любую папку для библиотеки, можно и в памяти устройства. Программа синхронизации сможет переносить её между устройствами. Изменить выбор можно в Настройки, «Библиотека и обмен».")}</p>
  {#if android}<p>{text("If you used Shravanam on this phone before, choose the same folder: your settings and library return from it.", "Если вы уже пользовались Shravanam на этом телефоне, выберите ту же папку: из неё вернутся настройки и библиотека.")}</p>{/if}
  {#snippet actions()}<UiButton size="medium" label={text("Keep on this device", "Оставить на устройстве")} text={text("Keep on device", "Оставить на устройстве")} disabled={busy} onclick={() => action(async () => { folder = await dataFolder.dismissSetup(); setup = false; })} /><UiButton size="medium" label={text("Choose folder", "Выбрать папку")} text={text("Choose folder", "Выбрать папку")} disabled={busy} path={iconPaths.folderOpen} tone="primary" onclick={choose} />{/snippet}
</UiModalDialog>
{/if}

<style>
  .folder-choice { display: flex; align-items: center; flex-wrap: wrap; gap: var(--app-space-1) var(--app-space-2); justify-content: space-between; min-width: 0; padding-block: var(--app-space-1); }
  .folder-choice > small { flex: 1 1 90px; min-width: 0; }
  .folder-choice :global(.ui-button) { max-width: 100%; min-height: 26px; height: auto; white-space: normal; }
  p { margin: var(--app-space-2) 0; font-size: var(--ui-font-normal); line-height: 1.5; }
  .folder-choice > .location { flex-basis: 100%; }
  .location { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  small { color: var(--karatala-color-muted); }
  .folder-choice > small { font-size: var(--ui-font-small); }
</style>
