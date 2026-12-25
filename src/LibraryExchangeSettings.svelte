<script lang="ts">
  import { onMount } from "svelte";
  import { Capacitor } from "@capacitor/core";
  import UiButton from "@karatala/ui/UiButton.svelte";
  import UiNumberStepper from "@karatala/ui-rachana/UiNumberStepper.svelte";
  import UiSwitch from "@karatala/ui-rachana/UiSwitch.svelte";
  import UiTextInput from "@karatala/ui-rachana/UiTextInput.svelte";
  import BusyButton from "./BusyButton.svelte";
  import ErrorNotice from "./ErrorNotice.svelte";
  import MediaCopySettings from "./MediaCopySettings.svelte";
  import PasswordDialog, { type PasswordMode, type PasswordValues } from "./PasswordDialog.svelte";
  import { exchangeRequest } from "./data-folder-client";
  import { formatDateTime } from "@karatala/karatala-ts/date-format";
  import { dateFormat } from "./date-format";
  import { iconPaths } from "./icon-paths";
  import { encryptionMessage } from "./library-encryption";
  import type { ExchangeCommand, ExchangeState } from "./library-exchange";

  /** Settings Data: the exchange of the library with other devices through the chosen folder, and the password of the copies there. */
  let { active = false, folder, server = false, russian, onrefresh, onsignin }: { active?: boolean; folder: string | null; /** The folder is on a WebDAV server. */ server?: boolean; russian: boolean; onrefresh: () => Promise<unknown>; onsignin: () => void } = $props();
  const text = (english: string, translation: string) => russian ? translation : english;
  let current = $state.raw<ExchangeState | null>(null);
  let device = $state(""), minutes = $state(0);
  let busy = $state(false), failure = $state("");
  let dialog = $state<PasswordMode | null>(null);
  let merged = -1;

  function accept(next: ExchangeState) {
    if (!current || current.device !== next.device) device = next.device;
    if (!current || current.minutes !== next.minutes) minutes = next.minutes;
    current = next;
    if (merged >= 0 && next.merged !== merged) void onrefresh().catch(() => { /* The library shows its own error. */ });
    merged = next.merged;
  }
  async function send(command: ExchangeCommand) { const reply = await exchangeRequest(command); accept(reply); return reply; }
  async function action(command: ExchangeCommand) {
    if (busy) return;
    busy = true; failure = "";
    try { await send(command); }
    catch (error) { failure = encryptionMessage(error instanceof Error ? error.message : String(error), russian); }
    finally { busy = false; }
  }
  async function submit({ mode, password, existing, recoveryKey, remember }: PasswordValues) {
    const reply = await send(mode === "set" ? { type: "set-password", password, remember } : mode === "unlock" ? { type: "unlock", password, remember } : mode === "change" ? { type: "change-password", current: existing, next: password } : mode === "recover" ? { type: "reset-password", recoveryKey, password } : { type: "remember", value: true, password });
    return reply.recoveryKey;
  }
  async function sync() {
    await action({ type: "sync" });
    if (server && current?.status === "unavailable" && !failure) failure = text("The WebDAV server does not answer. Check the internet connection, then press Sync now again.", "Сервер WebDAV не отвечает. Проверьте интернет и снова нажмите «Обменяться сейчас».");
  }
  const saveSettings = () => { if (current && (device !== current.device || minutes !== current.minutes)) void action({ type: "settings", device: device.trim(), minutes }); };
  const refresh = () => send({ type: "state" }).catch(() => { /* The next check tries again. */ });
  onMount(() => { const timer = setInterval(() => { if (!document.hidden && !busy) void refresh(); }, 5000); return () => clearInterval(timer); });
  $effect(() => { void folder; void refresh(); });

  const status = $derived(!current ? "" : current.running ? text("Exchange in progress", "Идёт обмен") : current.status === "new" ? text("Set a password to start the exchange", "Задайте пароль, чтобы начать обмен") : current.status === "locked" ? text("Type the folder password", "Введите пароль папки") : current.status === "waiting" ? text("Waiting for the key file from another device", "Ожидается файл ключа с другого устройства") : current.status === "signed-out" ? text("The server needs its password", "Нужен пароль сервера") : server && current.status === "unavailable" ? text("The server does not answer now", "Сервер сейчас не отвечает") : current.waitingForPause ? text("Changes wait until playback stops", "Изменения ждут паузы") : current.finishedAt ? `${text("Last exchange", "Последний обмен")} · ${formatDateTime(current.finishedAt, $dateFormat, russian ? "ru" : "en")}` : "");
  // A state that stops the exchange is a notice with a button that opens this section.
  const page = !Capacitor.isNativePlatform() && !window.shravanamDesktopHost && !window.shravanamBunHost;
  // A device without a connection is usual, so a server that does not answer is only a status.
  const stopped = $derived(!current || server && current.status === "unavailable" ? "" : current.status === "signed-out" ? text("The exchange with other devices needs the password of the WebDAV server.", "Для обмена с другими устройствами нужен пароль сервера WebDAV.") : current.status === "unavailable" ? page ? text("The browser asks again for access to the library folder after each start. Press Sync now and allow the access. If this does not help, choose the folder again.", "После каждого запуска браузер снова спрашивает доступ к папке библиотеки. Нажмите «Обменяться сейчас» и разрешите доступ. Если это не помогло, выберите папку снова.") : text("The library folder is not available. Connect its drive or start your sync application, or choose the folder again.", "Папка библиотеки недоступна. Подключите её диск или запустите программу синхронизации либо выберите папку снова.") : current.status === "key-damaged" ? text("The file sync/library.key in the library folder is damaged, so the exchange is stopped and nothing is changed there. Restore this file from a copy in your cloud storage.", "Файл sync/library.key в папке библиотеки повреждён, поэтому обмен остановлен и в папке ничего не меняется. Восстановите этот файл из копии в вашем облачном хранилище.") : current.status === "locked" ? text("The exchange with other devices needs the password of the library folder.", "Для обмена с другими устройствами нужен пароль папки библиотеки.") : current.status === "new" ? text("Set a password for the library folder. Copies of the library go there only encrypted.", "Задайте пароль папки библиотеки. Копии библиотеки попадают туда только в зашифрованном виде.") : "");
  const titles = $derived({ set: text("Password of the library folder", "Пароль папки библиотеки"), unlock: text("Password of the library folder", "Пароль папки библиотеки"), change: text("Change password", "Смена пароля"), recover: text("New password with the recovery key", "Новый пароль по ключу восстановления"), remember: text("Remember on this device", "Запомнить на этом устройстве") });
  const details = $derived({
    set: text("Copies of the library, covers and subtitles in the folder are encrypted with this password. Type the same password on your other devices. The settings and the library on this device are not encrypted. File names in the folder stay readable.", "Копии библиотеки, обложки и субтитры в папке шифруются этим паролем. Введите тот же пароль на других ваших устройствах. Настройки и библиотека на этом устройстве не шифруются. Имена файлов в папке остаются видны."),
    unlock: text("Type the password that you set for this folder on another device.", "Введите пароль, который вы задали для этой папки на другом устройстве."),
    recover: text("Type the recovery key that was shown when the password was set, then a new password.", "Введите ключ восстановления, который был показан при создании пароля, затем новый пароль."),
    remember: text("The key is kept in the protected storage of this device. The password itself is not saved.", "Ключ хранится в защищённом хранилище этого устройства. Сам пароль не сохраняется."),
  });
</script>

{#if folder && current}
  <div class="exchange" hidden={!active}>
    <div class="setting-row wide"><span>{text("Exchange with devices", "Обмен с устройствами")}</span><BusyButton busy={busy || current.running} label={text("Exchange in progress…", "Идёт обмен…")}><UiButton label={text("Exchange with other devices now", "Обменяться с другими устройствами сейчас")} text={text("Sync now", "Обменяться сейчас")} path={iconPaths.refresh} disabled={busy || current.running || current.status !== "open" && current.status !== "waiting" && current.status !== "unavailable"} onclick={sync} /></BusyButton></div>
    <small class="status" role="status" title={status}>{status}</small>
    <div class="setting-row"><span>{text("Name of this device", "Имя этого устройства")}</span><UiTextInput maxlength={40} spellcheck="false" autocomplete="off" aria-label={text("Name of this device", "Имя этого устройства")} placeholder={Capacitor.getPlatform() === "android" ? "phone" : "home-pc"} bind:value={device} onchange={saveSettings} /></div>
    <div class="setting-row"><span>{text("Exchange every (0 = by button)", "Обмен каждые (0 = кнопкой)")}</span><UiNumberStepper label={text("Minutes between exchanges", "Минут между обменами")} min={0} max={10080} step={15} value={minutes} suffix={text("min", "мин")} field={{ required: true, onchange: event => { if (event.currentTarget.validity.valid) { minutes = event.currentTarget.valueAsNumber; saveSettings(); } } }} /></div>
    {#if current.status === "signed-out"}<div class="setting-row wide"><span>{text("Server password", "Пароль сервера")}</span><div class="actions"><UiButton tone="primary" label={text("Type the password of the WebDAV server", "Ввести пароль сервера WebDAV")} text={text("Type…", "Ввести…")} onclick={onsignin} /></div></div>
    {:else}<div class="setting-row wide"><span>{text("Folder password", "Пароль папки")}</span><div class="actions">
      {#if current.status === "new"}<UiButton tone="primary" label={text("Set the folder password", "Задать пароль папки")} text={text("Set…", "Задать…")} onclick={() => { dialog = "set"; }} />
      {:else if current.status === "locked"}<UiButton tone="primary" label={text("Type the folder password", "Ввести пароль папки")} text={text("Type…", "Ввести…")} onclick={() => { dialog = "unlock"; }} />
      {:else if current.status === "open"}<UiButton label={text("Change the folder password", "Сменить пароль папки")} text={text("Change…", "Сменить…")} onclick={() => { dialog = "change"; }} /><UiButton label={text("Set a new password with the recovery key", "Задать новый пароль по ключу восстановления")} text={text("Recovery key…", "Ключ восстановления…")} onclick={() => { dialog = "recover"; }} />{/if}
    </div></div>{/if}
    {#if current.status === "open" && current.rememberSupported}<div class="setting-row natural"><span>{text("Remember on this device", "Запомнить на этом устройстве")}</span><UiSwitch text="" label={text("Remember on this device", "Запомнить на этом устройстве")} checked={current.remembered} disabled={busy} onchange={value => { if (value) dialog = "remember"; else void action({ type: "remember", value: false, password: "" }); }} /></div>{/if}
    {#if current.status === "open"}<MediaCopySettings {active} media={current.media} {russian} {send} />{/if}
    <ErrorNotice message={stopped} />
    <ErrorNotice message={current.problems.map(item => encryptionMessage(item, russian)).join("\n")} />
    <ErrorNotice message={failure} />
  </div>
  {#if dialog}<PasswordDialog mode={dialog} {titles} {details} {russian} remember={current.remember} rememberSupported={current.rememberSupported} {submit} ondone={() => { dialog = null; void refresh(); }} onclose={() => { dialog = null; }} />{/if}
{/if}

<style>
  .exchange { display: grid; gap: 4px; min-width: 0; }
  .exchange[hidden] { display: none; }
  .actions { display: flex; align-items: center; justify-content: flex-end; flex-wrap: wrap; gap: 4px 6px; }
  /* A long label wraps inside the button at a large interface scale. */
  .exchange :global(.busy-button .ui-button) { min-height: 26px; height: auto; white-space: normal; }
  .status { display: block; min-height: 16px; color: var(--karatala-color-muted); font-size: var(--ui-font-small); line-height: 16px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
</style>
