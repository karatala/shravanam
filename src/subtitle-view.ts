/** How the subtitle list of the Text tab shows on this device: short lines joined into fragments, and the list follows playback. Both are on until the person changes them. */
export type SubtitleView = { grouped: boolean; follow: boolean };
const key = "shravanam-subtitle-view";

export function readSubtitleView(storage: Pick<Storage, "getItem"> | null = globalThis.localStorage ?? null): SubtitleView {
  try {
    const value = JSON.parse(storage?.getItem(key) ?? "null") as Partial<SubtitleView> | null;
    return { grouped: value?.grouped !== false, follow: value?.follow !== false };
  } catch { return { grouped: true, follow: true }; }
}

export function saveSubtitleView(view: SubtitleView, storage: Pick<Storage, "setItem"> | null = globalThis.localStorage ?? null) {
  try { storage?.setItem(key, JSON.stringify(view)); } catch { /* Keep the choice for this session. */ }
}
