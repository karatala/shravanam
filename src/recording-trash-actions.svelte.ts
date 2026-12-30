import { purgeBrowserRecordings } from "./browser-data-folder";
import { browserLibrary } from "./data/browser-store";
import type { Library } from "./data/model";
import { requestLibrary } from "./library-client";
import type { UndoRecording } from "./notices";
import type { PlaybackState } from "./playback";
import { recordingCardData, type recordingCards } from "./recording-card";
import { expiredTrash, recordingStateCommand, trashRecordingCommand, trashTargets, type TrashTarget } from "./recording-trash";

/** What the Trash actions read from the Player. The Player gives getters, so each action uses the present values. */
export type RecordingTrashHost = {
  readonly nativePlayer: boolean;
  readonly library: Library | null;
  readonly cards: ReturnType<typeof recordingCards>;
  readonly mediaId: string | null;
  readonly playback: PlaybackState;
  readonly ready: boolean;
  refresh(): Promise<void>;
  onproblem(problem: unknown): void;
  /** The recordings are deleted; the Player forgets them. */
  onpurged(ids: Set<string>): void;
  refreshDownloads(): void;
};

/** Moves recordings to Trash and back, deletes them, and marks them as listened. One write runs at a time. */
export function createRecordingTrash(host: RecordingTrashHost) {
  let lastTrashed = $state.raw<UndoRecording | null>(null), trashBusy = $state(false);
  let trashWrites: Promise<void> = Promise.resolve();
  async function trashSelected(mediaIds: string[]) { for (const mediaId of mediaIds) await setTrashed(mediaId, true); }
  async function restoreSelected(mediaIds: string[]) { for (const mediaId of mediaIds) await restoreRecording(mediaId); }
  async function purgeSelected(mediaIds: string[]) {
    if (host.mediaId && mediaIds.includes(host.mediaId)) throw new Error("Open another recording before deleting the current one. / Чтобы удалить текущую запись, откройте другую.");
    const targets = host.library ? trashTargets(host.library).filter(target => mediaIds.includes(target.mediaId)) : [];
    if (targets.length) await purgeRecordings(targets);
  }
  function setTrashed(mediaId: string, value: boolean) {
    const write = trashWrites.catch(() => {}).then(async () => {
      if (host.nativePlayer) await requestLibrary({ type: "command", command: trashRecordingCommand(mediaId, value, host.library) });
      else await (await browserLibrary()).setRecordingTrashed(mediaId, value);
      await host.refresh();
    });
    trashWrites = write;
    return write;
  }
  /** Serialized with Trash writes, because both save the same recording state record. */
  function setListened(mediaId: string, listened: boolean | null) {
    const write = trashWrites.catch(() => {}).then(async () => {
      if (host.nativePlayer) await requestLibrary({ type: "command", command: recordingStateCommand(host.library, mediaId, { listened }) });
      else await (await browserLibrary()).setRecordingState(mediaId, { listened });
      await host.refresh();
    });
    trashWrites = write;
    return write.catch(problem => { host.onproblem(problem); });
  }
  async function trashRecording(mediaId: string) {
    if (trashBusy || !mediaId) return;
    const { title, cover, video } = recordingCardData(host.cards, host.library, { mediaId });
    trashBusy = true;
    try { await setTrashed(mediaId, true); lastTrashed = { mediaId, title, cover, video }; }
    finally { trashBusy = false; }
  }
  async function trashLibraryItem(mediaId: string) {
    try { await trashRecording(mediaId); }
    catch (problem) { host.onproblem(problem); }
  }
  function closeTrashUndo(mediaId: string) { if (lastTrashed?.mediaId === mediaId) lastTrashed = null; }
  async function restoreRecording(mediaId: string) { await setTrashed(mediaId, false); closeTrashUndo(mediaId); }
  let trashCheckedAt = 0;
  /** Empties old Trash once an hour while the interface is open and playback is paused. */
  function emptyOldTrash() {
    if (!host.ready || !host.library || !host.playback.trashDays || !host.playback.paused || document.hidden || Date.now() - trashCheckedAt < 3_600_000) return;
    trashCheckedAt = Date.now();
    const targets = expiredTrash(host.library, host.playback.trashDays, Date.now(), host.mediaId);
    if (targets.length) void purgeRecordings(targets).catch(error => console.error("Cannot empty old Trash", error));
  }
  function purgeRecordings(targets: TrashTarget[]) {
    const write = trashWrites.catch(() => {}).then(async () => {
      const ids = new Set(targets.map(target => target.mediaId));
      if (host.nativePlayer) try { await requestLibrary({ type: "command", command: { type: "purge-recordings", targets } }); }
      catch (error) { await host.refresh(); throw error; }
      finally { host.refreshDownloads(); }
      else await purgeBrowserRecordings(targets, host.mediaId);
      if (lastTrashed && ids.has(lastTrashed.mediaId)) lastTrashed = null;
      host.onpurged(ids);
      await host.refresh();
    });
    trashWrites = write;
    return write;
  }
  return { get last() { return lastTrashed; }, get busy() { return trashBusy; }, trashSelected, restoreSelected, purgeSelected, setListened, trashRecording, trashLibraryItem, closeTrashUndo, restoreRecording, emptyOldTrash, purgeRecordings };
}
