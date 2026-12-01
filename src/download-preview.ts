export const downloadPreviewPrints = ["SHRAVANAM_PREVIEW:%(.{filesize,filesize_approx,height,abr,ext})j", "SHRAVANAM_PREVIEW_FORMATS:%(requested_formats.:.{filesize,filesize_approx,height,abr,ext})j"] as const;
type Format = { filesize?: unknown; filesize_approx?: unknown; height?: unknown; abr?: unknown; ext?: unknown };
const positive = (value: unknown, maximum: number) => typeof value === "number" && Number.isFinite(value) && value > 0 && value <= maximum ? value : undefined;

export function parseDownloadPreview(raw: string, url: string, audioOnly: boolean, quality: number) {
  if (typeof raw !== "string" || raw.length > 65536) throw new Error("Download preview exceeds its bound");
  let base: Format | undefined, parts: Format[] | undefined;
  for (const line of raw.split(/\r?\n/)) {
    if (line.startsWith("SHRAVANAM_PREVIEW:")) {
      const value = JSON.parse(line.slice("SHRAVANAM_PREVIEW:".length));
      if (value && typeof value === "object" && !Array.isArray(value)) base = value;
    }
    if (line.startsWith("SHRAVANAM_PREVIEW_FORMATS:")) {
      const value = JSON.parse(line.slice("SHRAVANAM_PREVIEW_FORMATS:".length));
      if (Array.isArray(value) && value.length > 0 && value.length <= 8 && value.every(part => part && typeof part === "object" && !Array.isArray(part))) parts = value;
    }
  }
  if (!base) throw new Error("Download preview is unavailable");
  const formats = parts ?? [base], merged = formats.length > 1;
  const sizes = formats.map(format => positive(format.filesize, 20 * 1024 ** 3) ?? positive(format.filesize_approx, 20 * 1024 ** 3));
  const size = sizes.every(value => value !== undefined) ? sizes.reduce<number>((total, value) => total + value!, 0) : undefined;
  const bytes = size === undefined ? undefined : positive(Math.ceil(size), 20 * 1024 ** 3);
  const maximumHeight = Math.max(0, ...formats.map(format => positive(format.height, 16384) ?? 0));
  const height = audioOnly || maximumHeight !== Math.floor(maximumHeight) ? undefined : positive(maximumHeight, 16384);
  const audioBitrateKbps = positive(Math.max(0, ...formats.map(format => positive(format.abr, 100000) ?? 0)), 100000);
  const extension = typeof base.ext === "string" && /^[a-z0-9]{1,10}$/i.test(base.ext) ? base.ext.toLowerCase() : undefined;
  const format = !audioOnly && merged ? "MKV" : extension && (!audioOnly || ["m4a", "aac", "mp3", "opus", "ogg", "flac", "wav"].includes(extension)) ? extension.toUpperCase() : undefined;
  return { url, audioOnly, quality, ...(bytes === undefined ? {} : { bytes, approximate: merged || formats.some(format => !positive(format.filesize, 20 * 1024 ** 3)) }), ...(height === undefined ? {} : { height }), ...(audioBitrateKbps === undefined ? {} : { audioBitrateKbps }), ...(format ? { format } : {}) };
}

export function downloadPreviewDispatch(input: string) { const value = JSON.parse(input); return JSON.stringify(value.type === "templates" ? { prints: downloadPreviewPrints } : parseDownloadPreview(value.raw, value.url, value.audioOnly, value.quality)); }
