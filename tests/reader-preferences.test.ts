import { expect, test } from "bun:test";
import { mkdir, mkdtemp } from "node:fs/promises";
import { join, resolve } from "node:path";
import { automaticSubtitleLanguages, languageOptions, normalizeSubtitlePreferences, preferredSubtitleTracks, primarySubtitleLanguage, subtitleLanguageLabel } from "../src/subtitle-preferences";
import { validLibraryCommand, validLibrarySave } from "../src/library";
import { languagePreference, resolveAppLanguage } from "../src/app-language";
import { defaultSettings, type Library } from "../src/data/model";
import { collectPlayback, newAndroidRecords, putPrimary } from "../src/data/android-records";
import { openLibraryStore } from "./open-library";

test("app language follows the first supported device locale until explicitly changed", () => {
  expect(resolveAppLanguage("auto", ["fi-FI", "ru-RU", "en-US"])).toBe("ru");
  expect(resolveAppLanguage("auto", ["en-GB", "ru-RU"])).toBe("en");
  expect(resolveAppLanguage("auto", ["fi-FI"])).toBe("en");
  expect(resolveAppLanguage("en", ["ru-RU"])).toBe("en");
  expect(languagePreference("es")).toBe("auto");
});

test("automatic subtitle hints keep device order, merge repeated regions and fall back to English", () => {
  expect(automaticSubtitleLanguages(["uk-UA", "ru-RU", "uk", "fi-FI", "und", "all"])).toEqual(["uk", "ru", "fi", "en"]);
  expect(automaticSubtitleLanguages(["", "und"])).toEqual(["en"]);
  expect(automaticSubtitleLanguages(["fi", "uk", "ru", "sv", "ja", "pt", "de"])).toEqual(["fi", "uk", "ru", "sv", "ja", "pt"]);
});

test("subtitle preferences keep a bounded ordered list and put preferred tracks first", () => {
  expect(normalizeSubtitlePreferences({ preferred: ["RU", "en", "ru", "all", "bad code"] })).toEqual({ preferred: ["ru", "en"] });
  expect(primarySubtitleLanguage(normalizeSubtitlePreferences(null, "uk-UA"))).toBe("uk");
  expect(languageOptions(["ru", "en"], ["de", "en"]).map(option => option.value)).toEqual(["ru", "en", "de"]);
  const tracks = [{ id: "de", value: { language: "de" } }, { id: "en", value: { language: "en-US" } }, { id: "ru", value: { language: "ru" } }];
  expect(preferredSubtitleTracks(tracks, ["ru", "en"]).map(track => track.id)).toEqual(["ru", "en"]);
  expect(preferredSubtitleTracks(tracks, ["ru"], false, "de").map(track => track.id)).toEqual(["ru", "de"]);
  expect(preferredSubtitleTracks(tracks, ["fr"]).map(track => track.id)).toEqual(["de"]);
  expect(preferredSubtitleTracks(tracks, ["ru"], true).map(track => track.id)).toEqual(["ru", "de", "en"]);
});

test("metadata commands permit title, album and bounded covers while preserving media identity", () => {
  const media = { id: "media-a", kind: "media" as const, updatedAt: 0, value: { title: "Old", mediaType: "audio" as const, file: { name: "Book.mp3", size: 123, lastModified: 0 }, sourceId: null } };
  const library: Library = { schemaVersion: 1, records: [media] };
  const command = { type: "save" as const, kind: "media" as const, id: media.id, value: { ...media.value, title: "New" } };
  expect(validLibraryCommand(command)).toBe(true);
  expect(validLibrarySave(library, command)).toBe(true);
  const editedAlbum = { ...command, value: { ...command.value, album: "My album" } };
  expect(validLibraryCommand(editedAlbum)).toBe(true);
  expect(validLibrarySave(library, editedAlbum)).toBe(true);
  expect(validLibraryCommand({ ...editedAlbum, value: { ...editedAlbum.value, album: "two\nlines" } })).toBe(false);
  expect(validLibraryCommand({ ...command, id: undefined })).toBe(false);
  expect(validLibrarySave(library, { ...command, value: { ...command.value, file: null } })).toBe(false);
  expect(validLibrarySave(library, { ...command, value: { ...command.value, mediaType: "video" } })).toBe(false);
  expect(validLibraryCommand({ type: "save", kind: "image", value: { targetId: media.id, role: "cover", dataUrl: "data:image/png;base64," + btoa("\x89PNG\r\n\x1a\n") } })).toBe(true);
  expect(validLibraryCommand({ type: "save", kind: "image", value: { targetId: media.id, role: "cover", dataUrl: "data:image/svg+xml;base64," + btoa("<svg/>") } })).toBe(false);
});

test("edited titles and albums survive Android checkpoints and descriptor title changes", async () => {
  const store = newAndroidRecords();
  const file = { id: "a".repeat(64), name: "Original", kind: "video" as const, url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ", position: 10, duration: 100, completed: false };
  const sample = { currentId: file.id, files: [file], settings: defaultSettings, history: [] };
  await collectPlayback(store, sample, 1);
  const media = store.library.records.find(record => record.kind === "media")!;
  expect(media.kind).toBe("media");
  if (media.kind !== "media") throw new Error("Missing media");
  await collectPlayback(store, { ...sample, files: [{ ...file, name: "New descriptor" }] }, 2);
  expect(store.library.records.find(record => record.id === media.id)?.value).toMatchObject({ title: "New descriptor" });
  putPrimary(store.library, { ...media, value: { ...media.value, title: "My title", album: "My album" } });
  await collectPlayback(store, { ...sample, files: [{ ...file, name: "Third descriptor", position: 25 }] }, 3);
  expect(store.library.records.find(record => record.id === media.id)?.value).toMatchObject({ title: "My title", album: "My album" });
  expect(store.library.records.find(record => record.kind === "progress")?.value).toMatchObject({ position: 25 });
});

test("edited desktop titles and albums survive source refresh and a store restart", async () => {
  await mkdir(resolve("tmp"), { recursive: true });
  const directory = await mkdtemp(join(resolve("tmp"), "reader-metadata-"));
  const store = await openLibraryStore(directory);
  const source = { key: "youtube-test", title: "Original", url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ", kind: "video" };
  const binding = await store.bindSource(source);
  await store.bindSource({ ...source, title: "New descriptor" });
  const media = store.snapshot().records.find(record => record.id === binding.mediaId)!;
  expect(media.value.title).toBe("New descriptor");
  await store.put("media", { ...media.value, title: "My title", album: "My album" }, media.id);
  await store.bindSource({ ...source, title: "Third descriptor" });
  const reopened = await openLibraryStore(directory);
  await reopened.bindSource({ ...source, title: "Fourth descriptor" });
  expect(reopened.snapshot().records.find(record => record.id === binding.mediaId)?.value).toMatchObject({ title: "My title", album: "My album" });
});

test("an undetected transcript language has a clear name instead of und or root", () => {
  for (const code of ["und", "root", "UND"]) { expect(subtitleLanguageLabel(code, true)).toBe("Язык не определён"); expect(subtitleLanguageLabel(code)).toBe("Language not detected"); }
  expect(languageOptions(["ru"], ["und"], true).map(option => option.label)).toContain("Язык не определён");
  expect(subtitleLanguageLabel("en")).toBe("English");
});
