<script lang="ts">
  import { onMount } from "svelte";
  import { formatBytes } from "@karatala/karatala-ts/format";
  import UiButton from "@karatala/ui/UiButton.svelte";
  import UiSelect from "@karatala/ui-rachana/UiSelect.svelte";
  import ErrorNotice from "./ErrorNotice.svelte";
  import SegmentedControl from "./SegmentedControl.svelte";
  import { iconPaths } from "./icon-paths";
  import { libraryFailure } from "./library-client";
  import type { ExchangeCommand, MediaCopies } from "./library-exchange";

  /** Settings Data: encrypted copies of audio and video in the library folder of a desktop library. */
  let { active, media, russian, send }: { active: boolean; media: MediaCopies; russian: boolean; send: (command: ExchangeCommand) => Promise<unknown> } = $props();
  const text = (english: string, translation: string) => russian ? translation : english;
  let selected = $state(""), failure = $state("");
  const chosen = $derived(media.available.some(item => item.mediaId === selected) ? selected : "");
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
  const progress = $derived(media.job ? `${media.job.direction === "copy" ? text("Copying", "Копируется") : text("Reading the copy", "Берётся копия")}: ${media.job.title} · ${media.job.total ? Math.min(100, Math.floor(media.job.bytes / media.job.total * 100)) : 0}%` : text(`Copies in the folder: ${media.copies.length}`, `Копий в папке: ${media.copies.length}`));
</script>

<div class="setting-row wide"><span>{text("Audio and video copies", "Копии аудио и видео")}</span><SegmentedControl label={text("Copying of audio and video to the folder", "Копирование аудио и видео в папку")} value={media.auto ? "auto" : "manual"} options={[{ value: "manual", label: text("Manual", "Вручную") }, { value: "auto", label: text("Auto", "Авто") }]} onchange={value => run({ type: "media-mode", auto: value === "auto" })} /></div>
<div class="line"><div class="choice"><UiSelect label={text("Recording to copy", "Запись для копирования")} value={chosen} onchange={event => { selected = event.currentTarget.value; }}><option value="">{text("Choose a recording", "Выберите запись")}</option>{#each media.available as item (item.mediaId)}<option value={item.mediaId}>{item.title} · {formatBytes(item.size)}</option>{/each}</UiSelect></div><UiButton variant="icon" path={iconPaths.upload} label={text("Copy to the folder", "Скопировать в папку")} disabled={!chosen || Boolean(media.job)} onclick={() => run({ type: "copy-media", mediaId: chosen })} /></div>
<div class="line"><small class="progress" role="status" title={progress}>{progress}</small><UiButton variant="icon" path={iconPaths.close} label={text("Cancel the copy", "Отменить копирование")} disabled={!media.job} onclick={() => run({ type: "cancel-media" })} /></div>
{#each media.copies.filter(item => !item.here) as item (item.name)}
  <div class="line"><span class="title" title={item.title}>{item.title}</span><small>{formatBytes(item.size)}</small><UiButton variant="icon" path={iconPaths.download} label={text(`Use the copy of ${item.title} on this device`, `Взять копию ${item.title} на это устройство`)} disabled={Boolean(media.job)} onclick={() => run({ type: "restore-media", name: item.name })} /></div>
{/each}
<ErrorNotice message={media.problem ? side(media.problem) : ""} />
<ErrorNotice message={failure} />

<style>
  .line { display: flex; align-items: center; gap: 6px; min-width: 0; min-height: 34px; }
  .choice, .title, .progress { flex: 1; min-width: 0; }
  .title, .progress { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  small { color: var(--karatala-color-muted); font-size: var(--ui-font-small); }
</style>
