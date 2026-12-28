<script lang="ts">
  import type { LibraryView } from "./recording-card";
  import { onDestroy } from "svelte";
  import UiButton from "@karatala/ui/UiButton.svelte";
  import UiCheckboxButton from "@karatala/ui-rachana/UiCheckboxButton.svelte";
  import UiNumberStepper from "@karatala/ui-rachana/UiNumberStepper.svelte";
  import UiHelp from "@karatala/ui-rachana/UiHelp.svelte";
  import UiModalDialog from "@karatala/ui-rachana/UiModalDialog.svelte";
  import ErrorNotice from "./ErrorNotice.svelte";
  import InlineSpinner from "./InlineSpinner.svelte";
  import RecordingCard from "./RecordingCard.svelte";
  import DownloadGroupCard from "./DownloadGroupCard.svelte";
  import DownloadQueueSheet from "./DownloadQueueSheet.svelte";
  import DownloadGroupHead from "./DownloadGroupHead.svelte";
  import UiMiniPopup from "@karatala/ui-rachana/UiMiniPopup.svelte";
  import type { Snippet } from "svelte";
  import { downloadWork, groupDownloadRows, isDownloadGroup, mediaByAddress, type DownloadGroup, type DownloadMember } from "./download-groups";
  import { libraryPlaylistIndex } from "./library-playlists";
  import { recordingCards, recordingCardData, type RecordingCardAction } from "./recording-card";
  import { downloadTransfer } from "./recording-transfer";
  import { iconPaths } from "./icon-paths";
  import { EditorAutosave } from "./editor-autosave";
  import { registerApplicationWriter } from "./application-writes";
  import { backgroundFailure } from "./background-client";
  import { validTransferLimits, type TransferQueue, type TransferUserCommand, type TransferJob, type TransferLimits } from "./transfer-queue";
  import type { Library } from "./data/model";

  let { queue, oncommand, russian = false, library = null, titleFor, issueFor, disabled = false, query = "", cardView = "compact", onread, onedit, onshare, savedIds, savedMembers, percentFor, onopenplaylist }: { /** Recordings with a finished download, so a playlist card counts them. */ savedIds?: ReadonlySet<string>; savedMembers?: Snippet<[string]>; percentFor?: (job: TransferJob) => number | undefined; onopenplaylist?: (playlistId: string) => unknown; cardView?: LibraryView; onread?: (mediaId:string,recordId?:string) => unknown; onedit?: (mediaId:string) => unknown; onshare?: (mediaId:string) => unknown; query?: string; queue: TransferQueue; oncommand: (command: TransferUserCommand) => Promise<unknown>; russian?: boolean; library?: Library | null; titleFor?: (job: TransferJob) => string; issueFor?: (job: TransferJob) => string; disabled?: boolean } = $props();
  const text = (english: string, translation: string) => russian ? translation : english;
  const gib = 1024 ** 3;
  const cards = $derived(recordingCards(library));
  let failureRetry = $state<() => Promise<void>>();
  let busy = $state(false), failure = $state(""), settingsOpen = $state(false), limitDraft = $state<TransferLimits | null>(null), saving = $state(false), saveFailed = $state(false), shown = $state(20);
  const pendingJobs = $derived(queue.jobs.filter(job => job.status !== "ready" && (!query.trim() || title(job).toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()))).sort((first, second) => Number(second.status === "running") - Number(first.status === "running") || Number(first.origin === "auto") - Number(second.origin === "auto")));
  const mediaFor = $derived(mediaByAddress(cards));
  const memberships = $derived(library ? libraryPlaylistIndex(library).memberships : undefined);
  /** A search shows separate recordings; without it all downloads of one playlist are one card. */
  const entries = $derived(query.trim() ? pendingJobs : groupDownloadRows(pendingJobs, memberships, job => job.request.type === "download" ? mediaFor(job.request.url) : undefined));
  /** The Downloads page shows two groups (owner request of 2026-12-28): what transfers now, and what waits, is paused or failed. A playlist card goes to the first group while one of its downloads runs. */
  const runningEntry = (entry: (typeof entries)[number]) => isDownloadGroup(entry) ? entry.rows.some(job => job.status === "running") : entry.status === "running";
  const runningEntries = $derived(entries.filter(runningEntry));
  const waitingEntries = $derived(entries.filter(entry => !runningEntry(entry)));
  const waitingJobs = $derived(pendingJobs.filter(job => job.status !== "running"));
  let clearOpen = $state(false);
  const jobPercent = (job: TransferJob) => percentFor?.(job) ?? (job.total > 0 ? job.bytes / job.total * 100 : undefined);
  function groupParts(group: DownloadGroup<TransferJob>): DownloadMember[] {
    const unfinished = new Set(group.rows.map(job => job.request.type === "download" ? mediaFor(job.request.url) : undefined));
    return [...group.playlist.mediaIds.filter(mediaId => savedIds?.has(mediaId) && !unfinished.has(mediaId)).map((): DownloadMember => ({ work: "ready" })), ...group.rows.map(job => ({ work: downloadWork(heldByQueue(job) ? "paused" : job.status), percent: jobPercent(job) }))];
  }
  const movable = $derived(queue.jobs.filter(job => ["queued", "waiting", "paused"].includes(job.status)));
  const ordered = $derived([...queue.jobs.filter(job => job.status === "running"), ...movable.filter(job => job.origin === "manual"), ...movable.filter(job => job.origin === "auto")]);
  let orderOpen = $state(false);
  type JobCommand = Extract<TransferUserCommand, { type: "batch" }>["commands"][number];
  function batch(commands: JobCommand[]) { return commands.length ? action({ type: "batch", commands }) : Promise.resolve(true); }
  /** A waiting job leaves the queue at once. The running one stops first and stays as cancelled, so it can be retried. */
  function cancelJobs(jobs: TransferJob[]) {
    return batch(jobs.flatMap((job): JobCommand[] => job.status === "running" ? [{ type: "cancel", id: job.id }] : [...(["cancelled", "ready"].includes(job.status) ? [] : [{ type: "cancel" as const, id: job.id }]), { type: "remove", id: job.id }]));
  }
  function groupActions(group: DownloadGroup<TransferJob>): RecordingCardAction[] {
    const ids = new Set(group.rows.map(job => job.id)), moving = group.rows.filter(job => ["queued", "waiting", "paused"].includes(job.status));
    const others = ordered.filter(job => job.status !== "running" && !ids.has(job.id));
    const move = (beforeId: string | null) => batch(moving.map(job => ({ type: "move", id: job.id, beforeId })));
    return [
      ...(onopenplaylist ? [{ label: text("Open playlist", "Открыть плейлист"), path: iconPaths.playlist, run: () => onopenplaylist!(group.playlist.id) }] : []),
      ...(moving.length && others.length ? [
        { label: text("Download first", "Скачать первым"), path: iconPaths.arrowUp, disabled: disabled || busy, run: () => move(others[0].id) },
        { label: text("Download last", "Скачать последним"), path: iconPaths.arrowDown, disabled: disabled || busy, run: () => move(null) }] : []),
      { label: text("Cancel playlist download", "Отменить загрузку плейлиста"), path: iconPaths.close, disabled: disabled || busy, run: () => cancelJobs(group.rows) },
    ];
  }
  const pauseGroup = (group: DownloadGroup<TransferJob>) => batch(group.rows.filter(job => ["queued", "running", "waiting"].includes(job.status)).map(job => ({ type: "pause", id: job.id })));
  const resumeGroup = (group: DownloadGroup<TransferJob>) => batch(group.rows.flatMap((job): JobCommand[] => job.status === "paused" ? [{ type: "resume", id: job.id }] : ["failed", "interrupted", "cancelled"].includes(job.status) ? [{ type: "retry", id: job.id }] : []));
  const autosave = new EditorAutosave(state => { saving = state.pending > 0; saveFailed = !!state.error; if (state.error) { failure = backgroundFailure(state.error, russian); failureRetry = () => autosave.retry(); } else if (!state.pending) failure = ""; });
  onDestroy(registerApplicationWriter(async () => { await autosave.finish(); if (saving || busy) throw new Error(text("Finish the queue change before continuing.", "Завершите изменение очереди перед продолжением.")); }));
  onDestroy(() => { void autosave.finish(); });
  function title(job: TransferJob) {
    if (job.request.type === "folder-sync") return text("Library sync", "Синхронизация библиотеки");
    if (job.request.type === "feed") return job.request.title || text("Source update", "Обновление источника");
    const custom = titleFor?.(job); if (custom) return custom;
    if (job.request.type === "media") { const target = job.request.mediaId; const record = library?.records.find(item => item.id === target && item.kind === "media"); return record?.kind === "media" ? record.value.title : text("Media copy", "Копия медиафайла"); }
    return job.request.url;
  }
  function jobCard(job: TransferJob) { const data = recordingCardData(cards,library,job.request.type === "download" ? {url:job.request.url,title:title(job)} : job.request.type === "media" ? {mediaId:job.request.mediaId,title:title(job)} : {title:title(job)}); return {...data,video:data.video ?? (job.request.type === "download" ? !job.request.audioOnly : undefined)}; }
  /** The whole queue is paused, so this job waits for the person and not for its turn. */
  const heldByQueue = (job: TransferJob) => queue.paused && ["queued", "waiting"].includes(job.status);
  function transferPrimary(job: TransferJob): RecordingCardAction {
    if (heldByQueue(job)) return {label:text("Resume queue", "Продолжить очередь"),path:iconPaths.download,disabled:disabled || busy,run:() => action({type:"resume-all"})};
    const running = ["queued","running","waiting"].includes(job.status), command: TransferUserCommand = {type:running ? "pause" : job.status === "paused" ? "resume" : "retry",id:job.id};
    return {label:running ? text("Pause transfer", "Приостановить передачу") : job.status === "paused" ? text("Resume transfer", "Продолжить передачу") : text("Retry transfer", "Повторить передачу"),path:iconPaths[running ? "pause" : job.status === "paused" ? "download" : "refresh"],disabled:disabled || busy,run:() => action(command)};
  }
  async function recordingAction(work: () => unknown) { if (busy || disabled) return; busy = true; failure = ""; try { await work(); } catch { failure = text("Cannot open recording tools.", "Не удалось открыть инструменты записи."); failureRetry = () => recordingAction(work); } finally { busy = false; } }
  function status(job: TransferJob) {
    if (job.status === "failed") {
      const issue = issueFor?.(job);
      if (issue) return issue;
    }
    if (heldByQueue(job)) return text("Queue paused", "Очередь на паузе");
    if (job.status === "waiting" && job.reason) return ({ network: text("Waiting for network", "Ожидание сети"), wifi: text("Waiting for Wi-Fi", "Ожидание Wi-Fi"), storage: text("Storage limit", "Недостаточно места"), "job-limit": text("File size limit", "Лимит размера файла"), "metered-budget": text("Daily traffic limit", "Дневной лимит трафика"), retry: text("Retry scheduled", "Ожидание повтора"), interrupted: text("Resuming later", "Продолжится позже"), transient: text("Retry scheduled", "Ожидание повтора"), permission: text("Folder access needed", "Нужен доступ к папке"), validation: text("Source changed", "Исходный файл изменился"), permanent: text("Cannot transfer", "Передача невозможна") })[job.reason];
    return ({ queued: text("Queued", "В очереди"), running: text("Transferring", "Передача"), paused: text("Paused", "Пауза"), cancelled: text("Cancelled", "Отменено"), failed: text("Failed", "Ошибка"), interrupted: text("Interrupted", "Прервано"), ready: text("Complete", "Готово"), waiting: text("Waiting", "Ожидание") })[job.status];
  }
  async function action(command: TransferUserCommand): Promise<boolean> { if (busy || disabled) return false; busy = true; failure = ""; try { await oncommand(command); return true; } catch (error) { failure = backgroundFailure(error, russian); failureRetry = async () => { await action(command); }; return false; } finally { busy = false; } }
  function configure(next: TransferLimits) { limitDraft = next; if (!validTransferLimits(next)) return; const limits = { ...next }; failure = ""; autosave.schedule("limits", () => oncommand({ type: "configure", limits })); }
  function numberField(change: (value: number) => void) { return { required: true, oninput: (event: Event & { currentTarget: HTMLInputElement }) => { if (event.currentTarget.validity.valid) change(event.currentTarget.valueAsNumber); } }; }
  function peers(job: TransferJob) { return queue.jobs.filter(item => item.origin === job.origin && !["ready", "cancelled"].includes(item.status)); }
  function canMove(job: TransferJob, direction: -1 | 1) { const items = peers(job), index = items.findIndex(item => item.id === job.id); return direction < 0 ? index > 0 : index >= 0 && index < items.length - 1; }
  function move(job: TransferJob, direction: -1 | 1) {
    const items = peers(job), index = items.findIndex(item => item.id === job.id);
    const beforeId = direction < 0 ? items[index - 1]?.id : items[index + 2]?.id ?? null;
    if (!canMove(job, direction)) return;
    void action({ type: "move", id: job.id, beforeId: beforeId ?? null });
  }
  function transferActions(job: TransferJob): RecordingCardAction[] {
    const cancellable = ["queued", "running", "waiting"].includes(job.status);
    const actions: RecordingCardAction[] = [{
      label: cancellable ? text("Cancel transfer", "Отменить передачу") : text("Remove from queue", "Убрать из очереди"),
      path: iconPaths.close, disabled: disabled || busy,
      run: () => action({ type: cancellable ? "cancel" : "remove", id: job.id }),
    }];
    if (["queued", "waiting", "paused"].includes(job.status)) {
      actions.push(
        { label: text("Move earlier", "Раньше"), path: iconPaths.arrowUp, disabled: disabled || busy || !canMove(job, -1), run: () => move(job, -1) },
        { label: text("Move later", "Позже"), path: iconPaths.arrowDown, disabled: disabled || busy || !canMove(job, 1), run: () => move(job, 1) },
      );
    }
    return actions;
  }
</script>

{#snippet transferProgress(job: TransferJob)}<span class="progress-label" role="status">{status(job)}{job.total ? ` · ${Math.floor(job.bytes / job.total * 100)}%` : ""}{job.bytes ? ` · ${(job.bytes / 1e6).toFixed(1)} MB` : ""}</span>{/snippet}

<section class="queue" aria-label={text("Transfer queue", "Очередь передач")}>
  <div class="toolbar"><strong>{queue.paused ? text("Queue paused", "Очередь: пауза") : text("Queue", "Очередь")}</strong>{#if queue.jobs.some(job => job.status === "running")}<InlineSpinner label={text("Transferring", "Передача")} />{/if}<span class="spacer"></span>{#if ordered.length > 1}<UiButton size="medium" path={iconPaths.list} text={text("Order", "Порядок")} label={text("Change the download order", "Изменить порядок загрузок")} disabled={disabled || busy} onclick={() => { orderOpen = true; }} />{/if}{#if queue.paused}<UiButton size="medium" tone="primary" path={iconPaths.download} text={text("Resume", "Продолжить")} label={text("Resume queue", "Продолжить очередь")} disabled={disabled || busy} onclick={() => action({ type: "resume-all" })} />{:else}<UiButton size="medium" variant="icon" path={iconPaths.pause} label={text("Pause queue", "Приостановить очередь")} disabled={disabled || busy} onclick={() => action({ type: "pause-all" })} />{/if}{#if queue.jobs.some(job => ["ready", "cancelled"].includes(job.status))}<UiButton size="medium" variant="icon" path={iconPaths.check} label={text("Clear completed queue entries, keep files", "Убрать завершённые задания, сохранив файлы")} disabled={disabled || busy} onclick={() => action({ type: "clear-completed" })} />{/if}<UiButton size="medium" variant="icon" path={iconPaths.settings} label={text("Transfer limits", "Ограничения передач")} disabled={disabled || busy} onclick={() => { if (!limitDraft || !saving) limitDraft = { ...queue.limits }; settingsOpen = true; }} /></div>
  {#if runningEntries.length}<DownloadGroupHead caption={text("Downloading", "Скачивается")} count={pendingJobs.length - waitingJobs.length} />{/if}
  {#each runningEntries as entry (isDownloadGroup(entry) ? entry.key : entry.id)}{@render queueEntry(entry)}{/each}
  {#if waitingJobs.length}<DownloadGroupHead caption={text("In queue", "В очереди")} count={waitingJobs.length}>
    {#snippet actions()}<UiMiniPopup bind:open={clearOpen} label={text("Clear queue", "Очистить очередь")} width={260} align="end">
      {#snippet trigger(props)}<UiButton {...props} size="medium" variant="icon" path={iconPaths.delete} label={text("Clear queue: cancel waiting downloads, keep downloaded files", "Очистить очередь: отменить ожидающие загрузки, файлы останутся")} disabled={disabled || busy} />{/snippet}
      <p class="confirm-text">{text(`Cancel and remove the waiting downloads (${waitingJobs.length})? The current download continues. Downloaded files stay.`, `Отменить и убрать ожидающие загрузки (${waitingJobs.length})? Текущая загрузка продолжится. Скачанные файлы останутся.`)}</p>
      <div class="confirm-actions"><UiButton size="medium" label={text("Cancel", "Отмена")} text={text("Cancel", "Отмена")} onclick={() => clearOpen = false} /><UiButton size="medium" label={text("Clear", "Очистить")} text={text("Clear", "Очистить")} tone="danger" disabled={disabled || busy} onclick={() => { clearOpen = false; void cancelJobs(waitingJobs); }} /></div>
    </UiMiniPopup>{/snippet}
  </DownloadGroupHead>{/if}
  {#if waitingJobs.length && !waitingEntries.length}<p class="queue-note">{text("They wait in the playlist card above.", "Они ждут в карточке плейлиста выше.")}</p>{/if}
  {#each waitingEntries.slice(0, shown) as entry (isDownloadGroup(entry) ? entry.key : entry.id)}{@render queueEntry(entry)}{/each}
  {#if waitingEntries.length > shown}<UiButton size="medium" text={text("More", "Ещё")} label={text("More transfers", "Ещё передачи")} onclick={() => { shown += 20; }} />{/if}
  <ErrorNotice message={failure} action={failureRetry ? {label:text("Retry", "Повторить"),run:failureRetry} : undefined} />
</section>

{#if orderOpen}
  <DownloadQueueSheet ids={ordered.map(job => job.id)} activeId={ordered[0]?.status === "running" ? ordered[0].id : undefined} {russian} disabled={disabled || busy}
    describe={id => { const job = queue.jobs.find(item => item.id === id); return job ? jobCard(job) : { title: "", listenedSeconds: 0, resources: [] }; }}
    onmove={(id, beforeId) => action({ type: "move", id, beforeId })} oncancel={ids => cancelJobs(queue.jobs.filter(job => ids.includes(job.id)))} onclose={() => { orderOpen = false; }} />
{/if}

{#snippet queueEntry(entry: (typeof entries)[number])}
    {#if isDownloadGroup(entry)}
      <div class="job-card"><DownloadGroupCard playlist={entry.playlist} parts={groupParts(entry)} {cards} {russian} view={cardView} disabled={disabled || busy} onpause={() => pauseGroup(entry)} onresume={() => resumeGroup(entry)} actions={groupActions(entry)}>
        {#snippet members(limit)}{#each entry.rows.slice(0, limit) as job (job.id)}{@render transferCard(job)}{/each}{@render savedMembers?.(entry.playlist.id)}{/snippet}
      </DownloadGroupCard></div>
    {:else}{@render transferCard(entry)}{/if}
{/snippet}

{#snippet transferCard(job: TransferJob)}
    {@const data = jobCard(job)}
    {@const primary = transferPrimary(job)}
    <div class="job-card">{#if job.request.type === "download" || job.request.type === "media"}
      <RecordingCard {data} transfer={job.request.type === "download" ? downloadTransfer({ status: heldByQueue(job) ? "paused" : job.status, percent: jobPercent(job) }) : undefined} view={cardView} {russian} {query} {primary} menuActions={transferActions(job)} onread={onread ? (target,record) => recordingAction(() => onread!(target,record)) : undefined}
        edit={onedit && data.mediaId ? {label:text("Edit recording", "Редактировать запись"),path:iconPaths.edit,disabled:disabled || busy,run:() => recordingAction(() => onedit!(data.mediaId!))} : undefined}
        share={onshare && data.mediaId ? {label:text("Share texts and links", "Поделиться текстами и ссылками"),path:iconPaths.share,disabled:disabled || busy,run:() => recordingAction(() => onshare!(data.mediaId!))} : undefined}>
        {#snippet footer()}<span>{job.request.type === "download" ? job.request.audioOnly ? text("Audio", "Аудио") : `≤${job.request.quality}p` : job.request.type === "media" ? job.request.direction === "copy" ? text("To folder", "В папку") : text("From folder", "Из папки") : ""}{job.origin === "auto" ? ` · ${text("Auto", "Авто")}` : ""}</span> · {@render transferProgress(job)}{/snippet}
      </RecordingCard>
    {:else}<article class="maintenance-job"><div class="toolbar"><strong>{title(job)}</strong><span class="spacer"></span><UiButton size="medium" variant="icon" path={primary.path} label={primary.label} disabled={primary.disabled} onclick={() => primary.run()} /></div>{@render transferProgress(job)}<div class="job-actions">{#each transferActions(job) as item}<UiButton size="medium" variant="icon" path={item.path} label={item.label} disabled={item.disabled} onclick={() => item.run()} />{/each}</div></article>{/if}</div>
{/snippet}

{#if settingsOpen && limitDraft}
<UiModalDialog title={text("Transfer limits", "Ограничения передач")} layoutKey="transfer-limits" onclose={() => { settingsOpen = false; }}>
  <div class="toolbar"><UiCheckboxButton label={text("Wi-Fi only", "Только Wi-Fi")} checked={limitDraft.wifiOnly} onchange={checked => configure({ ...limitDraft!, wifiOnly: checked })} /><span class="spacer"></span><small class="save-status" role="status">{saving ? text("Saving…", "Сохранение…") : ""}</small><div class="retry-slot" class:inactive={!saveFailed} aria-hidden={!saveFailed}><UiButton size="medium" variant="icon" path={iconPaths.refresh} label={text("Retry saving limits", "Повторить сохранение ограничений")} disabled={!saveFailed} onclick={() => autosave.retry()} /></div><UiHelp label={text("Transfer limits help", "Справка об ограничениях")} sections={[{ title: text("Limits", "Ограничения"), text: text("Zero means unlimited. Limits pause transfers and never delete your files. Manual jobs run before automatic jobs. Android may delay background work. Permission errors require your action; temporary failures have bounded retries. Traffic counts new payload bytes; your external folder-sync app has its own limits.", "Ноль означает без ограничений. Лимиты приостанавливают передачи и не удаляют файлы. Ручные задания идут раньше автоматических. Android может отложить фоновую работу. Ошибки доступа требуют вашего действия; временные сбои повторяются ограниченное число раз. Трафик учитывает новые переданные данные; у внешнего синхронизатора свои ограничения.") }]} /></div>
  <div class="limits">
    <div class="limit-field"><span>{text("Offline storage", "Офлайн на устройстве")}</span><UiNumberStepper label={text("Offline storage limit, GiB", "Лимит офлайн-файлов, ГиБ")} min={0} max={1024} step={1} value={limitDraft.storageBytes / gib} suffix="GiB" field={numberField(value => configure({ ...limitDraft!, storageBytes: Math.round(value * gib) }))} /></div>
    <div class="limit-field"><span>{text("Per file", "На файл")}</span><UiNumberStepper label={text("File size limit, GiB", "Лимит файла, ГиБ")} min={0.1} max={20} step={0.1} value={Number((limitDraft.maxJobBytes / gib).toFixed(1))} suffix="GiB" field={numberField(value => configure({ ...limitDraft!, maxJobBytes: Math.round(value * gib) }))} /></div>
    <div class="limit-field"><span>{text("Metered/day", "Платная сеть/день")}</span><UiNumberStepper label={text("Daily metered traffic, MiB", "Дневной трафик платной сети, МиБ")} min={0} max={1048576} step={100} value={limitDraft.meteredBudgetBytes / 1048576} suffix="MiB" field={numberField(value => configure({ ...limitDraft!, meteredBudgetBytes: Math.round(value * 1048576) }))} /></div>
    <div class="limit-field"><span>{text("Retries", "Повторы")}</span><UiNumberStepper label={text("Automatic retries", "Автоматические повторы")} min={0} max={8} step={1} value={limitDraft.maxRetries} field={numberField(value => configure({ ...limitDraft!, maxRetries: value }))} /></div>
  </div>
  <ErrorNotice message={failure} action={failureRetry ? {label:text("Retry", "Повторить"),run:failureRetry} : undefined} />
</UiModalDialog>
{/if}

<style>
  .queue{min-width:0;margin:var(--app-space-2) 0}.toolbar{display:flex;align-items:center;flex-wrap:wrap;gap:var(--app-space-1)}.spacer{flex:1}strong{font-size:var(--ui-font-normal);font-weight:400}.job-card{min-width:0;margin:var(--app-space-2) 0}.maintenance-job{padding:var(--app-space-2);background:var(--karatala-color-surface);border-radius:var(--app-radius-control)}small{font-size:var(--ui-font-small);color:var(--karatala-color-muted)}.progress-label{flex:1 1 130px;min-width:0;overflow-wrap:anywhere}.job-actions{display:flex;align-items:center;flex-wrap:wrap;gap:var(--app-space-1);margin-left:auto}.limits{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,170px),1fr));gap:var(--app-space-2);margin-top:var(--app-space-2)}.limits .limit-field{display:grid;gap:var(--app-space-1);min-width:0;font-size:var(--ui-font-normal)}.limits :global(.ui-number-stepper){width:100%}
  .queue-note{margin:0;font-size:var(--ui-font-small);color:var(--karatala-color-muted)}.confirm-text{margin:0 0 var(--app-space-2);overflow-wrap:anywhere}.confirm-actions{display:flex;justify-content:flex-end;gap:var(--app-space-1)}
  .save-status{width:7ch;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.retry-slot{display:flex;width:26px;height:26px}.inactive{visibility:hidden}
</style>
