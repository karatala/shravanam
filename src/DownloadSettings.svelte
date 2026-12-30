<script lang="ts">
  import { untrack } from "svelte";
  import UiHelp from "@karatala/ui-rachana/UiHelp.svelte";
  import UiNumberStepper from "@karatala/ui-rachana/UiNumberStepper.svelte";
  import UiSwitch from "@karatala/ui-rachana/UiSwitch.svelte";
  import ErrorNotice from "./ErrorNotice.svelte";
  import SettingsGroup from "./SettingsGroup.svelte";
  import { androidPlayer } from "./android-player";
  import { backgroundFailure, backgroundWork, backgroundWorkAvailable } from "./background-client";
  import { validTransferLimits, type TransferLimits } from "./transfer-queue";

  /** Settings Storage on Android: the automatic audio copy and the limits of the download queue. The Downloads page shows only the queue itself. */
  let { active = false, russian }: { active?: boolean; russian: boolean } = $props();
  const text = (english: string, translation: string) => russian ? translation : english;
  const gib = 1024 ** 3, mib = 1024 ** 2;
  let autoAudio = $state<boolean>(), limits = $state.raw<TransferLimits | null>(null), busy = $state(false), failure = $state(""), retry = $state<() => Promise<void>>();
  async function read() {
    try {
      const downloads = await androidPlayer.getDownloads();
      autoAudio = downloads.managementSupported ? downloads.autoAudio ?? false : undefined;
      limits = await backgroundWorkAvailable() ? (await backgroundWork.state()).queue.limits : null;
    } catch (error) { failure = backgroundFailure(error, russian); retry = read; }
  }
  $effect(() => { if (active) untrack(() => void read()); });
  async function save(work: () => Promise<void>) {
    if (busy) return;
    busy = true; failure = "";
    try { await work(); }
    catch (error) { failure = backgroundFailure(error, russian); retry = () => save(work); await read(); }
    finally { busy = false; }
  }
  const saveAudio = (value: boolean) => save(async () => { autoAudio = (await androidPlayer.downloadCommand({ command: { type: "auto-audio", value } })).autoAudio ?? false; });
  function saveLimits(next: TransferLimits) { if (validTransferLimits(next)) void save(async () => { limits = (await backgroundWork.command({ type: "queue", command: { type: "configure", limits: next } })).queue.limits; }); }
  const field = (change: (value: number) => TransferLimits) => ({ required: true, onchange: (event: Event & { currentTarget: HTMLInputElement }) => { if (event.currentTarget.reportValidity()) saveLimits(change(event.currentTarget.valueAsNumber)); } });
</script>

{#if autoAudio !== undefined || limits}
  <SettingsGroup title={text("Downloads", "Загрузки")}>
    {#snippet help()}<UiHelp label={text("Downloads help", "Справка о загрузках")} sections={[{ title: text("Limits", "Ограничения"), text: text("Zero means unlimited. Limits pause transfers and never delete your files. Manual jobs run before automatic jobs. Android may delay background work. Permission errors require your action; temporary failures have bounded retries. Traffic counts new payload bytes; your external folder-sync app has its own limits.", "Ноль означает без ограничений. Лимиты приостанавливают передачи и не удаляют файлы. Ручные задания идут раньше автоматических. Android может отложить фоновую работу. Ошибки доступа требуют вашего действия; временные сбои повторяются ограниченное число раз. Трафик учитывает новые переданные данные; у внешнего синхронизатора свои ограничения.") }]} />{/snippet}
    {#if autoAudio !== undefined}<div class="setting-row natural"><span>{text("Save opened audio", "Сохранять аудио")}<small>{text("Audio of opened links is kept in the cache for fast seeking", "Звук открытых ссылок остаётся в кэше для быстрой перемотки")}</small></span><UiSwitch text="" label={text("Save opened audio", "Сохранять аудио")} checked={autoAudio} disabled={busy} onchange={saveAudio} /></div>{/if}
    {#if limits}
      <div class="setting-row natural"><span>{text("Wi-Fi only", "Только Wi-Fi")}</span><UiSwitch text="" label={text("Wi-Fi only", "Только Wi-Fi")} checked={limits.wifiOnly} disabled={busy} onchange={(checked: boolean) => saveLimits({ ...limits!, wifiOnly: checked })} /></div>
      {#if !limits.wifiOnly}<div class="setting-row natural"><span>{text("Automatic downloads on Wi-Fi only", "Автозагрузки только по Wi-Fi")}<small>{text("Downloads that you start yourself use any network", "Загрузки, которые вы запускаете сами, идут по любой сети")}</small></span><UiSwitch text="" label={text("Automatic downloads on Wi-Fi only", "Автозагрузки только по Wi-Fi")} checked={limits.autoWifiOnly} disabled={busy} onchange={(checked: boolean) => saveLimits({ ...limits!, autoWifiOnly: checked })} /></div>{/if}
      <div class="setting-row"><span>{text("Offline storage", "Офлайн на устройстве")}<small>{text("0: no limit", "0: без ограничения")}</small></span><UiNumberStepper label={text("Offline storage limit, GiB", "Лимит офлайн-файлов, ГиБ")} min={0} max={1024} step={1} value={limits.storageBytes / gib} suffix={text("GiB", "ГиБ")} field={field(value => ({ ...limits!, storageBytes: Math.round(value * gib) }))} /></div>
      <div class="setting-row"><span>{text("Per file", "На файл")}</span><UiNumberStepper label={text("File size limit, GiB", "Лимит файла, ГиБ")} min={0.1} max={20} step={0.1} value={Number((limits.maxJobBytes / gib).toFixed(1))} suffix={text("GiB", "ГиБ")} field={field(value => ({ ...limits!, maxJobBytes: Math.round(value * gib) }))} /></div>
      <div class="setting-row"><span>{text("Metered network per day", "Платная сеть в день")}<small>{text("0: no limit", "0: без ограничения")}</small></span><UiNumberStepper label={text("Daily metered traffic, MiB", "Дневной трафик платной сети, МиБ")} min={0} max={1048576} step={100} value={limits.meteredBudgetBytes / mib} suffix={text("MiB", "МиБ")} field={field(value => ({ ...limits!, meteredBudgetBytes: Math.round(value * mib) }))} /></div>
      <div class="setting-row"><span>{text("Automatic retries", "Автоматические повторы")}</span><UiNumberStepper label={text("Automatic retries", "Автоматические повторы")} min={0} max={8} step={1} value={limits.maxRetries} field={field(value => ({ ...limits!, maxRetries: value }))} /></div>
    {/if}
  </SettingsGroup>
{/if}
<ErrorNotice message={failure} action={retry ? { label: text("Retry", "Повторить"), run: retry } : undefined} />
