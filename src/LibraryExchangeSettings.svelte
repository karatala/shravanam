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
  import SettingsGroup from "./SettingsGroup.svelte";
  import PasswordDialog, { type PasswordMode, type PasswordValues } from "./PasswordDialog.svelte";
  import { exchangeRequest } from "./data-folder-client";
  import { isLimitProblem } from "./exchange-limits";
  import { showStatus } from "./status-banner";
  import { formatDateTime } from "@karatala/karatala-ts/date-format";
  import { dateFormat } from "./date-format";
  import { iconPaths } from "./icon-paths";
  import { encryptionMessage } from "./library-encryption";
  import type { ExchangeCommand, ExchangeState } from "./library-exchange";

  /** Settings Data: the exchange of the library with other devices through the chosen folder, and the optional encryption of the library there. */
  let { active = false, folder, server = false, russian, onrefresh, onsignin, onsummary }: { active?: boolean; folder: string | null; /** The folder is on a WebDAV server. */ server?: boolean; russian: boolean; onrefresh: () => Promise<unknown>; onsignin: () => void; /** Gets the state of the exchange in a few words, for the list of settings sections. */ onsummary?: (value: string) => void } = $props();
  const text = (english: string, translation: string) => russian ? translation : english;
  let current = $state.raw<ExchangeState | null>(null);
  let device = $state(""), minutes = $state(0);
  let busy = $state(false), failure = $state("");
  let dialog = $state<PasswordMode | null>(null);
  let merged = -1;
  /** The person turned encryption on, but this device needs the password first. */
  let encrypting = false;

  /** A cover or subtitle file that the exchange left out because of a size limit shows once in the status banner, with its recording and the reason (2026-12-28). */
  const shownLimits = new Set<string>();
  function accept(next: ExchangeState) {
    for (const item of next.problems) if (isLimitProblem(item) && !shownLimits.has(item)) { shownLimits.add(item); showStatus(encryptionMessage(item, russian), 20000); }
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
    if (encrypting && mode !== "set") await send({ type: "encrypt", value: true });
    return reply.recoveryKey;
  }
  function setEncryption(value: boolean) {
    encrypting = value && (current?.key === "new" || current?.key === "locked");
    if (encrypting) dialog = current?.key === "new" ? "set" : "unlock"; else void action({ type: "encrypt", value });
  }
  const closeDialog = () => { dialog = null; encrypting = false; };
  async function sync() {
    await action({ type: "sync" });
    if (server && current?.status === "unavailable" && !failure) failure = text("The WebDAV server does not answer. Check the internet connection, then press Sync now again.", "Сервер WebDAV не отвечает. Проверьте интернет и снова нажмите «Обменяться сейчас».");
  }
  const saveSettings = () => { if (current && (device !== current.device || minutes !== current.minutes)) void action({ type: "settings", device: device.trim(), minutes }); };
  const refresh = () => send({ type: "state" }).catch(() => { /* The next check tries again. */ });
  // The open section and a running exchange show each step; a hidden section only needs the result.
  let refreshedAt = 0;
  onMount(() => { const timer = setInterval(() => { if (document.hidden || busy || !active && !current?.running && Date.now() - refreshedAt < 60000) return; refreshedAt = Date.now(); void refresh(); }, 5000); return () => clearInterval(timer); });
  $effect(() => { if (active) void refresh(); });
  $effect(() => { void folder; void refresh(); });

  /** Encryption on this device, or encrypted files in the folder, need a key that is not here. */
  const needsKey = $derived(Boolean(current && current.status === "open" && current.key !== "open" && (current.encrypt || current.locked.devices.length || current.locked.files)));
  const lockedNames = $derived(current ? [...current.locked.devices.map(name => text(`the library of ${name}`, `библиотека ${name}`)), ...(current.locked.files ? [text(`covers, subtitles and copies: ${current.locked.files}`, `обложки, субтитры и копии: ${current.locked.files}`)] : [])].join(", ") : "");
  const status = $derived(!current ? "" : current.running ? text("Exchange in progress", "Идёт обмен") : needsKey && current.key !== "waiting" ? text("Encrypted files wait for the folder password", "Зашифрованное ждёт пароля папки") : needsKey ? text("Waiting for the key file from another device", "Ожидается файл ключа с другого устройства") : current.status === "signed-out" ? text("The server needs its password", "Нужен пароль сервера") : server && current.status === "unavailable" ? text("The server does not answer now", "Сервер сейчас не отвечает") : current.waitingForPause ? text("Changes wait until playback stops", "Изменения ждут паузы") : current.finishedAt ? `${text("Last exchange", "Последний обмен")} · ${formatDateTime(current.finishedAt, $dateFormat, russian ? "ru" : "en")}` : "");
  $effect(() => { onsummary?.(current?.held ? text("Exchange on pause", "Обмен на паузе") : status); });
  // A state that stops the exchange is a notice with a button that opens this section.
  const page = !Capacitor.isNativePlatform() && !window.shravanamDesktopHost && !window.shravanamBunHost;
  // A device without a connection is usual, so a server that does not answer is only a status.
  const stopped = $derived(!current || server && current.status === "unavailable" ? "" : current.status === "signed-out" ? text("The exchange with other devices needs the password of the WebDAV server.", "Для обмена с другими устройствами нужен пароль сервера WebDAV.") : current.status === "unavailable" ? page ? text("The browser asks again for access to the library folder after each start. Press Sync now and allow the access. If this does not help, choose the folder again.", "После каждого запуска браузер снова спрашивает доступ к папке библиотеки. Нажмите «Обменяться сейчас» и разрешите доступ. Если это не помогло, выберите папку снова.") : text("The library folder is not available. Connect its drive or start your sync application, or choose the folder again.", "Папка библиотеки недоступна. Подключите её диск или запустите программу синхронизации либо выберите папку снова.") : !needsKey ? "" : current.key === "key-damaged" ? text("The file sync/library.key in the library folder is damaged, so encrypted files there cannot be read or written. Restore this file from a copy in your cloud storage.", "Файл sync/library.key в папке библиотеки повреждён, поэтому зашифрованные файлы там нельзя прочитать и записать. Восстановите этот файл из копии в вашем облачном хранилище.") : [lockedNames && text(`The library folder has encrypted files: ${lockedNames}. They are not changed.`, `В папке библиотеки есть зашифрованные файлы: ${lockedNames}. Они не изменены.`), current.encrypt && text("The library of this device is not sent, because its encryption is on.", "Библиотека этого устройства не отправляется, потому что для неё включено шифрование."), current.key === "waiting" ? text("The key file from another device is not here yet. Wait until your sync application finishes.", "Файла ключа с другого устройства ещё нет. Дождитесь окончания синхронизации папки.") : current.key === "new" ? text("Set the folder password.", "Задайте пароль папки.") : text("Type the folder password.", "Введите пароль папки.")].filter(Boolean).join(" "));
  const titles = $derived({ set: text("Password of the library folder", "Пароль папки библиотеки"), unlock: text("Password of the library folder", "Пароль папки библиотеки"), change: text("Change password", "Смена пароля"), recover: text("New password with the recovery key", "Новый пароль по ключу восстановления"), remember: text("Remember on this device", "Запомнить на этом устройстве") });
  const details = $derived({
    set: text("This password encrypts one file: the copy of the library of this device in the folder. Type the same password on your other devices, so they can read it. Covers, subtitles, recordings and settings stay usual files.", "Этим паролем шифруется один файл: копия библиотеки этого устройства в папке. Введите тот же пароль на других ваших устройствах, чтобы они могли её прочитать. Обложки, субтитры, записи и настройки остаются обычными файлами."),
    unlock: text("Type the password that you set for this folder on another device.", "Введите пароль, который вы задали для этой папки на другом устройстве."),
    recover: text("Type the recovery key that was shown when the password was set, then a new password.", "Введите ключ восстановления, который был показан при создании пароля, затем новый пароль."),
    remember: text("The key is kept in the protected storage of this device. The password itself is not saved.", "Ключ хранится в защищённом хранилище этого устройства. Сам пароль не сохраняется."),
  });
</script>

{#if folder && current}
  <div class="exchange" hidden={!active}>
    <SettingsGroup title={text("Exchange with devices", "Обмен с устройствами")}>
    {#if current.held}
      <div class="setting-row wide"><span>{text("Exchange on pause", "Обмен на паузе")}<small>{text("The library was restored from a file only on this device, so nothing goes to other devices and nothing comes from them.", "Библиотека восстановлена из файла только на этом устройстве, поэтому ничего не уходит на другие устройства и не приходит с них.")}</small></span><BusyButton busy={busy || current.running} label={text("Exchange in progress…", "Идёт обмен…")}><UiButton size="medium" tone="primary" label={text("Resume the exchange with other devices", "Возобновить обмен с другими устройствами")} text={text("Resume", "Возобновить")} path={iconPaths.play} disabled={busy || current.running} onclick={() => action({ type: "resume" })} /></BusyButton></div>
    {:else}
    <div class="setting-row wide"><span>{text("Sync now", "Обменяться сейчас")}</span><BusyButton busy={busy || current.running} label={text("Exchange in progress…", "Идёт обмен…")}><UiButton size="medium" label={text("Exchange with other devices now", "Обменяться с другими устройствами сейчас")} text={text("Sync now", "Обменяться сейчас")} path={iconPaths.refresh} disabled={busy || current.running || current.status !== "open" && current.status !== "unavailable"} onclick={sync} /></BusyButton></div>
    {/if}
    <small class="status" role="status" title={status}>{status}</small>
    <div class="setting-row"><span>{text("Name of this device", "Имя этого устройства")}</span><UiTextInput maxlength={40} spellcheck="false" autocomplete="off" aria-label={text("Name of this device", "Имя этого устройства")} placeholder={Capacitor.getPlatform() === "android" ? "phone" : "home-pc"} bind:value={device} onchange={saveSettings} /></div>
    <div class="setting-row"><span>{text("Exchange every (0 = by button)", "Обмен каждые (0 = кнопкой)")}</span><UiNumberStepper label={text("Minutes between exchanges", "Минут между обменами")} min={0} max={10080} step={15} value={minutes} suffix={text("min", "мин")} field={{ required: true, onchange: event => { if (event.currentTarget.validity.valid) { minutes = event.currentTarget.valueAsNumber; saveSettings(); } } }} /></div>
    {#if current.status === "signed-out"}<div class="setting-row wide"><span>{text("Server password", "Пароль сервера")}</span><div class="actions"><UiButton size="medium" tone="primary" label={text("Type the password of the WebDAV server", "Ввести пароль сервера WebDAV")} text={text("Type…", "Ввести…")} onclick={onsignin} /></div></div>
    {:else if current.status === "open"}<div class="setting-row natural"><span>{text("Encrypt the library file", "Шифровать файл библиотеки")}</span><UiSwitch text="" label={text("Encrypt the library of this device in the folder", "Шифровать библиотеку этого устройства в папке")} checked={current.encrypt} disabled={busy} onchange={setEncryption} /></div>{/if}
    {#if current.status === "open" && (current.encrypt || needsKey || current.key !== "new")}<div class="setting-row wide"><span>{text("Folder password", "Пароль папки")}</span><div class="actions">
      {#if current.key === "new"}<UiButton size="medium" tone="primary" label={text("Set the folder password", "Задать пароль папки")} text={text("Set…", "Задать…")} onclick={() => { dialog = "set"; }} />
      {:else if current.key === "locked"}<UiButton size="medium" tone="primary" label={text("Type the folder password", "Ввести пароль папки")} text={text("Type…", "Ввести…")} onclick={() => { dialog = "unlock"; }} />
      {:else if current.key === "open"}<UiButton size="medium" label={text("Change the folder password", "Сменить пароль папки")} text={text("Change…", "Сменить…")} onclick={() => { dialog = "change"; }} /><UiButton size="medium" label={text("Set a new password with the recovery key", "Задать новый пароль по ключу восстановления")} text={text("Recovery key…", "Ключ восстановления…")} onclick={() => { dialog = "recover"; }} />{/if}
    </div></div>{/if}
    {#if current.status === "open" && current.key === "open" && current.rememberSupported}<div class="setting-row natural"><span>{text("Remember on this device", "Запомнить на этом устройстве")}</span><UiSwitch text="" label={text("Remember on this device", "Запомнить на этом устройстве")} checked={current.remembered} disabled={busy} onchange={value => { if (value) dialog = "remember"; else void action({ type: "remember", value: false, password: "" }); }} /></div>{/if}
    </SettingsGroup>
    {#if current.status === "open"}<MediaCopySettings {active} media={current.media} {russian} {send} />{/if}
    <ErrorNotice message={stopped} />
    <ErrorNotice message={current.problems.map(item => encryptionMessage(item, russian)).join("\n")} />
    <ErrorNotice message={failure} />
  </div>
  {#if dialog}<PasswordDialog mode={dialog} {titles} {details} {russian} remember={current.remember} rememberSupported={current.rememberSupported} {submit} ondone={() => { closeDialog(); void refresh(); }} onclose={closeDialog} />{/if}
{/if}

<style>
  .exchange { display: grid; gap: var(--app-space-3); min-width: 0; }
  .exchange[hidden] { display: none; }
  .actions { display: flex; align-items: center; justify-content: flex-end; flex-wrap: wrap; gap: var(--app-space-1) var(--app-space-2); }
  /* A long label wraps inside the button at a large interface scale. */
  .exchange :global(.busy-button .ui-button) { min-height: 26px; height: auto; white-space: normal; }
  .status { display: block; min-height: 16px; color: var(--karatala-color-muted); font-size: var(--ui-font-small); line-height: 16px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
</style>
