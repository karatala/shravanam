// Development demo of the real application (/?demo=app, 2026-12-29): a pretend Bun host in this page, with a small sample library in memory and short generated tones.
// It lets a phone on the home network open the real interface from the interface server without the real host, its bridge key or any library. Nothing is saved: a reload starts again.
// main.ts loads it only in a development build; the production build leaves it out, as the card gallery.
import { validateLibrary, type Library, type LibraryRecord } from "./data/model";
import { descriptionRecordId, noteRecordId } from "./data/note-text";
import type { LibraryCommand } from "./library";
import type { ClipFade, PlaybackCommand, PlaybackState } from "./playback";
import { clipFadeGain } from "./clip";
import { defaultVolumeKeys } from "./volume-keys";

const day = Date.UTC(2026, 11, 29), seconds = 180;
const media = [
  { id: "m-demo-1", title: "Пример: беседа о внимании, часть 1", album: "Пример плейлиста" },
  { id: "m-demo-2", title: "Пример: беседа о внимании, часть 2 с очень длинным названием, чтобы проверить перенос строк", album: "Пример плейлиста" },
  { id: "m-demo-3", title: "Пример: короткий звук", album: "" },
  // A YouTube recording with every button of the tab action rows: subtitles in other languages, other versions of the description and the note, a saved comment (owner notes of 2026-12-29).
  { id: "m-demo-4", title: "Пример с YouTube: все кнопки вкладок", album: "" },
];
const youtubeDemo = "m-demo-4";
const srt = "1\n00:00:01,000 --> 00:00:05,000\nДобрый вечер, сегодня говорим о внимании.\n\n2\n00:00:06,000 --> 00:00:10,000\nНачнём с короткой истории.\n\n3\n00:00:40,000 --> 00:00:46,000\nУченик спросил учителя, как слушать.\n";
function record<Kind extends LibraryRecord["kind"]>(id: string, kind: Kind, value: Extract<LibraryRecord, { kind: Kind }>["value"]): LibraryRecord { return { id, kind, updatedAt: day, value } as LibraryRecord; }
function sampleLibrary(): Library {
  const [first, second, third] = media.map(item => item.id);
  const records: LibraryRecord[] = [
    ...media.map((item, idx) => record(item.id, "media", { title: item.title, ...(item.album ? { album: item.album } : {}), duration: seconds, mediaType: "audio", file: item.id === youtubeDemo ? null : { name: `demo-${idx + 1}.wav`, size: 1440044, lastModified: day }, sourceId: item.id === youtubeDemo ? "s-demo-video" : null })),
    record("s-demo-video", "source", { title: "Пример с YouTube: все кнопки вкладок", url: "https://www.youtube.com/watch?v=demoDemo123", sourceType: "video" }),
    ...[["ru", srt], ["en", "1\n00:00:01,000 --> 00:00:05,000\nGood evening, today we talk about attention.\n"], ["de", "1\n00:00:01,000 --> 00:00:05,000\nGuten Abend.\n"], ["fr", "1\n00:00:01,000 --> 00:00:05,000\nBonsoir.\n"]].map(([language, original]) => record(`t-demo-yt-${language}`, "text", { targetId: youtubeDemo, role: "subtitle", language, original, edited: null, cues: [{ start: 1, end: 5, text: original.split("\n")[2] }] })),
    record(descriptionRecordId(youtubeDemo), "text", { targetId: youtubeDemo, role: "description", language: "", original: "Описание записи с YouTube. Главы: 0:00 Начало, 1:00 Середина.", edited: null, cues: [], versions: [{ text: "Описание с другого устройства.", changed: day - 3600000 }] }),
    record("t-demo-yt-comment", "text", { targetId: youtubeDemo, role: "comment", language: "", original: "Сохранённый комментарий: спасибо, 1:20 лучшее место.", edited: null, cues: [] }),
    record(noteRecordId(youtubeDemo), "note", { targetId: youtubeDemo, text: "Заметка записи с YouTube.", time: null, versions: [{ text: "Заметка с телефона.", changed: day - 7200000 }] }),
    record("s-demo-channel", "source", { title: "Пример канала: беседы", url: "https://www.youtube.com/@example", sourceType: "channel" }),
    record("p-demo-list", "playlist", { title: "Пример плейлиста", mediaIds: [first, second, third] }),
    record("p-demo-channel", "playlist", { title: "Пример канала: беседы", mediaIds: [first, second], sourceId: "s-demo-channel" }),
    record("c-demo-1", "chapter", { mediaId: first, start: 0, end: 60, title: "Вступление" }),
    record("c-demo-2", "chapter", { mediaId: first, start: 60, end: 120, title: "Память и повторение" }),
    record("c-demo-3", "chapter", { mediaId: first, start: 120, end: seconds, title: "Вопросы слушателей" }),
    record("b-demo-1", "bookmark", { mediaId: first, time: 12, label: "Пример с учеником" }),
    record("b-demo-2", "bookmark", { mediaId: first, time: 44, label: "" }),
    record("b-demo-3", "bookmark", { mediaId: first, time: 95, label: "Упражнение" }),
    record("b-demo-4", "bookmark", { mediaId: second, time: 30, label: "Начало" }),
    // A longer list, so the page can scroll and the compact player can be seen.
    ...Array.from({ length: 14 }, (_, idx) => record(`b-demo-more-${idx}`, "bookmark", { mediaId: first, time: 100 + idx * 5, label: idx % 3 ? "" : `Мысль ${idx + 1}` })),
    record("t-demo-subs", "text", { targetId: first, role: "subtitle", language: "ru", original: srt, edited: null, cues: [{ start: 1, end: 5, text: "Добрый вечер, сегодня говорим о внимании." }, { start: 6, end: 10, text: "Начнём с короткой истории." }, { start: 40, end: 46, text: "Ученик спросил учителя, как слушать." }] }),
    record("t-demo-about", "text", { targetId: first, role: "description", language: "", original: "Пример описания. Главное место на 1:35, сайт https://example.org", edited: null, cues: [] }),
    record(noteRecordId(first), "note", { targetId: first, text: "Главное: слушать как в первый раз.\n\n00:44\nХороший пример для группы.", time: null }),
    record(descriptionRecordId("p-demo-channel"), "text", { targetId: "p-demo-channel", role: "description", language: "", original: "Описание примера канала. Начать с 00:30.", edited: null, cues: [] }),
    record(noteRecordId("p-demo-channel"), "note", { targetId: "p-demo-channel", text: "Заметка канала: слушать по выходным.", time: null }),
    record("i-demo-cover", "image", { targetId: first, role: "cover", dataUrl: coverUrl() }),
    record("pr-demo-1", "progress", { mediaId: first, position: 30, duration: seconds, completed: false }),
  ];
  return validateLibrary({ schemaVersion: 1, records });
}

/** A plain cover of two colors with a circle, so the cover and its swipe can be seen. */
function coverUrl() {
  const canvas = document.createElement("canvas"); canvas.width = 640; canvas.height = 360;
  const paint = canvas.getContext("2d")!, fill = paint.createLinearGradient(0, 0, 640, 360);
  fill.addColorStop(0, "#3b2a55"); fill.addColorStop(1, "#c08a3e"); paint.fillStyle = fill; paint.fillRect(0, 0, 640, 360);
  paint.fillStyle = "rgba(255,255,255,0.8)"; paint.beginPath(); paint.arc(320, 180, 90, 0, Math.PI * 2); paint.fill();
  return canvas.toDataURL("image/jpeg", 0.8);
}
/** A quiet tone of 0.2 s every 2 s, 8 kHz mono 8-bit WAV, so the timeline moves and nothing is loud. */
function toneUrl(pitch: number) {
  const rate = 8000, count = rate * seconds, bytes = new Uint8Array(44 + count), view = new DataView(bytes.buffer);
  const text = (at: number, value: string) => [...value].forEach((char, idx) => view.setUint8(at + idx, char.charCodeAt(0)));
  text(0, "RIFF"); view.setUint32(4, 36 + count, true); text(8, "WAVEfmt "); view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true);
  view.setUint32(24, rate, true); view.setUint32(28, rate, true); view.setUint16(32, 1, true); view.setUint16(34, 8, true); text(36, "data"); view.setUint32(40, count, true);
  for (let idx = 0; idx < count; idx++) bytes[44 + idx] = idx % (rate * 2) < rate / 5 ? 128 + Math.round(12 * Math.sin(2 * Math.PI * pitch * idx / rate)) : 128;
  return URL.createObjectURL(new Blob([bytes], { type: "audio/wav" }));
}

export function installDemoHost() {
  let library = sampleLibrary(), currentMedia = media[0].id, speed = 1, volumeKeys = defaultVolumeKeys, error: PlaybackState["error"] = null;
  let abLoop: PlaybackState["abLoop"] = null, repeat: NonNullable<PlaybackState["repeat"]> = "off", shuffle = false;
  const audio = new Audio(), sources = new Map<string, string>();
  const source = (mediaId: string) => { if (!sources.has(mediaId)) sources.set(mediaId, toneUrl(330 + 110 * media.findIndex(item => item.id === mediaId))); return sources.get(mediaId)!; };
  audio.preload = "auto"; audio.src = source(currentMedia); audio.currentTime = 30;
  audio.addEventListener("timeupdate", () => { if (abLoop?.end !== undefined && audio.currentTime >= abLoop.end) audio.currentTime = abLoop.start; });
  let fade: ClipFade | null = null;
  setInterval(() => { audio.volume = fade ? clipFadeGain(fade, audio.currentTime) : 1; }, 30);
  const item = (mediaId: string) => ({ id: `demo-${mediaId}`, name: media.find(entry => entry.id === mediaId)?.title ?? mediaId, kind: "audio" as const, libraryMediaId: mediaId });
  const state = (): PlaybackState => ({
    items: media.map(entry => item(entry.id)), recent: [], currentId: `demo-${currentMedia}`, libraryMediaId: currentMedia, time: audio.currentTime, duration: Number.isFinite(audio.duration) ? audio.duration : seconds,
    paused: audio.paused, loading: false, speed, volumeKeys, backward: 15, forward: 30, error, librarySupported: true, repeat, shuffle, abLoop, clipFadeSupported: true, audioAuditionReady: true, manualQueueSupported: false,
  });
  async function open(mediaId: string, time = 0) { currentMedia = mediaId; abLoop = null; audio.src = source(mediaId); audio.currentTime = time; await audio.play().catch(() => {}); }
  async function playback(command: PlaybackCommand) {
    if (command.type === "toggle") { if (audio.paused) await audio.play().catch(() => {}); else audio.pause(); }
    else if (command.type === "pause") { if (command.value) audio.pause(); else await audio.play().catch(() => {}); }
    else if (command.type === "seek") audio.currentTime = Math.max(0, command.time);
    else if (command.type === "volume-keys") volumeKeys = command.value;
    else if (command.type === "speed") { speed = command.value; audio.playbackRate = speed; }
    else if (command.type === "repeat") repeat = command.value;
    else if (command.type === "shuffle") shuffle = command.value;
    else if (command.type === "clip-fade") fade = command.value;
    else if (command.type === "ab-loop") abLoop = !abLoop ? { start: audio.currentTime } : abLoop.end === undefined ? { start: abLoop.start, end: Math.max(abLoop.start + 1, audio.currentTime) } : null;
    else if (command.type === "select" || command.type === "recent") await open(command.id.replace(/^demo-/, ""));
    return state();
  }
  const libraryState = () => ({ library: structuredClone(library), mediaId: currentMedia, recovery: null, playlistId: null });
  async function libraryCommand(command: LibraryCommand) {
    if (command.type === "save") {
      const id = command.id ?? `demo-${command.kind}-${Date.now()}`, next = { id, kind: command.kind, updatedAt: Date.now(), value: command.value } as LibraryRecord;
      library = validateLibrary({ ...library, records: [...library.records.filter(entry => entry.id !== id), next] });
    } else if (command.type === "save-marks") library = validateLibrary({ ...library, records: [...library.records, ...command.marks.map((mark, idx) => ({ id: `demo-${mark.kind}-${Date.now()}-${idx}`, ...mark, updatedAt: Date.now() }) as LibraryRecord)] });
    else if (command.type === "remove-bookmarks") library = { ...library, records: library.records.filter(entry => !command.ids.includes(entry.id)) };
    else if (command.type === "play") await open(command.mediaId, command.time ?? 0);
  }
  async function answer(body: { method: string; command?: unknown; request?: { type: string; command?: unknown } }): Promise<unknown> {
    if (body.method === "state") return state();
    if (body.method === "command") return playback(body.command as PlaybackCommand);
    if (body.method === "sleep") return state();
    if (body.method === "themes") return [];
    if (body.method === "encryption") return { status: "open" };
    if (body.method === "folder") { const folder = (body.request as { type: string }).type; return folder === "not-moved" ? { count: 0, reasons: {} } : folder === "profile" ? { path: "" } : { supported: false, configured: false, label: null, prompted: true, available: false }; }
    if (body.method === "library" && body.request) {
      const request = body.request;
      if (request.type === "state") return libraryState();
      if (request.type === "command") { await libraryCommand(request.command as LibraryCommand); return libraryState(); }
      if (request.type === "feeds") return { supported: true, operation: null, feeds: [] };
      if (request.type === "log") return { entries: [] };
      if (request.type === "youtube-cover") return { thumbnail: null };
      if (request.type === "storage-usage") return { items: [] };
      if (request.type === "maintenance") return { settings: { backup: 0, count: 7, days: 30 }, checkedAt: day, backups: [] };
      // The clip window with a made-up sound picture; the demo saves nothing.
      if (request.type === "clip") return (request.command as { type: string }).type === "waveform" ? { local: true, peaks: Array.from({ length: 240 }, (_, idx) => 0.2 + 0.6 * Math.abs(Math.sin(idx / 5) * Math.cos(idx / 17))) } : { job: null };
      if (request.type === "transcription") return { config: { executable: "", model: "", ffmpeg: "", language: "" }, job: null };
    }
    throw new Error("demo");
  }
  const realFetch = window.fetch.bind(window);
  window.fetch = async (input, init) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    if (!["/__player", "/__sources"].includes(new URL(url, location.href).pathname)) return realFetch(input, init);
    // The sources of the demo: no browser, no scripts and no downloads.
    if (new URL(url, location.href).pathname === "/__sources") return Response.json({ browser: { open: false, url: "", title: "" }, scripts: [], downloads: [] });
    try { return Response.json(await answer(JSON.parse(String(init?.body ?? "{}")))); }
    catch { console.warn("demo host: no answer for", String(init?.body ?? "").slice(0, 160)); return Response.json({ error: "demo" }, { status: 400 }); }
  };
  // Any text: the pretend host checks nothing, and the page never reaches the real host.
  window.shravanamBunHost = { token: "demo" };
  audio.addEventListener("error", () => { error = { code: "play" }; });
}
