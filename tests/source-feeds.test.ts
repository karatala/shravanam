import { expect, test } from "bun:test";
import { applyFeedPage, feedAddress, feedArguments, feedDigest, feedImportCommand, feedTitleLanguage, isCollectionLink, newFeedLocalState, parseFeedPage, sourceFeeds, validFeedCommand } from "../src/source-feeds";
import { androidSourceFeeds } from "../src/android-source-feeds-runtime";
import { collectPlayback, newAndroidRecords } from "../src/data/android-records";
import { defaultFeedSubscription, feedPageSize, maxFeedItems } from "../src/source-feed-types";
import { feedDownloadKey, readFeedLocal, sourceFeedPolicy, type FeedAction } from "../src/source-feed-engine";
import { canonical, validateLibrary, type Library } from "../src/data/model";
import { encodeArchive, decodeArchive } from "../src/data/archive";

const listId = "PL0123456789ABCDE", url = `https://www.youtube.com/playlist?list=${listId}`;
const video = (index: number) => "v" + String(index).padStart(10, "0");
const watch = (index: number) => `https://www.youtube.com/watch?v=${video(index)}`;
function raw(indices: number[], total = indices.length) { return { id: listId, title: "Source list", playlist_count: total, entries: indices.map(index => ({ id: video(index), title: `Recording ${index}` })) }; }
function harness() {
  let library: Library = { schemaVersion: 1, records: [] }, local = newFeedLocalState(), now = 1000;
  return {
    get library() { return library; }, set library(value: Library) { library = value; }, get local() { return local; }, set now(value: number) { now = value; },
    send(action: FeedAction) { const result = sourceFeedPolicy(library, local, action, now++); library = result.library; local = result.local; return result; },
    import(indices = [1], subscription = { ...defaultFeedSubscription }) { this.send({ type: "public", command: { type: "import", url, subscription } }); return this.finish(raw(indices)); },
    finish(page: unknown) { const id = local.operation!.id; this.send({ type: "claim", id }); return this.send({ type: "complete", id, raw: page }); },
    refresh(indices: number[]) { const sourceId = sourceFeeds(library)[0].id; this.send({ type: "public", command: { type: "refresh", sourceId } }); return this.finish(raw(indices)); },
  };
}
test("feed addresses and extractor arguments stay canonical, bounded and separate from single videos", () => {
  expect(feedAddress(`https://m.youtube.com/playlist?list=${listId}&feature=shared`).url).toBe(url);
  expect(feedAddress(`https://www.youtube.com/watch?v=${video(1)}&list=${listId}&index=3&t=22`).url).toBe(url);
  expect(feedAddress(`https://youtu.be/${video(1)}?list=${listId}&si=share`).url).toBe(url);
  expect(() => feedAddress(`https://www.youtube.com/watch?v=${video(1)}`)).toThrow();
  expect(() => feedAddress(`https://youtu.be/${video(1)}`)).toThrow();
  expect(() => feedAddress(`https://www.youtube.com/watch?v=${video(1)}&list=${listId}&list=${listId}`)).toThrow();
  expect(isCollectionLink(`https://www.youtube.com/watch?v=${video(1)}&list=bad`)).toBe(true);
  expect(isCollectionLink(`https://www.youtube.com/watch?v=${video(1)}`)).toBe(false);
  expect(isCollectionLink(`https://www.youtube.com.evil/watch?v=${video(1)}&list=${listId}`)).toBe(false);
  expect(feedAddress("https://www.youtube.com/@example/featured")).toMatchObject({ kind: "channel", url: "https://www.youtube.com/@example/videos" });
  for (const address of ["ftp://www.youtube.com/@example", "https://www.youtube.com.evil/@example", "https://user@www.youtube.com/@example", "https://www.youtube.com:443/@example", watch(1), `${url}&list=${listId}`, "https://www.youtube.com/@bad%2Fname"]) expect(() => feedAddress(address)).toThrow();
  const args = feedArguments(url, 100); expect(args).toContain("--flat-playlist"); expect(args).toContain("--skip-download"); expect(args.slice(-5)).toEqual(["--playlist-start", "101", "--playlist-end", "200", url]);
  expect(() => feedArguments(url, maxFeedItems)).toThrow(); expect(validFeedCommand({ type: "import", url, subscription: defaultFeedSubscription, headers: {} })).toBe(false);
  expect(validFeedCommand({ type: "configure", sourceId: "source", subscription: { ...defaultFeedSubscription, intervalHours: 0 } })).toBe(false);
});
test("library playlist intake only imports metadata without implicit subscription or downloads", () => {
  const session = harness(), command = feedImportCommand(`https://www.youtube.com/watch?v=${video(1)}&list=${listId}`);
  expect(command.url).toBe(url);
  expect(command.subscription).toMatchObject({ enabled: false, autoDownload: "off" });
  expect(validFeedCommand(command)).toBe(true);
  session.send({ type: "public", command });
  session.finish(raw([1, 2]));
  expect(sourceFeeds(session.library)[0].value.feed!.subscription.enabled).toBe(false);
  expect(session.local.pending).toEqual([]);
  expect(session.library.records.filter(record => record.kind === "playlist")).toHaveLength(1);
  expect(session.library.records.some(record => record.kind === "progress" || record.kind === "history")).toBe(false);
});

test("page parsing checks source identity and retains pagination across unavailable or duplicate entries", () => {
  const page = parseFeedPage({ ...raw([1, 2, 3, 4, 1], 6), entries: [raw([1]).entries[0], null, { id: video(3), title: "[Private video]" }, { id: video(4), title: "Live", live_status: "is_live" }, raw([1]).entries[0]] }, url, 0);
  expect(page.items).toEqual([{ url: watch(1), title: "Recording 1", index: 1 }]); expect(page.nextOffset).toBe(5); expect(page.count).toBe(5);
  expect(() => parseFeedPage({ ...raw([1]), id: "another-playlist" }, url, 0)).toThrow(); expect(() => parseFeedPage(raw(Array.from({ length: feedPageSize + 1 }, (_, index) => index)), url, 0)).toThrow();
  const channelId = "UC" + "a".repeat(22), channel = parseFeedPage({ ...raw([1]), id: channelId, channel_id: channelId }, "https://www.youtube.com/@example/videos", 0);
  expect(channel.url).toBe(`https://www.youtube.com/channel/${channelId}/videos`); expect(() => parseFeedPage({ ...raw([1]), channel_id: "UC" + "b".repeat(22) }, channel.url, 0)).toThrow();
});
test("feed import keeps the reported duration until the recording is opened and never replaces a saved one", () => {
  const withDuration = (seconds: unknown) => ({ ...raw([1]), entries: [{ ...raw([1]).entries[0], duration: seconds }] });
  expect(parseFeedPage(withDuration(3725), url, 0).items[0].duration).toBe(3725);
  expect(parseFeedPage(withDuration("3725"), url, 0).items[0].duration).toBeUndefined();
  expect(parseFeedPage(withDuration(-1), url, 0).items[0].duration).toBeUndefined();
  let library: Library = { schemaVersion: 1, records: [] };
  library = applyFeedPage(library, parseFeedPage(raw([1]), url, 0), defaultFeedSubscription, null, 3).library;
  const media = () => library.records.find(record => record.kind === "media")!.value as { duration?: number };
  expect(media().duration).toBeUndefined();
  library = applyFeedPage(library, parseFeedPage(withDuration(3725), url, 0), null, null, 4).library;
  expect(media().duration).toBe(3725);
  library = applyFeedPage(library, parseFeedPage(withDuration(100), url, 0), null, null, 5).library;
  expect(media().duration).toBe(3725);
  expect(() => validateLibrary({ ...library, records: library.records.map(record => record.kind === "media" ? { ...record, value: { ...record.value, duration: 0 } } : record) })).toThrow();
});
test("initial imports continue bounded pages with new operation IDs and never download the existing catalogue", () => {
  const session = harness(); session.send({ type: "public", command: { type: "import", url, subscription: { ...defaultFeedSubscription, autoDownload: "audio" } } });
  const firstId = session.local.operation!.id, first = session.finish(raw(Array.from({ length: 100 }, (_, index) => index), 101));
  expect(first.pending).toHaveLength(0); expect(first.operation?.status).toBe("queued"); expect(first.operation!.id).toBeGreaterThan(firstId); expect(first.operation!.offset).toBe(100);
  const second = session.finish(raw([100], 101)); expect(second.pending).toHaveLength(0); expect(second.operation?.status).toBe("complete"); expect(sourceFeeds(session.library)[0].value.feed!.items).toHaveLength(101);
});
test("refreshing deduplicates recordings, preserves manual titles/order and never revives deletions", () => {
  const session = harness(); session.import([1, 2]);
  const feed = sourceFeeds(session.library)[0], list = session.library.records.find(record => record.id === feed.value.feed!.playlistId)!;
  const first = session.library.records.find(record => record.kind === "media" && record.value.sourceId === "s-" + feedDigest(watch(1)))!;
  session.library = validateLibrary({ ...session.library, records: session.library.records.map(record => record.id === first.id && record.kind === "media" ? { ...record, value: { ...record.value, title: "My complete title" } } : record.id === list.id && record.kind === "playlist" ? { ...record, value: { ...record.value, title: "My order", mediaIds: record.value.mediaIds.slice().reverse() } } : record) });
  const refresh = session.refresh([1, 2, 3]); expect(refresh.library.records.find(record => record.id === first.id)?.value).toMatchObject({ title: "My complete title" }); expect(refresh.library.records.find(record => record.id === list.id)?.value).toEqual({ ...list.value, title: "My order", mediaIds: (list.kind === "playlist" ? list.value.mediaIds : []).slice().reverse() });
  const count = session.library.records.length; session.refresh([1, 2, 3]); expect(session.library.records).toHaveLength(count);
  const device = "d" + "a".repeat(32), sourceId = "s-" + feedDigest(watch(4));
  session.library = validateLibrary({ ...session.library, tombstones: [{ id: sourceId, kind: "source", deletedAt: 2, revision: { changeId: device + "-1", clock: { [device]: 1 } } }] });
  session.refresh([1, 2, 3, 4]); expect(session.library.records.some(record => record.id === sourceId)).toBe(false); expect(session.library.records.some(record => record.kind === "media" && record.value.sourceId === sourceId)).toBe(false);
});
test("refresh updates imported titles in the requested language and preserves renamed recordings", () => {
  const session = harness();
  session.import([1, 2]);
  const sourceId = sourceFeeds(session.library)[0].id;
  const renamedId = "m-" + feedDigest(watch(1));
  session.library = { ...session.library, records: session.library.records.map(record => record.kind === "media" && record.id === renamedId
    ? { ...record, value: { ...record.value, title: "My title" } } : record) };
  session.send({ type: "public", command: { type: "refresh", sourceId, titleLanguage: "ru" } });
  const page = raw([1, 2]);
  page.entries[0].title = "Предисловие"; page.entries[1].title = "Глава первая";
  session.finish(page);
  expect(session.library.records.filter(record => record.kind === "media").map(record => record.value.title)).toEqual(["My title", "Глава первая"]);
  const later = sourceFeedPolicy(session.library, JSON.parse(JSON.stringify(session.local)), { type: "due" }, 48 * 3600000, "en-US");
  expect(later.operation?.titleLanguage).toBe("ru");
  expect(feedArguments(url, 0, later.operation?.titleLanguage)).toContain("youtube:lang=ru");
  expect(feedTitleLanguage("zh-Hant")).toBe("zh-TW");
  expect(feedTitleLanguage("sa")).toBeUndefined();
  expect(validFeedCommand({ type: "refresh", sourceId, titleLanguage: "ru;skip=web" })).toBe(false);
});
test("Android native playlist imports use the same preferred metadata language as Library", () => {
  const result = androidSourceFeeds({ store: null, deviceId: "d" + "0".repeat(32), locale: "en-US", languages: ["sa", "ru"], now: 1,
    action: { type: "public", command: feedImportCommand(url) } });
  expect(result.arguments).toContain("youtube:lang=ru");
  expect(result.operation?.titleLanguage).toBe("ru");
});
test("Android playback keeps imported titles when a cached descriptor uses a different language", async () => {
  const session = harness(); session.import();
  const store = newAndroidRecords(); store.library = session.library;
  const file = { id: "c".repeat(64), url: watch(1), name: "Другое название", kind: "video" as const, position: 0, duration: 22, completed: false };
  await collectPlayback(store, { currentId: file.id, files: [file], history: [], settings: { speed: 1, backward: 15, forward: 30 } }, 5000);
  expect(store.library.records.find(record => record.kind === "media")?.value).toMatchObject({ title: "Recording 1" });
  expect(store.library.records.find(record => record.kind === "source" && record.value.url === file.url)?.value).toMatchObject({ title: "Recording 1" });
});
test("new automatic downloads survive reload, deduplicate and acknowledge only the accepted job", () => {
  const session = harness(); session.import([1], { ...defaultFeedSubscription, autoDownload: "audio" }); expect(session.local.pending).toHaveLength(0);
  session.refresh([1, 2, 3]); expect(session.local.pending.map(item => item.url).sort()).toEqual([watch(2), watch(3)]);
  const restored = readFeedLocal(JSON.parse(JSON.stringify(session.local))); expect(restored.pending).toEqual(session.local.pending); session.refresh([1, 2, 3]); expect(session.local.pending).toHaveLength(2);
  const accepted = session.local.pending[0]; session.send({ type: "ack-download", download: accepted }); expect(session.local.pending).toHaveLength(1); expect(session.local.pending.some(item => feedDownloadKey(item) === feedDownloadKey(accepted))).toBe(false);
  session.send({ type: "ack-download", download: accepted }); expect(session.local.pending).toHaveLength(1);
  const sourceId = sourceFeeds(session.library)[0].id; session.send({ type: "public", command: { type: "configure", sourceId, subscription: { ...defaultFeedSubscription, enabled: false, autoDownload: "audio" } } }); expect(session.local.pending).toHaveLength(0);
});
test("cancel, guarded completion and bounded network retry reject stale results without changing input state", () => {
  const session = harness(); session.import(); const sourceId = sourceFeeds(session.library)[0].id; session.send({ type: "public", command: { type: "refresh", sourceId } }); let id = session.local.operation!.id;
  session.send({ type: "claim", id }); session.send({ type: "public", command: { type: "cancel" } }); const before = canonical(session.library);
  expect(() => session.send({ type: "complete", id, raw: raw([1, 2]) })).toThrow(); expect(canonical(session.library)).toBe(before); expect(session.send({ type: "recover" }).operation?.status).toBe("cancelled");
  session.send({ type: "public", command: { type: "refresh", sourceId } }); id = session.local.operation!.id; session.send({ type: "claim", id });
  session.library = validateLibrary({ ...session.library, records: session.library.records.map(record => record.id === sourceId && record.kind === "source" ? { ...record, value: { ...record.value, feed: { ...record.value.feed!, subscription: { ...defaultFeedSubscription, enabled: false } } } } : record) });
  expect(() => session.send({ type: "complete", id, raw: raw([1, 2]) })).toThrow();
  const retry = harness(); retry.send({ type: "public", command: { type: "import", url, subscription: defaultFeedSubscription } }); const job = retry.local.operation!.id;
  for (let attempt = 1; attempt <= 3; attempt++) { retry.send({ type: "claim", id: job }); const failed = retry.send({ type: "fail", id: job, code: "network" }); expect(failed.operation!.attempts).toBe(attempt); if (attempt < 3) { expect(failed.operation!.status).toBe("queued"); expect(() => retry.send({ type: "claim", id: job })).toThrow(); retry.now = failed.operation!.retryAt; } else expect(failed.operation!.status).toBe("failed"); }
  expect(() => retry.send({ type: "claim", id: job })).toThrow();
});
test("source removal stops subscription work but retains imported media and portable playlist references", async () => {
  const session = harness(); session.import([1, 2]); const sourceId = sourceFeeds(session.library)[0].id;
  const archive = await encodeArchive(session.library); expect((await decodeArchive(archive)).payload).toEqual(session.library);
  const count = session.library.records.length; session.now = 25 * 3600000; expect(session.send({ type: "due" }).operation?.automatic).toBe(true);
  session.send({ type: "public", command: { type: "remove", sourceId } }); expect(sourceFeeds(session.library)).toHaveLength(0); expect(session.library.records).toHaveLength(count); expect(session.local.operation?.status).toBe("cancelled"); expect(session.send({ type: "due" }).scheduled).toBe(false);
  expect(validateLibrary(session.library)).toEqual(session.library);
});
test("automatic refresh continues complete playlists and channels stop once a known entry appears", () => {
  const playlist = harness(); playlist.import([1]); playlist.now = 25 * 3600000; playlist.send({ type: "due" });
  const running = playlist.local.operation!.id, page = playlist.finish(raw(Array.from({ length: 100 }, (_, index) => index + 1), 101));
  expect(page.operation?.status).toBe("queued"); expect(page.operation!.id).toBeGreaterThan(running); expect(page.operation!.automatic).toBe(true); playlist.finish(raw([101], 101)); expect(playlist.local.operation!.status).toBe("complete");
  const channel = harness(), channelId = "UC" + "c".repeat(22), channelPage = (indices: number[], total: number) => ({ ...raw(indices, total), id: channelId, channel_id: channelId });
  channel.send({ type: "public", command: { type: "import", url: "https://www.youtube.com/@channel", subscription: { ...defaultFeedSubscription, autoDownload: "audio" } } }); channel.finish(channelPage([1], 1));
  channel.now = 25 * 3600000; channel.send({ type: "due" }); channel.finish(channelPage(Array.from({ length: 100 }, (_, index) => index + 200), 202)); expect(channel.local.operation?.status).toBe("queued"); expect(channel.local.pending).toHaveLength(100);
  channel.finish(channelPage([1, ...Array.from({ length: 99 }, (_, index) => index + 300)], 202)); expect(channel.local.operation?.status).toBe("complete"); expect(channel.local.pending).toHaveLength(199);
});
test("local work state rejects duplicate pending jobs and worker facts cannot be sent as public commands", () => {
  const session = harness(); session.import([1], { ...defaultFeedSubscription, autoDownload: "audio" }); session.refresh([1, 2]);
  expect(() => readFeedLocal({ ...session.local, pending: [...session.local.pending, session.local.pending[0]] })).toThrow();
  expect(() => readFeedLocal({ ...session.local, operation: { ...session.local.operation, attempts: 4 } })).toThrow();
  expect(validFeedCommand({ type: "complete", id: session.local.operation!.id, raw: raw([1]) })).toBe(false);
  expect(validFeedCommand({ type: "ack-download", download: session.local.pending[0] })).toBe(false);
  const state = session.send({ type: "state" }).state; expect(state.operation?.expected).toBeNull(); expect(state.operation?.subscription).toBeNull();
});
test("an explicit retry restarts a failed page without replacing guarded subscription settings", () => {
  const session = harness(); session.import([1]); const sourceId = sourceFeeds(session.library)[0].id;
  session.send({ type: "public", command: { type: "refresh", sourceId } }); const id = session.local.operation!.id;
  session.send({ type: "claim", id }); session.send({ type: "fail", id, code: "format" }); expect(session.local.operation?.status).toBe("failed");
  const retry = session.send({ type: "retry", id }); expect(retry.operation?.status).toBe("queued"); expect(retry.operation?.offset).toBe(0); expect(retry.operation?.attempts).toBe(0); session.finish(raw([1, 2])); expect(sourceFeeds(session.library)[0].value.feed!.items).toHaveLength(2);
  expect(() => session.send({ type: "retry", id })).toThrow();
});
function concurrentFeedFixture() {
  const session = harness(); session.import([1]); const source = sourceFeeds(session.library)[0], playlist = session.library.records.find(record => record.id === source.value.feed!.playlistId)!;
  if (playlist.kind !== "playlist") throw new Error("Missing test playlist");
  const firstDevice = "d" + "a".repeat(32), secondDevice = "d" + "b".repeat(32);
  const alternativeSource = { ...structuredClone(source), updatedAt: source.updatedAt + 1, revision: { changeId: secondDevice + "-1", clock: { [secondDevice]: 1 } } }; alternativeSource.value.title = "Other device source"; alternativeSource.value.feed!.subscription.intervalHours = 6;
  const alternativePlaylist = { ...structuredClone(playlist), updatedAt: playlist.updatedAt + 1, revision: { changeId: secondDevice + "-2", clock: { [secondDevice]: 2 } }, value: { ...playlist.value, title: "Other device playlist" } };
  session.library = validateLibrary({ ...session.library, records: [...session.library.records.map(record => record.id === source.id ? { ...record, revision: { changeId: firstDevice + "-1", clock: { [firstDevice]: 1 } } } : record.id === playlist.id ? { ...record, revision: { changeId: firstDevice + "-2", clock: { [firstDevice]: 2 } } } : record), alternativeSource, alternativePlaylist] });
  return { session, sourceId: source.id, playlistId: playlist.id, alternativeSource, alternativePlaylist };
}
test("configure and remove affect only the primary feed and cannot reactivate a preserved alternative", () => {
  const { session, sourceId, alternativeSource, alternativePlaylist } = concurrentFeedFixture();
  session.send({ type: "public", command: { type: "configure", sourceId, subscription: { ...defaultFeedSubscription, enabled: false } } });
  expect(sourceFeeds(session.library)).toHaveLength(1); expect(sourceFeeds(session.library)[0].value.feed!.subscription.enabled).toBe(false);
  expect(session.library.records.filter(record => record.id === sourceId)[1]).toEqual(alternativeSource);
  session.send({ type: "public", command: { type: "remove", sourceId } }); expect(sourceFeeds(session.library)).toHaveLength(0);
  expect(session.library.records.filter(record => record.id === sourceId)[1]).toEqual(alternativeSource); expect(session.library.records.find(record => record.revision?.changeId === alternativePlaylist.revision.changeId)).toEqual(alternativePlaylist);
  session.now = 48 * 3600000; const idle = session.send({ type: "due" }); expect(idle.state.feeds).toHaveLength(0); expect(idle.scheduled).toBe(false);
});
test("page upsert updates primary source and playlist without dropping concurrent variants", () => {
  const { session, sourceId, playlistId, alternativeSource, alternativePlaylist } = concurrentFeedFixture();
  session.refresh([1, 2]); const sources = session.library.records.filter(record => record.id === sourceId), playlists = session.library.records.filter(record => record.id === playlistId);
  expect(sources).toHaveLength(2); expect(playlists).toHaveLength(2); expect(sources[1]).toEqual(alternativeSource); expect(playlists[1]).toEqual(alternativePlaylist);
  expect(sources[0].kind === "source" && sources[0].value.feed!.items.length).toBe(2); expect(playlists[0].kind === "playlist" && playlists[0].value.mediaIds.length).toBe(2);
  expect(validateLibrary(session.library)).toEqual(session.library);
});
test("inactive source or media variants cannot bind an imported video to a different active recording", () => {
  const source = (id: string, address: string, updatedAt = 1) => ({ id, kind: "source" as const, updatedAt, value: { title: "Manual source", url: address, sourceType: "video" as const } });
  const media = (id: string, sourceId: string, updatedAt = 1) => ({ id, kind: "media" as const, updatedAt, value: { title: "Manual recording", mediaType: "video" as const, file: null, sourceId } });
  const expectedMedia = "m-" + feedDigest(watch(1)), expectedSource = "s-" + feedDigest(watch(1));
  const fixtures = [
    { records: [source("shared-source", watch(99)), source("shared-source", watch(1), 2), media("manual-media", "shared-source")], expectedSource },
    { records: [source("target-source", watch(1)), source("other-source", watch(99)), media("shared-media", "other-source"), media("shared-media", "target-source", 2)], expectedSource: "target-source" },
  ];
  for (const fixture of fixtures) {
    const library = validateLibrary({ schemaVersion: 1, records: fixture.records }), original = structuredClone(library);
    const result = applyFeedPage(library, parseFeedPage(raw([1]), url, 0), defaultFeedSubscription, null, 3), feed = sourceFeeds(result.library)[0];
    expect(feed.value.feed!.items[0].mediaId).toBe(expectedMedia);
    expect(result.library.records.find(record => record.id === expectedMedia)?.value).toMatchObject({ sourceId: fixture.expectedSource });
    expect(result.library.records.slice(0, original.records.length)).toEqual(original.records); expect(library).toEqual(original);
  }
});
test("deterministic feed, source and media ID collisions never overwrite an existing recording", () => {
  const fixtures: Library[] = [
    { schemaVersion: 1, records: [{ id: "s-" + feedDigest(watch(1)), kind: "source", updatedAt: 1, value: { title: "My unrelated source", url: watch(99), sourceType: "video" } }] },
    { schemaVersion: 1, records: [{ id: "m-" + feedDigest(watch(1)), kind: "media", updatedAt: 1, value: { title: "My local file", mediaType: "audio", file: null, sourceId: null } }] },
    { schemaVersion: 1, records: [{ id: "s-feed-" + feedDigest(url), kind: "source", updatedAt: 1, value: { title: "My source", url: watch(99), sourceType: "video" } }] },
    { schemaVersion: 1, records: [{ id: "pl-feed-" + feedDigest(url), kind: "playlist", updatedAt: 1, value: { title: "My playlist", mediaIds: [] } }] },
  ];
  for (const fixture of fixtures) {
    const library = validateLibrary(fixture), original = structuredClone(library);
    expect(() => applyFeedPage(library, parseFeedPage(raw([1]), url, 0), defaultFeedSubscription, null, 3)).toThrow(); expect(library).toEqual(original);
  }
});
