import type { CoverQuality } from "./youtube-library";

/** Fixed sizes of the automatic YouTube pictures (default, mqdefault, hqdefault, sddefault, maxresdefault). A saved cover of another size was chosen by the person and is never replaced. */
const youtubeSizes = new Set(["120x90", "320x180", "480x360", "640x480", "1280x720"]);
/** Smallest side that each cover quality asks for. */
const targetSide: Record<CoverQuality, number> = { normal: 180, "720": 720, max: 720 };

export type ImageSize = { width: number; height: number };
export function coverNeedsUpgrade(size: ImageSize, quality: CoverQuality) { return youtubeSizes.has(`${size.width}x${size.height}`) && Math.min(size.width, size.height) < targetSide[quality]; }

export function imageSize(dataUrl: string): Promise<ImageSize> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve({ width: image.naturalWidth, height: image.naturalHeight });
    image.onerror = () => reject(new Error("Cover cannot be read"));
    image.src = dataUrl;
  });
}

/** Asks once for a better automatic cover. The old cover stays until a larger picture is received; a failure stays silent. Returns true when the cover was replaced. */
export async function upgradeCover(dataUrl: string, quality: CoverQuality, fetchCover: () => Promise<string | null>, save: (dataUrl: string) => Promise<unknown>, measure: (dataUrl: string) => Promise<ImageSize> = imageSize) {
  try {
    const old = await measure(dataUrl);
    if (!coverNeedsUpgrade(old, quality)) return false;
    const next = await fetchCover();
    if (!next) return false;
    const size = await measure(next);
    if (Math.min(size.width, size.height) <= Math.min(old.width, old.height)) return false;
    await save(next);
    return true;
  } catch { return false; }
}
