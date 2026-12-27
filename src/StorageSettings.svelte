<script lang="ts">
  import ConfirmButton from "./ConfirmButton.svelte";
  import UiHelp from "@karatala/ui-rachana/UiHelp.svelte";
  import UiNumberStepper from "@karatala/ui-rachana/UiNumberStepper.svelte";
  import SettingsGroup from "./SettingsGroup.svelte";
  import { iconPaths } from "./icon-paths";
  import type { PlaybackCommand, PlaybackState } from "./playback";
  import { formatMegabytes } from "./recording-card";
  import { maxKeepDays } from "./storage-policy";
  import UiSelect from "@karatala/ui-rachana/UiSelect.svelte";
  import { validCoverQuality } from "./youtube-library";

  /** Settings Storage: what the application deletes by itself, and when. */
  let { playback, russian, command }: { playback: PlaybackState; russian: boolean; command: (command: PlaybackCommand) => unknown } = $props();
  const text = (english: string, translation: string) => russian ? translation : english;
  const saved = (event: Event & { currentTarget: HTMLInputElement }, next: (value: number) => PlaybackCommand) => { if (event.currentTarget.reportValidity()) void command(next(Number(event.currentTarget.value))); };
  const cache = $derived(playback.streamCache);
</script>

{#if cache}
  <SettingsGroup title={text("Cache", "Кэш")}>
    {#snippet help()}<UiHelp label={text("Cache help", "Справка о кэше")} sections={[{ title: text("Cache", "Кэш"), text: text("Audio that you listened to online stays on this device for a time, so a replay does not transfer it again. The application deletes it without asking: first the files that you did not use for a long time, then the oldest ones over the size limit. Download a recording to keep it. Size 0 turns the cache off. 0 days: no limit of time.", "Звук, который вы слушали онлайн, на время остаётся на устройстве, чтобы не скачивать его снова. Приложение удаляет его само, без вопроса: сначала то, что вы давно не слушали, потом самое старое сверх размера. Чтобы запись осталась, скачайте её. Размер 0 выключает кэш. 0 дней: без ограничения по времени.") }]} />{/snippet}
    <div class="setting-row"><span>{text("Cache size", "Размер кэша")}<small>{text("Used", "Занято")} {formatMegabytes(cache.usedBytes, russian)}</small></span><UiNumberStepper label={text("Cache size, GiB", "Размер кэша, ГиБ")} value={Math.round(cache.limitBytes / 1024 ** 3)} min={0} max={256} step={1} suffix={text("GiB", "ГиБ")} field={{ required: true, onchange: event => saved(event, value => ({ type: "stream-cache", value: value * 1024 ** 3 })) }} /></div>
    {#if cache.keepDays !== undefined}
      <div class="setting-row"><span>{text("Delete unused cache after", "Удалять старый кэш через")}</span><UiNumberStepper label={text("Days without use before the cache is deleted, 0 is never", "Дней без использования до удаления кэша, 0 - никогда")} value={cache.keepDays} min={0} max={maxKeepDays} step={1} suffix={text("days", "дн.")} field={{ required: true, onchange: event => saved(event, value => ({ type: "cache-days", value })) }} /></div>
      <div class="setting-row wide"><span>{text("Cached audio", "Звук в кэше")}</span><ConfirmButton path={iconPaths.delete} text={text("Clear cache", "Очистить кэш")} label={text("Clear cache", "Очистить кэш")} disabled={!cache.usedBytes} message={text(`Delete all cached audio (${formatMegabytes(cache.usedBytes, false)})? Downloaded recordings stay. A replay transfers the audio again.`, `Удалить весь звук из кэша (${formatMegabytes(cache.usedBytes, true)})? Скачанные записи останутся. При повторном прослушивании звук скачается снова.`)} confirm={text("Clear", "Очистить")} run={() => command({ type: "clear-cache" })} /></div>
    {/if}
  </SettingsGroup>
{/if}
{#if playback.trashDays !== undefined}
  <SettingsGroup title={text("Trash", "Корзина")}>
    {#snippet help()}<UiHelp label={text("Trash help", "Справка о корзине")} sections={[{ title: text("Trash", "Корзина"), text: text("Recordings and downloaded files stay in Trash until you delete them there. With a number of days here, the application deletes them by itself after this time. 0 days: never. Your own files, which you opened from a folder, are never deleted.", "Записи и скачанные файлы лежат в корзине, пока вы не удалите их там. Если указать число дней, приложение само удалит их по истечении срока. 0 дней: никогда. Ваши собственные файлы, открытые из папки, не удаляются никогда.") }]} />{/snippet}
    <div class="setting-row"><span>{text("Delete from Trash after", "Удалять из корзины через")}<small>{text("0 days: never", "0 дней: никогда")}</small></span><UiNumberStepper label={text("Days in Trash before a permanent deletion, 0 is never", "Дней в корзине до удаления навсегда, 0 - никогда")} value={playback.trashDays} min={0} max={maxKeepDays} step={1} suffix={text("days", "дн.")} field={{ required: true, onchange: event => saved(event, value => ({ type: "trash-days", value })) }} /></div>
  </SettingsGroup>
{/if}
{#if playback.coverQuality !== undefined}
  <SettingsGroup title={text("Covers", "Обложки")}>
    <div class="setting-row"><span>{text("Cover quality", "Качество обложек")}<small>{text("Player cover; a large one is kept only on this device", "Обложка в плеере; большая хранится только на этом устройстве")}</small></span><UiSelect label={text("Cover quality", "Качество обложек")} value={playback.coverQuality} onchange={event => { const value = event.currentTarget.value; if (validCoverQuality(value)) void command({ type: "cover-quality", value }); }}><option value="normal">{text("Normal (320 px)", "Обычное (320 px)")}</option><option value="720">720p</option><option value="max">{text("Maximum", "Максимальное")}</option></UiSelect></div>
    {#if playback.cardCoverQuality !== undefined}<div class="setting-row"><span>{text("Card covers", "Обложки карточек")}<small>{text("For new recordings; they go to other devices with the library", "Для новых записей; переходят на другие устройства вместе с библиотекой")}</small></span><UiSelect label={text("Card covers", "Обложки карточек")} value={playback.cardCoverQuality} onchange={event => { const value = event.currentTarget.value; if (validCoverQuality(value)) void command({ type: "card-cover-quality", value }); }}><option value="normal">{text("Normal (320 px)", "Обычное (320 px)")}</option><option value="720">720p</option></UiSelect></div>{/if}
  </SettingsGroup>
{/if}
