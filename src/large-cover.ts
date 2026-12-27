import type { CoverQuality } from "./youtube-library";

/** Fixed sizes of the automatic YouTube pictures (default, mqdefault, hqdefault, sddefault, maxresdefault). A saved cover of another size was chosen by the person and is always shown as it is. */
const youtubeSizes = new Set(["120x90", "320x180", "480x360", "640x480", "1280x720"]);
/** Smallest side that each cover quality asks for. */
const targetSide: Record<CoverQuality, number> = { normal: 180, "720": 720, max: 720 };

export type ImageSize = { width: number; height: number };
/** True when the saved library cover is an automatic YouTube picture smaller than the chosen quality, so Player can show the large cover of the cache (src/cover-cache.ts). */
export function coverNeedsUpgrade(size: ImageSize, quality: CoverQuality) { return youtubeSizes.has(`${size.width}x${size.height}`) && Math.min(size.width, size.height) < targetSide[quality]; }

export function imageSize(dataUrl: string): Promise<ImageSize> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve({ width: image.naturalWidth, height: image.naturalHeight });
    image.onerror = () => reject(new Error("Cover cannot be read"));
    image.src = dataUrl;
  });
}

/** Gives the large cover to show in place of the saved one, or null: the saved cover stays when it is the person's own, when the large one is missing (offline, no such size) or not larger. A failure stays silent. The large cover never goes into the library. */
export async function largeCover(dataUrl: string | undefined, quality: CoverQuality, fetchCover: () => Promise<string | null>, measure: (dataUrl: string) => Promise<ImageSize> = imageSize) {
  try {
    const old = dataUrl ? await measure(dataUrl) : null;
    if (old && !coverNeedsUpgrade(old, quality)) return null;
    if (quality === "normal") return null;
    const next = await fetchCover();
    if (!next) return null;
    const size = await measure(next);
    return old && Math.min(size.width, size.height) <= Math.min(old.width, old.height) ? null : next;
  } catch { return null; }
}
