<script lang="ts">
  import TransferQueuePanel from "./TransferQueuePanel.svelte";
  import DownloadGroupHead from "./DownloadGroupHead.svelte";
  import RecordingCard from "./RecordingCard.svelte";
  import { iconPaths } from "./icon-paths";
  import { createTransferQueue, reduceTransferQueue, type TransferQueue, type TransferQueueCommand } from "./transfer-queue";
  import type { LibraryView, RecordingCardData } from "./recording-card";

  /** The Downloads page of the gallery: the real queue panel with a fake queue (one download runs, three wait) and downloaded cards; empty shows the page without downloads. Commands change only this sample. */
  let { russian = false, view = "compact", empty = false, cover = (label: string) => label }: { russian?: boolean; view?: LibraryView; empty?: boolean; cover?: (label: string) => string } = $props();
  const text = (english: string, translation: string) => russian ? translation : english;
  const conditions = { now: Date.now(), connected: true, wifi: true, metered: false, storedBytes: 0, freeBytes: 8_000_000_000 };
  const titles = new Map<string, string>();
  // svelte-ignore state_referenced_locally
  function build(): TransferQueue {
    let queue = createTransferQueue();
    if (empty) return queue;
    const names = ["Лекция о терпении", "Лекция о вере", "Лекция о мире", "Лекция о долге"];
    names.forEach((name, idx) => {
      const url = `https://www.youtube.com/watch?v=galleryVid${idx}`;
      queue = reduceTransferQueue(queue, { type: "enqueue", request: { type: "download", url, audioOnly: idx !== 1, quality: 720 }, origin: "manual", total: 40_000_000 }, conditions);
      titles.set(url, name);
    });
    const [first, , , last] = queue.jobs;
    queue = reduceTransferQueue(queue, { type: "start", id: first.id }, conditions);
    queue = reduceTransferQueue(queue, { type: "progress", id: first.id, generation: queue.jobs[0].generation, bytes: 15_000_000, total: 40_000_000 }, conditions);
    return reduceTransferQueue(queue, { type: "pause", id: last.id }, conditions);
  }
  let queue = $state.raw(build());
  let lastCommand = $state("");
  // svelte-ignore state_referenced_locally
  const downloaded: RecordingCardData[] = empty ? [] : [
    { mediaId: "gallery-dl-1", title: "Лекция о знании", cover: cover("1"), listenedSeconds: 0, duration: 2400, resources: [], size: 41_200_000 },
    { mediaId: "gallery-dl-2", title: "Лекция о покое", cover: cover("2"), listenedSeconds: 600, position: 600, duration: 1800, resources: [], size: 28_700_000 },
  ];
  async function command(next: TransferQueueCommand) { queue = reduceTransferQueue(queue, next, conditions); lastCommand = next.type === "batch" ? `batch: ${next.commands.map(item => item.type).join(", ")}` : next.type; return true; }
</script>

<div class="downloads-sample">
  <TransferQueuePanel {queue} {russian} cardView={view} oncommand={command} titleFor={job => job.request.type === "download" ? titles.get(job.request.url) ?? "" : ""} />
  {#if downloaded.length}
    <DownloadGroupHead caption={text("Downloaded", "Загружено")} count={downloaded.length} />
    {#each downloaded as data (data.mediaId)}<div class="card"><RecordingCard {data} {view} {russian} primary={{ label: text("Play", "Воспроизвести"), path: iconPaths.play, run: () => { lastCommand = `play ${data.title}`; } }} /></div>{/each}
  {:else}<p class="empty">{text("No downloads", "Загрузок пока нет")}</p>{/if}
  <p class="status" role="status">{lastCommand ? text("Command: ", "Команда: ") + lastCommand : ""}</p>
</div>

<style>
  .downloads-sample { min-width: 0; }
  .card { margin: var(--app-space-2) 0; }
  .empty { margin: var(--app-space-2) 0; font-size: var(--ui-font-normal); color: var(--karatala-color-text); }
  .status { min-height: 1.4em; margin: 0; font-size: var(--ui-font-small); color: var(--karatala-color-muted); }
</style>
