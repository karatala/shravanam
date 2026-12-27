<script lang="ts">
  import { untrack } from "svelte";
  import UiButton from "@karatala/ui/UiButton.svelte";
  import UiModalDialog from "@karatala/ui-rachana/UiModalDialog.svelte";
  import UiSwitch from "@karatala/ui-rachana/UiSwitch.svelte";
  import UiTextInput from "@karatala/ui-rachana/UiTextInput.svelte";
  import BusyButton from "./BusyButton.svelte";
  import ErrorNotice from "./ErrorNotice.svelte";
  import { exchangeRequest } from "./data-folder-client";
  import { encryptionMessage } from "./library-encryption";

  /** Connects the library exchange to a folder on a WebDAV server. */
  let { server, russian, ondone, onclose }: { server: { url: string; user: string; rememberSupported: boolean }; russian: boolean; ondone: () => void; onclose: () => void } = $props();
  const text = (english: string, translation: string) => russian ? translation : english;
  let url = $state(untrack(() => server.url)), user = $state(untrack(() => server.user)), password = $state(""), remember = $state(true);
  let busy = $state(false), problem = $state("");
  async function connect(event: SubmitEvent) {
    event.preventDefault();
    if (busy || !url.trim()) return;
    busy = true; problem = "";
    try { await exchangeRequest({ type: "webdav", url, user, password, remember: remember && server.rememberSupported }); password = ""; ondone(); }
    catch (error) { problem = encryptionMessage(error instanceof Error ? error.message : String(error), russian); }
    finally { busy = false; }
  }
</script>

<UiModalDialog title={text("Library folder on a WebDAV server", "Папка библиотеки на сервере WebDAV")} layoutKey="webdav-connection" onclose={() => { if (!busy) onclose(); }}>
  <ErrorNotice message={problem} />
  <p>{text("Use the same address on all your devices. The files go there as usual files. You can turn on encryption of the library file later in Settings, Library and sync.", "Укажите один и тот же адрес на всех своих устройствах. Файлы попадают туда обычными. Шифрование файла библиотеки можно включить потом в Настройках, раздел «Библиотека и обмен».")}</p>
  <form id="webdav-form" class="fields" onsubmit={connect}>
    <UiTextInput type="url" inputmode="url" spellcheck="false" autocapitalize="off" autocomplete="off" maxlength={1024} bind:value={url} aria-label={text("Address of the WebDAV folder", "Адрес папки WebDAV")} placeholder="https://cloud.example.com/dav/Shravanam/" />
    <UiTextInput spellcheck="false" autocapitalize="off" autocomplete="username" maxlength={1024} bind:value={user} aria-label={text("User name on the server", "Имя пользователя на сервере")} placeholder={text("User name on the server", "Имя пользователя на сервере")} />
    <UiTextInput type="password" autocomplete="off" maxlength={1024} bind:value={password} aria-label={text("Password of the server", "Пароль сервера")} placeholder={text("Password of the server", "Пароль сервера")} />
    {#if server.rememberSupported}<div class="remember"><span>{text("Remember on this device", "Запомнить на этом устройстве")}</span><UiSwitch text="" label={text("Remember on this device", "Запомнить на этом устройстве")} checked={remember} onchange={value => { remember = value; }} /></div>
    {:else}<small>{text("This system has no protected storage, so the password is asked after each start.", "В этой системе нет защищённого хранилища, поэтому пароль нужен после каждого запуска.")}</small>{/if}
  </form>
  {#snippet actions()}
    <UiButton size="medium" label={text("Cancel", "Отмена")} text={text("Cancel", "Отмена")} disabled={busy} onclick={onclose} />
    <BusyButton {busy} label={text("Connecting…", "Подключение…")}><UiButton size="medium" type="submit" form="webdav-form" tone="primary" disabled={busy || !url.trim()} label={text("Connect", "Подключить")} text={text("Connect", "Подключить")} /></BusyButton>
  {/snippet}
</UiModalDialog>

<style>
  p { margin: 0 0 var(--app-space-2); font-size: var(--ui-font-normal); line-height: 1.5; }
  .fields { display: grid; gap: var(--app-space-2); min-width: 0; }
  .remember { display: flex; align-items: center; justify-content: space-between; gap: var(--app-space-2); min-height: var(--karatala-row-single); }
  small { color: var(--karatala-color-muted); }
</style>
