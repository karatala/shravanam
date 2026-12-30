import { get, writable } from "svelte/store";
import { readSourceClipboard } from "./source-clipboard";

/**
 * One paste window for every Paste action (owner request of 2026-12-28): when the app cannot read the clipboard, or the copied text is not
 * accepted, a small window with a field opens instead of an error notice. The person pastes the text there; a new problem stays in the same
 * window with the typed text, and only an accepted text closes it.
 */
export type PasteApply = (copied: string, kind?: string) => Promise<string | void> | string | void;
/** A choice of what the text becomes, for example chapters or bookmarks, with the count of the lines that the window recognizes for each choice. */
export type PasteKinds = { options: { value: string; label: [string, string] }[]; value: string; count: (copied: string, kind: string) => number; /** The first choice for the clipboard text. */ pick?: (copied: string) => string };
export type PasteRequest = {
  /** English and Russian title of the window, for example ["Paste bookmarks", "Вставить закладки"]. */
  title: [string, string];
  /** Several lines for timestamps, bookmarks, notes and subtitles; one line for a link. */
  multiline: boolean;
  placeholder: [string, string];
  value: string;
  /** The problem of the last try, in the "English / Russian" form of the application errors. */
  error: string;
  busy: boolean;
  kinds?: PasteKinds;
  /** Takes the text. A returned non-empty text or a thrown error is a problem: the window stays open. */
  apply: PasteApply;
};
export const pasteRequest = writable<PasteRequest | null>(null);

function problemText(problem: unknown) {
  return problem instanceof Error ? problem.message : String(problem);
}

/** Gives the clipboard text to apply. A failed read, an empty clipboard or a refused text opens the paste window. */
export async function pasteFromClipboard(options: Pick<PasteRequest, "title" | "multiline" | "placeholder" | "apply">, read: () => Promise<string> = readSourceClipboard) {
  let copied = "";
  try { copied = await read(); }
  catch { copied = ""; }
  if (!copied.trim()) { pasteRequest.set({ ...options, value: "", error: "", busy: false }); return; }
  let error = "";
  try { error = (await options.apply(copied)) || ""; }
  catch (problem) { error = problemText(problem); }
  if (error) pasteRequest.set({ ...options, value: copied, error, busy: false });
}

/** Opens the window at once with the clipboard text, for a paste that asks a choice first (the Paste of the Markers edit mode). */
export async function openPaste(options: Pick<PasteRequest, "title" | "multiline" | "placeholder" | "apply" | "kinds">, read: () => Promise<string> = readSourceClipboard) {
  let copied = "";
  try { copied = await read(); }
  catch { copied = ""; }
  const kinds = options.kinds?.pick ? { ...options.kinds, value: options.kinds.pick(copied) } : options.kinds;
  pasteRequest.set({ ...options, kinds, value: copied, error: "", busy: false });
}
export function choosePasteKind(value: string) {
  const request = get(pasteRequest);
  if (request?.kinds) pasteRequest.set({ ...request, kinds: { ...request.kinds, value } });
}
/** The Paste button of the window: the same apply as for the clipboard text. */
export async function submitPaste(value: string) {
  const request = get(pasteRequest);
  if (!request || request.busy) return;
  pasteRequest.set({ ...request, value, error: "", busy: true });
  let error = "";
  try { error = (await request.apply(value, request.kinds?.value)) || ""; }
  catch (problem) { error = problemText(problem); }
  // A newer request replaces this one; its result does not change the newer window.
  if (get(pasteRequest)?.apply !== request.apply) return;
  pasteRequest.set(error ? { ...request, value, error, busy: false } : null);
}

export function closePaste() { pasteRequest.set(null); }
