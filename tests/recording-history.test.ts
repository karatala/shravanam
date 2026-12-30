import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { captureRecords, historyJoinMs, RecordingHistory, recordChanges, revertCommands } from "../src/recording-history";
import { validSleepCommand } from "../src/sleep";
import type { LibraryRecord } from "../src/data/model";
import type { LibraryCommand } from "../src/library";

const bookmark = (id: string, time: number, label = ""): LibraryRecord => ({ id, kind: "bookmark", value: { mediaId: "media", time, label } } as LibraryRecord);
const media = (title: string, author?: string): LibraryRecord => ({ id: "media", kind: "media", value: { title, ...(author ? { author } : {}), mediaType: "audio", file: null, sourceId: null } } as unknown as LibraryRecord);

/** A small library that applies the commands of the history, as the library host does. */
function fakeLibrary(start: LibraryRecord[]) {
  let records = start.map(record => structuredClone(record)), sequence = 0;
  const apply = async (command: LibraryCommand) => {
    if (command.type === "remove-bookmarks") records = records.filter(record => !command.ids.includes(record.id));
    else if (command.type === "save-marks") records = [...records, ...command.marks.map(mark => ({ id: `new-${++sequence}`, ...structuredClone(mark) }) as LibraryRecord)];
    else if (command.type === "save") {
      const id = command.id ?? `new-${++sequence}`, next = { id, kind: command.kind, value: structuredClone(command.value) } as LibraryRecord;
      records = records.some(record => record.id === id) ? records.map(record => record.id === id ? next : record) : [...records, next];
    }
  };
  return { apply, get records() { return records; }, set records(value) { records = value; } };
}

describe("one history for each recording", () => {
  test("steps of several tabs undo in the reverse order and name their tab", async () => {
    const history = new RecordingHistory(), done: string[] = [];
    history.push("media", { tab: "note", key: "note", sets: true, undo: () => done.push("note back"), redo: () => done.push("note again") }, 1000);
    history.push("media", { tab: "marks", key: "", undo: () => done.push("marks back"), redo: () => done.push("marks again") }, 1100);
    history.push("media", { tab: "fx", key: "fx", sets: true, undo: () => done.push("fx back"), redo: () => done.push("fx again") }, 5000);
    expect((await history.move("media"))?.tab).toBe("fx");
    expect((await history.move("media"))?.tab).toBe("marks");
    expect((await history.move("media", true))?.tab).toBe("marks");
    expect((await history.move("media"))?.tab).toBe("marks");
    expect((await history.move("media"))?.tab).toBe("note");
    expect(done).toEqual(["fx back", "marks back", "marks again", "marks back", "note back"]);
    expect(history.canUndo("media")).toBe(false);
    expect(history.canRedo("media")).toBe(true);
  });

  test("quick typing in one field joins one step, which keeps the first Undo and the last Redo", async () => {
    const history = new RecordingHistory();
    let text = "";
    const edit = (before: string, after: string, at: number) => { history.push("media", { tab: "about", key: "media:description", sets: true, undo: () => { text = before; }, redo: () => { text = after; } }, at); text = after; };
    edit("", "a", 1000); edit("a", "ab", 1000 + historyJoinMs - 1); edit("ab", "abc", 1000 + historyJoinMs * 2 - 2);
    edit("abc", "abc d", 1000 + historyJoinMs * 5);
    await history.move("media");
    expect(text).toBe("abc");
    await history.move("media");
    expect(text).toBe("");
    expect(history.canUndo("media")).toBe(false);
    await history.move("media", true);
    expect(text).toBe("abc");
  });

  test("another field, a break or Undo starts a new step", async () => {
    const history = new RecordingHistory(), step = (key: string, at: number) => history.push("media", { tab: "about", key, sets: true, undo: () => undefined, redo: () => undefined }, at);
    step("title", 1000); step("author", 1001); step("author", 1002); history.breakGroup("media"); step("author", 1003);
    await history.move("media"); await history.move("media", true); step("author", 1004);
    let count = 0;
    while (await history.move("media")) count++;
    expect(count).toBe(4);
  });

  test("each recording has its own history, and a new step clears Redo", async () => {
    const history = new RecordingHistory(), noop = () => undefined;
    history.push("first", { tab: "note", key: "", undo: noop, redo: noop });
    history.push("second", { tab: "note", key: "", undo: noop, redo: noop });
    await history.move("first");
    expect(history.canRedo("first")).toBe(true);
    expect(history.canUndo("second")).toBe(true);
    history.push("first", { tab: "note", key: "", undo: noop, redo: noop });
    expect(history.canRedo("first")).toBe(false);
  });
});

describe("record changes are undone without overwriting other changes", () => {
  test("Undo of a removal saves the record again, and Redo removes it again once", async () => {
    const library = fakeLibrary([media("Book"), bookmark("one", 10, "A"), bookmark("two", 20)]), history = new RecordingHistory();
    await captureRecords({ mediaId: "media", tab: "marks", records: () => library.records, apply: library.apply, history }, () => library.apply({ type: "remove-bookmarks", ids: ["one"] }));
    await history.move("media");
    expect(library.records.filter(record => record.kind === "bookmark").map(record => (record.value as { label: string }).label).sort()).toEqual(["", "A"]);
    await history.move("media", true);
    expect(library.records.filter(record => record.kind === "bookmark")).toHaveLength(1);
    await history.move("media");
    await history.move("media");
    expect(library.records.filter(record => record.kind === "bookmark")).toHaveLength(2);
  });

  test("a change from another device in the meantime stays after Undo", async () => {
    const library = fakeLibrary([media("Book", "Author")]), history = new RecordingHistory();
    await captureRecords({ mediaId: "media", tab: "about", records: () => library.records, apply: library.apply, history }, () => library.apply({ type: "save", kind: "media", id: "media", value: { ...(library.records[0]!.value as object), title: "Book 2" } } as LibraryCommand));
    // The exchange brings a new author from another device.
    library.records = library.records.map(record => record.kind === "media" ? { ...record, value: { ...record.value, author: "Other device" } } as LibraryRecord : record);
    await history.move("media");
    expect(library.records[0]!.value).toMatchObject({ title: "Book", author: "Other device" });
  });

  test("Undo keeps a field that another device changed after the action", () => {
    const before = [bookmark("one", 10, "A")], after = [bookmark("one", 10, "B")];
    const remote = [bookmark("one", 10, "C")];
    expect(revertCommands(recordChanges(before, after), remote)).toEqual([]);
    expect(revertCommands(recordChanges(before, after), after)).toEqual([{ type: "save", kind: "bookmark", id: "one", value: { mediaId: "media", time: 10, label: "A" } }]);
  });

  test("Undo of an addition does not remove a record that another device changed since", () => {
    const changes = recordChanges([], [bookmark("new", 5)]);
    expect(revertCommands(changes, [bookmark("new", 5, "Named elsewhere")])).toEqual([]);
    expect(revertCommands(changes, [bookmark("new", 5)])).toEqual([{ type: "remove-bookmarks", ids: ["new"] }]);
  });

  test("a removed record that came back with a new id is not saved twice", () => {
    expect(revertCommands(recordChanges([bookmark("two", 20)], []), [bookmark("new-id", 20)])).toEqual([]);
  });

  test("progress is not part of a step", async () => {
    const progress = { id: "progress-1", kind: "progress", value: { mediaId: "media", position: 3 }, updatedAt: 1 } as unknown as LibraryRecord;
    const library = fakeLibrary([media("Book")]), history = new RecordingHistory();
    const step = await captureRecords({ mediaId: "media", tab: "marks", records: () => library.records, apply: library.apply, history }, () => { library.records = [...library.records, progress]; });
    expect(step).toBeUndefined();
  });
});

describe("sleep timer marks and the shared rows", () => {
  test("a removed sleep timer mark can come back with markers-restore", () => {
    const marker = { id: "e-1", kind: "pause", time: 12, createdAt: 1000 };
    expect(validSleepCommand({ type: "markers-restore", mediaId: "media", markers: [marker] })).toBe(true);
    expect(validSleepCommand({ type: "markers-restore", mediaId: "media", markers: [{ ...marker, kind: "song" }] })).toBe(false);
    expect(validSleepCommand({ type: "markers-restore", mediaId: "media", markers: [{ ...marker, extra: 1 }] })).toBe(false);
    expect(validSleepCommand({ type: "markers-restore", mediaId: "media", markers: [] })).toBe(false);
  });

  test("the pencil replaces the view row with the edit row, and Undo and Redo always stand at its end", () => {
    const panel = readFileSync(new URL("../src/LibraryPanel.svelte", import.meta.url), "utf8").replace(/\r\n/g, "\n");
    const player = readFileSync(new URL("../src/Player.svelte", import.meta.url), "utf8");
    const buttons = readFileSync(new URL("../src/HistoryButtons.svelte", import.meta.url), "utf8");
    expect(panel).toContain('{#if editing}<ActionRow label={text("Edit actions", "Действия правки")} items={editActions}');
    expect(panel).toContain("end={rowHistory} disabled={rowDisabled} />\n      {:else}<ActionRow");
    expect(player).toContain("end={markHistory} />{/snippet}");
    expect(buttons).toContain("disabled={disabled || !canUndo}");
    expect(buttons).not.toContain("{#if");
  });

  test("tap to edit turns the pencil on, and a press on a marker time always seeks", () => {
    const panel = readFileSync(new URL("../src/LibraryPanel.svelte", import.meta.url), "utf8").replace(/\r\n/g, "\n");
    expect(panel).toContain("function startNote() { setEditing(true);");
    expect(panel).toContain("function startDescription() { if (!currentMediaId) return; setEditing(true);");
    expect(panel).toContain("seekDisabled={navigationDisabled} onseek={() => navigateTo(start)}");
  });
});
