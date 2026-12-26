import type { DownloadFacts } from "./download-facts";
import { getContext, setContext } from "svelte";
import { get, writable } from "svelte/store";
import type { RecordingTransfer } from "./recording-transfer";

/** Recordings selected with a long hold on a card. Selection ends on Cancel or after a bulk action. */
const state = writable<{ active: boolean; ids: string[] }>({ active: false, ids: [] });
export const recordingSelection = { subscribe: state.subscribe };
export function startRecordingSelection(mediaId: string) { state.set({ active: true, ids: [mediaId] }); }
export function toggleRecordingSelection(mediaId: string) {
  state.update(current => {
    const ids = current.ids.includes(mediaId) ? current.ids.filter(id => id !== mediaId) : [...current.ids, mediaId];
    return { active: ids.length > 0, ids };
  });
}
export function selectRecordings(mediaIds: string[]) { state.set({ active: true, ids: [...new Set(mediaIds)] }); }
export function clearRecordingSelection() { if (get(state).active) state.set({ active: false, ids: [] }); }

/** A request to open the bulk "Set author" dialog for these recordings, for example all recordings of one playlist. SelectionBar owns the dialog and the save. */
const authorRequests = writable<{ ids: string[]; serial: number } | null>(null);
export const recordingsAuthorRequest = { subscribe: authorRequests.subscribe };
export function requestRecordingsAuthor(mediaIds: string[]) {
  const ids = [...new Set(mediaIds)];
  if (!ids.length) return;
  selectRecordings(ids);
  authorRequests.update(current => ({ ids, serial: (current?.serial ?? 0) + 1 }));
}

/** Application actions that every recording card can offer, also when its panel does not pass them. */
export type RecordingCardContext = {
  trash?: (mediaId: string) => unknown;
  browse?: (url: string) => unknown;
  download?: (url: string) => unknown;
  /** Byte size of a completed download of this web address, when the library record has none. */
  downloadedFacts?: (url: string) => DownloadFacts | undefined;
  /** Download or cache state of a canonical web address. It is absent while the state is not known. */
  transfer?: (url: string) => RecordingTransfer | undefined;
  /** True while this recording is opening in the player. */
  opening?: (mediaId: string) => boolean;
  /** The recording that the player has now: paused or playing, with its live position. Undefined for every other recording, so only the current card follows the position. */
  current?: (mediaId: string) => { paused: boolean; position?: number } | undefined;
  edit?: (mediaId: string) => unknown;
  /** Sets the listened mark by hand; null removes it, so playback decides again. */
  markListened?: (mediaId: string, listened: boolean | null) => unknown;
  /** Android: opens a YouTube video in the YouTube app, also when YouTube links open in Shravanam. */
  external?: (url: string) => unknown;
};
const key = Symbol("recording-card-context");
export function setRecordingCardContext(context: RecordingCardContext) { setContext(key, context); }
export function recordingCardContext() { return getContext<RecordingCardContext | undefined>(key) ?? {}; }
