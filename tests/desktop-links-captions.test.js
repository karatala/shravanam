import { expect, test } from "bun:test";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createAppLinks, incomingLink, isLink } from "../desktop/app-links.js";
import { createVideoCaptions } from "../desktop/video-captions.js";
import { validPlaybackCommand } from "../src/playback.ts";

test("a link of another program gives its web address, and local or foreign addresses are refused", () => {
  const url = "https://youtu.be/dQw4w9WgXcQ?t=5";
  for (const text of [url, `shravanam:${url}`, `shravanam://open?url=${encodeURIComponent(url)}`]) { expect(isLink(text)).toBe(true); expect(incomingLink(text)).toEqual({ url }); }
  expect(isLink("C:\\Books\\book.mp3")).toBe(false);
  for (const host of ["127.0.0.1", "192.168.1.5", "localhost"]) expect(incomingLink(`shravanam:http://${host}/x.mp3`)).toMatchObject({ code: "site-local" });
  for (const text of ["shravanam:file:///C:/secret.mp3", "shravanam:javascript:alert(1)", "shravanam:", "shravanam://open?url="]) expect(incomingLink(text)).toMatchObject({ code: "youtube-link" });
});

test("turning link opening on and off gives the address type back to its earlier owner, but keeps a newer choice", async () => {
  const profile = await mkdtemp(join(tmpdir(), "shravanam-app-links-"));
  const earlier = '"C:\\Other\\other.exe" "%1"';
  let owner = earlier;
  const execute = async (file, args) => {
    expect(file).toBe("reg.exe");
    if (args[0] === "query") { if (!owner) throw new Error("No key"); return { stdout: `    (Default)    REG_SZ    ${owner}\r\n` }; }
    if (args[0] === "add" && args[1].endsWith("command")) owner = args[args.indexOf("/d") + 1];
    if (args[0] === "delete") owner = null;
    return { stdout: "" };
  };
  const links = createAppLinks(profile, { platform: "win32", executable: "C:\\Apps\\Shravanam.exe", execute });
  try {
    expect(await links.request({ type: "state" })).toEqual({ supported: true, enabled: false, changeable: true });
    expect(await links.request({ type: "set", enabled: true })).toMatchObject({ enabled: true });
    expect(owner).toBe('"C:\\Apps\\Shravanam.exe" "%1"');
    expect(JSON.parse(await readFile(join(profile, "app-links.json"), "utf8"))).toEqual({ previous: earlier });
    expect(await links.request({ type: "set", enabled: false })).toMatchObject({ enabled: false });
    expect(owner).toBe(earlier);
    await links.request({ type: "set", enabled: true });
    owner = '"C:\\Newer\\newer.exe" "%1"';
    await links.request({ type: "set", enabled: false });
    expect(owner).toContain("newer.exe");
    expect(await createAppLinks(profile, { platform: "win32", executable: "C:\\bun\\bun.exe", execute }).request({ type: "state" })).toMatchObject({ supported: false });
  } finally { await rm(profile, { recursive: true, force: true }); }
});

test("subtitles over the video follow the recording, the language and Watch, and try again after a slow window", async () => {
  const cue = text => `WEBVTT\n\n00:00:01.000 --> 00:00:03.000\n${text}\n`;
  const record = (id, language, text) => ({ id, kind: "text", updatedAt: 1, value: { targetId: "book", role: "subtitle", language, original: cue(text), edited: null, cues: [{ start: 1, end: 3, text }] } });
  const library = { revision: () => 1, snapshot: () => ({ schemaVersion: 1, records: [{ id: "book", kind: "media", updatedAt: 1, value: { title: "Book", mediaType: "video", file: null, sourceId: null } }, record("one", "en", "Hello"), record("two", "ru", "Привет")] }) };
  let fails = 1; const shown = [];
  const player = { loaded: true, audioOnly: false, mediaGeneration: 1, captionText: null, async setCaptions(text) { if (fails-- > 0) throw new Error("mpv command timed out"); this.captionText = text; shown.push(text); } };
  const captions = createVideoCaptions({ player, mediaId: () => "book", library });
  captions.setLanguages(["ru"]);
  await captions.refresh(); expect(shown).toHaveLength(0);
  await captions.refresh(); expect(shown[0]).toContain("Привет");
  await captions.refresh(); expect(shown).toHaveLength(1);
  captions.setLanguages(["en"]); await captions.refresh(); expect(shown[1]).toContain("Hello");
  player.audioOnly = true; await captions.refresh(); await captions.refresh(); expect(shown).toHaveLength(2);
  expect(validPlaybackCommand({ type: "caption-languages", value: ["ru", "en"] })).toBe(true);
  expect(validPlaybackCommand({ type: "caption-languages", value: "ru" })).toBe(false);
});
