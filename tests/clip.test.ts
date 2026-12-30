import { expect, test } from "bun:test";
import { mkdir, mkdtemp, readFile, readdir, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { createClipper } from "../desktop/clip.js";
import { defaultAudioEffects } from "../src/audio-effects";
import { clipArguments, clipCues, clipFadeGain, clipFileName, clipFilter, clipLyrics, clipProgress, clipRanges, clipView, mpvClipFadeFilter, prepareClip, validClipCommand, type ClipRequest } from "../src/clip";
import type { Library, LibraryRecord } from "../src/data/model";
import { validLibraryRequest } from "../src/library-client";
import { validPlaybackCommand } from "../src/playback";

const record = (id: string, kind: string, value: unknown) => ({ id, kind, updatedAt: 1, value }) as LibraryRecord;
const png = "data:image/png;base64,iVBORw0KGgo=";
const library = (extra: LibraryRecord[] = []): Library => ({ schemaVersion: 1, records: [
  record("media", "media", { title: "Talk", author: "A = B; C", album: "Album", mediaType: "audio", file: null, sourceId: "source" }),
  record("source", "source", { title: "Talk", url: "https://www.youtube.com/watch?v=abcdefghijk", sourceType: "video" }),
  record("chapter-one", "chapter", { mediaId: "media", start: 0, end: 100, title: "One" }),
  record("chapter-two", "chapter", { mediaId: "media", start: 60, end: 200, title: "Two" }),
  record("about", "text", { targetId: "media", role: "description", language: "", original: "First line\nSecond line", edited: null, cues: [] }),
  record("subs", "text", { targetId: "media", role: "subtitle", language: "en", original: "x", edited: null, cues: [{ start: 45, end: 51, text: "early" }, { start: 55, end: 58, text: "inside\npart" }, { start: 58, end: 59, text: "inside part" }, { start: 69, end: 80, text: "late" }, { start: 90, end: 95, text: "outside" }] }),
  record("cover", "image", { targetId: "media", role: "cover", dataUrl: png }), ...extra,
] });
const clip = (change: Partial<ClipRequest> = {}): ClipRequest => ({ mediaId: "media", start: 50, end: 70, title: "Part", format: "m4a", effects: true, fadeIn: 0, fadeOut: 0, parts: { about: true, source: true, description: true, chapters: true, textId: "subs" }, ...change });

test("clip commands accept only bounded parts of a recording and never a path", () => {
  expect(validLibraryRequest({ type: "clip", command: { type: "start", clip: clip() } })).toBe(true);
  expect(validClipCommand({ type: "start", clip: { ...clip(), path: "C:\\secret.wav" } })).toBe(false);
  expect(validClipCommand({ type: "start", clip: clip({ end: 50.2 }) })).toBe(false);
  expect(validClipCommand({ type: "start", clip: clip({ format: "wav" as "mp3" }) })).toBe(false);
  expect(validClipCommand({ type: "start", clip: clip({ fadeIn: 11 }) })).toBe(false);
  expect(validClipCommand({ type: "start", clip: clip({ end: 53, fadeIn: 2, fadeOut: 2 }) })).toBe(false);
  expect(validClipCommand({ type: "waveform", mediaId: "media", start: 0, end: 1800 })).toBe(true);
  expect(validClipCommand({ type: "waveform", mediaId: "media", start: 0, end: 1802 })).toBe(false);
});

test("the start choices are the loop, the current place, saved segments and closed chapters", () => {
  const records = library([record("segment", "segment", { mediaId: "media", start: 5, end: 9, label: "Mine" })]).records;
  expect(clipRanges(records, "media", 190, 200, { start: 1, end: 3 }).map(range => [range.kind, range.start, range.end])).toEqual([["loop", 1, 3], ["here", 170, 200], ["segment", 5, 9], ["chapter", 0, 60], ["chapter", 60, 200]]);
  expect(clipRanges(records, "media", 10, 0, { start: 1 })[0]).toMatchObject({ kind: "here", start: 10, end: 40 });
  expect(clipView(2, 12, 14)).toEqual({ start: 0, end: 14 });
});

test("the file gets escaped fields, the place in the source, moved text and chapters inside its length", () => {
  const prepared = prepareClip(library(), clip());
  expect(prepared.metadata).toContain("title=Part\nartist=A \\= B\\; C\nalbum=Album\n");
  expect(prepared.metadata).toContain("comment=https://www.youtube.com/watch?v\\=abcdefghijk&t\\=50\\\nTalk\\\n00:50 - 01:10\n");
  expect(prepared.metadata).toContain("description=First line\\\nSecond line\n");
  expect(prepared.metadata).toContain("lyrics=[00:00.00]early\\\n[00:05.00]inside part\\\n[00:19.00]late\n");
  expect(prepared.metadata).toContain("START=0\nEND=10000\ntitle=One\n[CHAPTER]\nTIMEBASE=1/1000\nSTART=10000\nEND=20000\ntitle=Two\n");
  expect(prepared).toMatchObject({ cover: { mime: "image/png" }, filename: "Part.m4a", outputSeconds: 20 });
  const plain = prepareClip(library(), clip({ parts: { about: false, source: false, description: false, chapters: false, textId: null } }));
  expect(plain.metadata).toBe(";FFMETADATA1\ntitle=Part\n"); expect(plain.cover).toBeNull();
  const opus = prepareClip(library(), clip({ format: "opus" }));
  expect(opus.cover).toBeNull(); expect(opus.metadata).toContain("METADATA_BLOCK_PICTURE=AAAAAw");
});

test("the tape correction changes the length of the file and the times in it", () => {
  const settings = { ...structuredClone(defaultAudioEffects), tapeRate: 80, limiter: { enabled: true, ceilingDb: 0 } }, extra = [record("effects", "audio-effects", { mediaId: "media", settings })];
  const prepared = prepareClip(library(extra), clip());
  expect(prepared.filter).toBe("alimiter=limit=1:level=false,aresample=48000,asetrate=38400,aresample=48000");
  expect(prepared.outputSeconds).toBe(25); expect(prepared.metadata).toContain("START=12500\nEND=25000");
  expect(prepareClip(library(extra), clip({ effects: false }))).toMatchObject({ filter: "", outputSeconds: 20 });
  expect(prepareClip(library(extra), clip({ fadeIn: 2, fadeOut: 4 })).filter).toEndWith("asetrate=38400,aresample=48000,afade=t=in:st=0:d=2.500,afade=t=out:st=20.000:d=5.000");
  expect(prepareClip(library(), clip({ fadeOut: 1 })).filter).toBe("afade=t=out:st=19.000:d=1.000");
  expect(clipFilter(undefined)).toBe("");
  expect(clipLyrics(clipCues([{ start: 60, end: 200, text: "a" }], 0, 100, 1.25))).toBe("[01:15.00]a");
});

test("the player fades only inside the clip", () => {
  const fade = { start: 10, end: 20, fadeIn: 2, fadeOut: 4 };
  expect([9, 10, 11, 14, 18, 20, 21].map(time => clipFadeGain(fade, time))).toEqual([1, 0, 0.5, 1, 0.5, 0, 1]);
  expect(clipFadeGain({ ...fade, fadeIn: 0, fadeOut: 0 }, 10)).toBe(1);
  expect(mpvClipFadeFilter({ ...fade, fadeOut: 0 })).toBe("@shravanam-clip-fade:lavfi=[asetnsamples=n=256:p=0,volume=eval=frame:volume='if(between(t,10.000,20.000),min(1,(t-10.000)/2.000),1)']");
  expect(validPlaybackCommand({ type: "clip-fade", id: "one", value: fade })).toBe(true); expect(validPlaybackCommand({ type: "clip-fade", id: "one", value: null })).toBe(true);
  expect(validPlaybackCommand({ type: "clip-fade", id: "one", value: { ...fade, fadeIn: 8 } })).toBe(false);
});

test("file names stay valid on every system and the progress has a limit", () => {
  expect(clipFileName('Talk: "one" 01:20:05/x?', "mp3")).toBe("Talk one 01.20.05 x.mp3");
  expect(clipFileName("con", "m4a")).toBe("clip con.m4a"); expect(clipFileName(" ... ", "opus")).toBe("clip.opus");
  expect(clipProgress("out_time_us=5000000\nout_time_us=10000000\n", 20)).toBe(50); expect(clipProgress("out_time_us=N/A", 20)).toBeNull();
});

async function desktop(run: (executable: string, args: string[], options: any) => Promise<void>, check: (context: any) => Promise<void>, target = "Part.m4a", local = true) {
  await mkdir(resolve("tmp"), { recursive: true });
  const profile = await mkdtemp(join(resolve("tmp"), "clip-")), source = join(profile, "recording.wav"), jobs: any[] = [];
  await writeFile(source, "audio");
  const context = { local, jobs, source, profile, target: join(profile, target) };
  const owner = { library, resolveMedia: async () => context.local ? { path: source } : null, localCopy: async () => null, downloadAudio: async () => "https://example.org/a", audioJobs: () => jobs };
  const clipper = await createClipper(profile, owner, { run: run as any, ffmpeg: async () => "ffmpeg", chooseSave: async () => context.target });
  const settled = async () => { for (let idx = 0; idx < 600; idx++) { const state = await clipper.command({ type: "state" }) as any; if (["complete", "failed", "cancelled"].includes(state.job.phase)) return state.job; await Bun.sleep(5); } throw new Error("The clip job did not end"); };
  try { await check({ ...context, context, clipper, settled }); } finally { await clipper.close(); }
}

test("the desktop makes the clip in a private folder and gives only the file name", async () => {
  const calls: string[][] = [];
  await desktop(async (executable, args, options) => { calls.push(args); expect(await readFile(args[args.indexOf("ffmetadata") + 2], "utf8")).toStartWith(";FFMETADATA1\n"); options.output("out_time_us=10000000\n"); await writeFile(args.at(-1)!, "clip"); }, async ({ clipper, settled, target, profile, source }) => {
    await clipper.command({ type: "start", clip: clip() });
    await expect(clipper.command({ type: "start", clip: clip() })).rejects.toThrow("Another clip");
    const job = await settled();
    expect(job).toMatchObject({ phase: "complete", percent: 100, name: "Part.m4a" }); expect(JSON.stringify(job)).not.toContain("tmp");
    expect(await readFile(target, "utf8")).toBe("clip"); expect(await readdir(join(profile, "clip-cache"))).toEqual([]);
    expect(calls[0]).toContain(source); expect(calls[0].slice(calls[0].indexOf("-ss"), calls[0].indexOf("-ss") + 4)).toEqual(["-ss", "50.000", "-t", "20.000"]);
  });
});

test("a clip never replaces the recording, and a failed run leaves no file", async () => {
  await desktop(async () => { throw new Error("process-failed"); }, async ({ clipper, settled, target }) => {
    await clipper.command({ type: "start", clip: clip() });
    expect((await settled()).error).toContain("Cannot make the clip"); expect(await Bun.file(target).exists()).toBe(false);
  });
  const lossy = async (executable: string, args: string[]) => { await writeFile(args.at(-1)!, "clip"); };
  await desktop(lossy, async ({ clipper, settled, context, source }) => {
    await writeFile(source + ".m4a", "taken"); context.target = source;
    await clipper.command({ type: "start", clip: clip() });
    expect((await settled()).error).toContain("already exists"); expect(await readFile(source, "utf8")).toBe("audio");
  });
});

test("a recording without a local copy downloads first, and Cancel stops the wait", async () => {
  await desktop(async (executable, args) => { await writeFile(args.at(-1)!, "clip"); }, async ({ clipper, settled, context }) => {
    context.jobs.push({ status: "failed", request: { type: "download", url: "https://example.org/a" }, bytes: 0, total: 0 });
    await clipper.command({ type: "start", clip: clip() }); expect((await settled()).error).toContain("did not download");
    context.jobs[0].status = "running";
    await clipper.command({ type: "start", clip: clip() }); await Bun.sleep(30); await clipper.command({ type: "cancel" });
    expect(await settled()).toMatchObject({ phase: "cancelled", error: "" });
  }, "Part.m4a", false);
});

test("the arguments keep ffmpeg on local files", () => {
  const args = clipArguments(prepareClip(library(), clip({ format: "mp3" })), { source: "in.wav", metadata: "m.txt", cover: "c.png", output: "out.mp3" });
  expect(args.slice(args.indexOf("-protocol_whitelist"), args.indexOf("-protocol_whitelist") + 2)).toEqual(["-protocol_whitelist", "file,pipe"]);
  expect(args.slice(-9)).toEqual(["libmp3lame", "-q:a", "2", "-id3v2_version", "3", "-f", "mp3", "-y", "out.mp3"]);
});
