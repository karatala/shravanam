<script lang="ts">
  import { onMount } from "svelte";
  import { formatBytes } from "@karatala/karatala-ts/format";
  import UiButton from "@karatala/ui/UiButton.svelte";
  import UiSelect from "@karatala/ui-rachana/UiSelect.svelte";
  import UiModalDialog from "@karatala/ui-rachana/UiModalDialog.svelte";
  import ErrorNotice from "./ErrorNotice.svelte";
  import SegmentedControl from "./SegmentedControl.svelte";
  import SettingsGroup from "./SettingsGroup.svelte";
  import { iconPaths } from "./icon-paths";
  import { libraryFailure } from "./library-client";
  import type { ExchangeCommand, MediaCopies } from "./library-exchange";

  /** Settings, Library and sync: copies of audio and video in the library folder. */
  let { active, media, russian, send }: { active: boolean; media: MediaCopies; russian: boolean; send: (command: ExchangeCommand) => Promise<unknown> } = $props();
  const text = (english: string, translation: string) => russian ? translation : english;
  let selected = $state(""), failure = $state("");
  const chosen = $derived(media.available.some(item => item.mediaId === selected) ? selected : "");
  let selectedCopy = $state(""), removal = $state.raw<MediaCopies["copies"][number] | null>(null);
  const chosenCopy = $derived(media.copies.find(item => item.name === selectedCopy));
  const side = (message: string) => message.split(" / ")[russian ? 1 : 0] ?? message;
  async function run(command: ExchangeCommand) {
    failure = "";
    try { await send(command); } catch (error) { failure = side(libraryFailure(error)); }
  }
  onMount(() => { void run({ type: "media" }); });
  // A running copy shows its progress each second. The exchange settings read the state less often.
  $effect(() => {
    if (!active || !media.job) return;
    const timer = setInterval(() => { if (!document.hidden) void send({ type: "state" }).catch(() => { /* The next check tries again. */ }); }, 1000);
    return () => clearInterval(timer);
  });
  const progress = $derived(media.job ? `${media.job.direction === "copy" ? text("Copying", "Копируется") : media.job.direction === "convert" ? text("Removing the old encryption", "Снимается старое шифрование") : text("Reading the copy", "Берётся копия")}: ${media.job.title} · ${media.job.total ? Math.min(100, Math.floor(media.job.bytes / media.job.total * 100)) : 0}%` : text(`Copies in the folder: ${media.copies.length}`, `Копий в папке: ${media.copies.length}`));
</script>

<SettingsGroup title={text("Audio and video copies", "Копии аудио и видео")}>
<div class="setting-row wide"><span>{text("Copy to the folder", "Копировать в папку")}</span><SegmentedControl label={text("Copying of audio and video to the folder", "Копирование аудио и видео в папку")} value={media.auto ? "auto" : "manual"} options={[{ value: "manual", label: text("Manual", "Вручную") }, { value: "auto", label: text("Auto", "Авто") }]} onchange={value => run({ type: "media-mode", auto: value === "auto" })} /></div>
<div class="line"><div class="choice"><UiSelect label={text("Recording to copy", "Запись для копирования")} value={chosen} onchange={event => { selected = event.currentTarget.value; }}><option value="">{text("Choose a recording", "Выберите запись")}</option>{#each media.available as item (item.mediaId)}<option value={item.mediaId}>{item.title} · {formatBytes(item.size)}</option>{/each}</UiSelect></div><UiButton size="medium" variant="icon" path={iconPaths.upload} label={text("Copy to the folder", "Скопировать в папку")} disabled={!chosen || Boolean(media.job)} onclick={() => run({ type: "copy-media", mediaId: chosen })} /></div>
<div class="line"><small class="progress" role="status" title={progress}>{progress}</small><UiButton size="medium" variant="icon" path={iconPaths.close} label={text("Cancel the copy", "Отменить копирование")} disabled={!media.job} onclick={() => run({ type: "cancel-media" })} /></div>
{#each media.copies.filter(item => !item.here) as item (item.name)}
  <div class="line"><span class="title" title={item.title}>{item.title}</span><small>{formatBytes(item.size)}</small><UiButton size="medium" variant="icon" path={iconPaths.download} label={item.locked ? text("This copy is encrypted. Type the folder password first", "Эта копия зашифрована. Сначала введите пароль папки") : text(`Use the copy of ${item.title} on this device`, `Взять копию ${item.title} на это устройство`)} disabled={Boolean(media.job) || item.locked} onclick={() => run({ type: "restore-media", name: item.name })} /></div>
{/each}
{#if media.copies.length}<div class="line"><div class="choice"><UiSelect label={text("Copy to delete from the folder", "Копия для удаления из папки")} value={chosenCopy?.name ?? ""} onchange={event => { selectedCopy = event.currentTarget.value; }}><option value="">{text("Choose a copy to delete", "Выберите копию для удаления")}</option>{#each media.copies as item (item.name)}<option value={item.name}>{item.title} · {formatBytes(item.size)}</option>{/each}</UiSelect></div><UiButton size="medium" variant="icon" path={iconPaths.delete} label={text("Delete the copy from the folder", "Удалить копию из папки")} disabled={!chosenCopy || Boolean(media.job)} onclick={() => { removal = chosenCopy ?? null; }} /></div>{/if}
</SettingsGroup>
{#if removal}
  <UiModalDialog title={text("Delete the copy", "Удалить копию")} layoutKey="remove-media-copy" onclose={() => { removal = null; }}>
    <p>{text(`Delete the copy of “${removal.title}” from the library folder? It is deleted for all your devices and does not go to Trash. The recording and the files on your devices stay.`, `Удалить копию «${removal.title}» из папки библиотеки? Она удалится для всех ваших устройств, без корзины. Запись и файлы на самих устройствах останутся.`)}</p>
    {#if media.auto}<p>{text("Auto is on, so a device that has this file copies it to the folder again. Choose Manual to prevent this.", "Включено «Авто», поэтому устройство с этим файлом снова скопирует его в папку. Чтобы этого не было, выберите «Вручную».")}</p>{/if}
    {#snippet actions()}
      <UiButton size="medium" label={text("Cancel", "Отмена")} text={text("Cancel", "Отмена")} onclick={() => { removal = null; }} />
      <UiButton size="medium" label={text("Delete copy", "Удалить копию")} text={text("Delete copy", "Удалить копию")} path={iconPaths.delete} tone="danger" onclick={() => { const { name } = removal!; removal = null; void run({ type: "remove-media", name }); }} />
    {/snippet}
  </UiModalDialog>
{/if}
<ErrorNotice message={media.problem ? side(media.problem) : ""} />
<ErrorNotice message={failure} />

<style>
  .line { display: flex; align-items: center; gap: var(--app-space-2); min-width: 0; min-height: var(--karatala-row-single); }
  .choice, .title, .progress { flex: 1; min-width: 0; }
  .title, .progress { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  small { color: var(--karatala-color-muted); font-size: var(--ui-font-small); }
</style>
