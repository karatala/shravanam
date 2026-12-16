import { getContext, setContext } from "svelte";
import { get, writable } from "svelte/store";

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

/** Application actions that every recording card can offer, also when its panel does not pass them. */
export type RecordingCardContext = {
  trash?: (mediaId: string) => unknown;
  browse?: (url: string) => unknown;
  download?: (url: string) => unknown;
  edit?: (mediaId: string) => unknown;
};
const key = Symbol("recording-card-context");
export function setRecordingCardContext(context: RecordingCardContext) { setContext(key, context); }
export function recordingCardContext() { return getContext<RecordingCardContext | undefined>(key) ?? {}; }
