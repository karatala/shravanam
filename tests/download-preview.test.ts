import { expect, test } from "bun:test";
import { downloadPreviewDispatch, downloadPreviewPrints, parseDownloadPreview } from "../src/download-preview";
import { previewDownload } from "../desktop/downloads.js";
const url = "https://www.youtube.com/watch?v=dQw4w9WgXcQ";
const raw = (base: object, parts?: object[]) => `SHRAVANAM_PREVIEW:${JSON.stringify(base)}\nSHRAVANAM_PREVIEW_FORMATS:${JSON.stringify(parts ?? "NA")}\n`;

test("download preview sums only known selected parts and keeps private extractor fields out", () => {
  const result = parseDownloadPreview(raw({ext: "webm", url: "https://private.invalid/?token=secret"}, [{filesize: 12000000, height: 720}, {filesize: 2000000, abr: 128}]), url, false, 720);
  expect(result).toEqual({url, audioOnly: false, quality: 720, bytes: 14000000, approximate: true, height: 720, audioBitrateKbps: 128, format: "MKV"});
  expect(JSON.stringify(result)).not.toContain("secret");
  expect(parseDownloadPreview(raw({}, [{filesize: 2000000}, {}]), url, false, 720)).not.toHaveProperty("bytes");
});

test("download preview distinguishes estimates and leaves unknown or implausible facts absent", () => {
  expect(parseDownloadPreview(raw({ext: "m4a", filesize_approx: 2000000, abr: 128}), url, true, 720)).toMatchObject({format: "M4A", bytes: 2000000, approximate: true, audioBitrateKbps: 128});
  expect(parseDownloadPreview(raw({ext: "m4a", filesize: 2000000}), url, true, 720)).toMatchObject({bytes: 2000000, approximate: false});
  const unknown = parseDownloadPreview(raw({ext: "<invalid>", filesize: 1e15, height: 1e8, abr: -1}), url, false, 720);
  for (const field of ["bytes", "height", "audioBitrateKbps", "format"]) expect(unknown).not.toHaveProperty(field);
  expect(() => parseDownloadPreview("x".repeat(65537), url, true, 720)).toThrow();
  expect(() => parseDownloadPreview("SHRAVANAM_PREVIEW:[]", url, true, 720)).toThrow();
  expect(JSON.parse(downloadPreviewDispatch(JSON.stringify({type: "templates"}))).prints).toEqual([...downloadPreviewPrints]);
});

test("desktop preview is bounded metadata-only work with the same format as download", async () => {
  let actual: {args: string[]; options: object} | undefined;
  const signal = new AbortController().signal;
  const result = await previewDownload("https://youtu.be/dQw4w9WgXcQ?t=25", true, 720, signal, {
    findDownloader: async () => "yt-dlp",
    execFile: (_executable: string, args: string[], options: object, complete: (error: Error | null, output?: string) => void) => { actual = {args, options}; complete(null, raw({ext: "m4a", filesize: 2000000})); }
  });
  expect(result).toMatchObject({url, audioOnly: true, bytes: 2000000});
  expect(actual!.args).toContain("--simulate"); expect(actual!.args).toContain("--skip-download");
  expect(actual!.args).not.toContain("--dump-single-json"); expect(actual!.args.at(-1)).toBe(url);
  expect(actual!.options).toMatchObject({timeout: 40000, maxBuffer: 65536, shell: false, signal});
  await expect(previewDownload(url, true, 720, signal, { findDownloader: async () => "yt-dlp", execFile: (_executable: string, _args: string[], _options: object, complete: (error: Error) => void) => complete(new Error("https://private.invalid/?token=secret")) })).rejects.toThrow("Cannot read download size");
});
