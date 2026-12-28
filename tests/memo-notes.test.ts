import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { mergeSnapshot } from "../src/data/db/exchange";
import { foldLegacyNotes, memoRoles } from "../src/data/db/memo";
import { appendParagraph, noteClock, noteParagraph } from "../src/data/note-text";
import { openSchema, transaction, type Sql, type SqlValue } from "../src/data/db/schema";
import { rememberBase, textVersions } from "../src/data/db/versions";

/** `exec` runs the statements as the Android engine does: a statement ends with ";" and a new line, so a second statement on the same line is not run. */
function connection(database: Database): Sql { return { exec: text => { for (const part of text.split(/;\s*\n/)) if (part.trim()) database.prepare(part).run(); }, run: (text, ...values) => { database.query(text).run(...values as SqlValue[]); }, all: <Row>(text: string, ...values: SqlValue[]) => database.query(text).all(...values as SqlValue[]) as Row[] }; }
function device(open = openSchema) { const sql = connection(new Database(":memory:")); open(sql); return sql; }
const addMedia = (sql: Sql, ext: string) => { sql.run("INSERT INTO media (provider, ext, title, changed) VALUES (2, ?, ?, 100)", ext, ext); return sql.all<{ id: number }>("SELECT id FROM media WHERE ext = ?", ext)[0].id; };
const addNote = (sql: Sql, media: number, added: number, text: string, time: number | null = null, quote: string | null = null, changed = added) => sql.run("INSERT INTO note (media, time, text, quote, added, changed) VALUES (?, ?, ?, ?, ?, ?)", media, time, text, quote, added, changed);
const noteOf = (sql: Sql, ext: string) => sql.all<{ edited: string; changed: number }>("SELECT memo.edited, memo.changed FROM memo JOIN media ON media.id = memo.media WHERE media.ext = ? AND memo.role = ?", ext, memoRoles.note)[0];
const merge = (sql: Sql, other: Sql, run = mergeSnapshot) => transaction(sql, () => run(sql, other));

/** The exchange of the version before 2026-12-28 from Git, so a test can check what an earlier version does with a new library. */
async function earlierExchange(): Promise<{ openSchema: (sql: Sql) => void; mergeSnapshot: typeof mergeSnapshot }> {
  const folder = mkdtempSync(join(resolve("tmp"), "earlier-exchange-")), model = pathToFileURL(resolve("src/data/model.ts")).href;
  mkdirSync(folder, { recursive: true });
  for (const name of ["exchange", "codes", "listening", "schema"]) writeFileSync(join(folder, `${name}.ts`), execFileSync("git", ["show", `ad402cb:src/data/db/${name}.ts`], { encoding: "utf8" }).replaceAll('"../model"', JSON.stringify(model)));
  const [exchange, schema] = await Promise.all([import(pathToFileURL(join(folder, "exchange.ts")).href), import(pathToFileURL(join(folder, "schema.ts")).href)]);
  return { openSchema: schema.openSchema, mergeSnapshot: exchange.mergeSnapshot };
}

test("a note paragraph has its time on the first line, then the quote, then the text", () => {
  expect(noteClock(65)).toBe("01:05");
  expect(noteClock(3725)).toBe("1:02:05");
  expect(noteParagraph(65, "first line\nsecond line", " text ")).toBe("01:05\n> first line\n> second line\ntext");
  expect(noteParagraph(null, null, "text")).toBe("text");
  expect(appendParagraph("one\n", "two")).toBe("one\n\ntwo");
  expect(appendParagraph("", "two")).toBe("two");
});

test("the notes of a recording become one note: without a time first, then by time; the old rows stay and a second fold changes nothing", () => {
  const sql = device(), media = addMedia(sql, "abc");
  addNote(sql, media, 300, "later", 90);
  addNote(sql, media, 100, "general");
  addNote(sql, media, 200, "quoted", 5, "the words");
  expect(foldLegacyNotes(sql)).toBe(3);
  expect(noteOf(sql, "abc")).toEqual({ edited: "general\n\n00:05\n> the words\nquoted\n\n01:30\nlater", changed: 300 });
  expect(sql.all("SELECT count(*) AS count FROM note")).toEqual([{ count: 3 }]);
  expect(foldLegacyNotes(sql)).toBe(0);
  // Opening the library again folds nothing more.
  openSchema(sql);
  expect(noteOf(sql, "abc").edited.split("\n\n")).toHaveLength(3);
});

test("two devices with the same old notes get equal notes, so their exchange has no conflict", () => {
  const first = device(), second = device();
  for (const sql of [first, second]) { const media = addMedia(sql, "abc"); addNote(sql, media, 100, "one", 10); addNote(sql, media, 200, "two"); foldLegacyNotes(sql); }
  expect(noteOf(first, "abc")).toEqual(noteOf(second, "abc"));
  const tally = { conflicts: 0, taken: 0, removedHere: 0, removedByFile: 0 };
  transaction(first, () => mergeSnapshot(first, second, undefined, { tally }));
  expect(tally.conflicts).toBe(0);
});

test("a note that an earlier version adds later comes into the note one time, also through a device of the new version", async () => {
  const earlier = await earlierExchange();
  const old = device(earlier.openSchema), current = device(), third = device();
  const media = addMedia(old, "abc");
  addNote(old, media, 100, "first");
  merge(current, old);
  expect(noteOf(current, "abc").edited).toBe("first");
  // The person writes in the new note, and the earlier version adds a note with a time.
  current.run("UPDATE memo SET edited = ?, changed = ? WHERE role = ?", "first\n\nmine", 150, memoRoles.note);
  addNote(old, media, 200, "from the old phone", 42);
  merge(current, old);
  expect(noteOf(current, "abc").edited).toBe("first\n\nmine\n\n00:42\nfrom the old phone");
  merge(current, old);
  merge(third, current);
  merge(third, old);
  expect(noteOf(third, "abc")).toEqual(noteOf(current, "abc"));
  // The earlier version reads the new library without an error and keeps its own notes.
  merge(old, current, earlier.mergeSnapshot);
  expect(old.all<{ text: string }>("SELECT text FROM note ORDER BY added").map(row => row.text)).toEqual(["first", "from the old phone"]);
  // A change of an old note by the earlier version comes as a new paragraph, so it is not lost.
  old.run("UPDATE note SET text = ?, changed = ? WHERE added = ?", "first, changed", 300, 100);
  merge(current, old);
  expect(noteOf(current, "abc").edited.endsWith("first, changed")).toBe(true);
});

test("the note and the description of a playlist travel with the library; the later change wins", () => {
  const first = device(), second = device();
  for (const sql of [first, second]) sql.run("INSERT INTO playlist (provider, ext, title, changed) VALUES (NULL, NULL, 'Course', 10)");
  first.run("INSERT INTO memo (playlist, role, original, edited, changed) VALUES (1, ?, '', 'list note', 20)", memoRoles.note);
  first.run("INSERT INTO memo (playlist, role, original, edited, changed) VALUES (1, ?, 'site text', NULL, 20)", memoRoles.description);
  merge(second, first);
  expect(second.all("SELECT role, original, edited FROM memo ORDER BY role")).toEqual([{ role: 0, original: "", edited: "list note" }, { role: 1, original: "site text", edited: null }]);
  second.run("UPDATE memo SET edited = 'newer', changed = 30 WHERE role = ?", memoRoles.note);
  merge(first, second);
  expect(first.all("SELECT edited FROM memo WHERE role = ?", memoRoles.note)).toEqual([{ edited: "newer" }]);
});

test("a note that both devices changed after their last exchange keeps the text that lost as another version; a change of one side makes no version", () => {
  const first = device(), second = device(), owner = "memo:media:1:0";
  for (const sql of [first, second]) addMedia(sql, "abc");
  first.run("INSERT INTO memo (media, role, original, edited, changed) VALUES (1, ?, '', 'base', 100)", memoRoles.note);
  merge(second, first); merge(first, second);
  /** A change of the person, as LibraryTables.save makes it. */
  const edit = (sql: Sql, value: string, changed: number) => { rememberBase(sql, owner, noteOf(sql, "abc").edited); sql.run("UPDATE memo SET edited = ?, changed = ? WHERE role = ?", value, changed, memoRoles.note); };
  edit(second, "second edit", 200);
  merge(first, second); merge(second, first);
  expect(noteOf(first, "abc").edited).toBe("second edit");
  expect([textVersions(first, owner), textVersions(second, owner)]).toEqual([[], []]);
  edit(first, "first edit", 300);
  edit(second, "second again", 250);
  merge(first, second); merge(second, first);
  expect([noteOf(first, "abc").edited, noteOf(second, "abc").edited]).toEqual(["first edit", "first edit"]);
  expect([textVersions(first, owner), textVersions(second, owner)]).toEqual([[{ text: "second again", changed: 250 }], [{ text: "second again", changed: 250 }]]);
  // A repeated exchange adds no copy of the same version.
  merge(first, second); merge(second, first);
  expect(textVersions(first, owner)).toHaveLength(1);
});
