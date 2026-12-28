import { textHash } from "../content-identity";
import type { Sql } from "./schema";

/**
 * Other versions of a description or a note (2026-12-28). When two devices changed the same text after their last exchange, the later change wins, as for each row (STORAGE_PLAN.md section 5),
 * and the text that lost stays on this device as another version. The person sees it in "Other versions" in the More menu of the tab and can take it back.
 * `text_base` keeps the hash of the text that this device took last for each text. A side whose text is still this one did not change it, so its loss is no conflict and makes no version.
 * Both tables stay on this device: they never go to the folder. `owner` names the text: `memo:media:<row>:<role>`, `memo:playlist:<row>:<role>` or `description:<media row>`.
 */
export const textVersionTable = "CREATE TABLE IF NOT EXISTS text_version (id INTEGER PRIMARY KEY, owner TEXT NOT NULL, text TEXT NOT NULL, changed INTEGER NOT NULL, kept INTEGER NOT NULL);";
export const textBaseTable = "CREATE TABLE IF NOT EXISTS text_base (owner TEXT PRIMARY KEY, hash TEXT NOT NULL) WITHOUT ROWID;";
/** The number of kept versions of one text; an older one goes when a new one comes. */
export const maxTextVersions = 10;
export type TextVersion = { text: string; changed: number };

const hashOf = (text: string) => textHash.digest(text);
const base = (sql: Sql, owner: string) => sql.all<{ hash: string }>("SELECT hash FROM text_base WHERE owner = ?", owner)[0]?.hash;
const setBase = (sql: Sql, owner: string, text: string) => sql.run("INSERT INTO text_base VALUES (?, ?) ON CONFLICT (owner) DO UPDATE SET hash = excluded.hash", owner, hashOf(text));

/** A text that came from another device and was not here: it is the base. */
export const takeBase = (sql: Sql, owner: string, text: string) => setBase(sql, owner, text);
/** Before a change of the person: the text before it becomes the base when there is none yet, so the next exchange can tell an edit of one side from a conflict. */
export function rememberBase(sql: Sql, owner: string, before: string) { if (base(sql, owner) === undefined) setBase(sql, owner, before); }

/**
 * The exchange joined a text that both sides have: `incomingWins` tells which one stays. The other one becomes a version when both sides changed it after the base,
 * or when there is no base and the texts differ. The winner becomes the new base.
 */
export function settleText(sql: Sql, owner: string, mine: TextVersion, theirs: TextVersion, incomingWins: boolean) {
  const winner = incomingWins ? theirs : mine, loser = incomingWins ? mine : theirs;
  if (mine.text !== theirs.text) {
    const known = base(sql, owner), conflict = known === undefined || hashOf(mine.text) !== known && hashOf(theirs.text) !== known;
    if (conflict && loser.text.trim() && !sql.all("SELECT 1 FROM text_version WHERE owner = ? AND text = ?", owner, loser.text).length) {
      sql.run("INSERT INTO text_version (owner, text, changed, kept) VALUES (?, ?, ?, ?)", owner, loser.text, loser.changed, Math.floor(Date.now() / 1000));
      sql.run("DELETE FROM text_version WHERE owner = ? AND id NOT IN (SELECT id FROM text_version WHERE owner = ? ORDER BY id DESC LIMIT ?)", owner, owner, maxTextVersions);
    }
  }
  setBase(sql, owner, winner.text);
}

/** A subtitle file that lost a conflict of the exchange: `id` is `subs/<file name>`, `changed` is in seconds. */
export type FileVersion = { id: string; text: string; changed: number };
/** The owner of the versions of one subtitle track: the original and the edited file of a track share it, because "Use this version" writes the edited copy. */
export const subtitleOwner = (name: string) => `subs:${name.replace(/(\.edited)?\.srt$/, "")}`;
/**
 * Keeps subtitle files that lost a conflict (2026-12-28). The exchange engines call it only when both devices changed a file after their last exchange, so a change of one side makes no version.
 * There is no merge by lines: the later file wins, as for covers. Gives the number of new versions.
 */
export function keepFileVersions(sql: Sql, items: FileVersion[]) {
  let kept = 0;
  for (const { id, text, changed } of items) {
    if (!id.startsWith("subs/") || !text.trim()) continue;
    const owner = subtitleOwner(id.slice("subs/".length));
    if (sql.all("SELECT 1 FROM text_version WHERE owner = ? AND text = ?", owner, text).length) continue;
    sql.run("INSERT INTO text_version (owner, text, changed, kept) VALUES (?, ?, ?, ?)", owner, text, changed, Math.floor(Date.now() / 1000));
    sql.run("DELETE FROM text_version WHERE owner = ? AND id NOT IN (SELECT id FROM text_version WHERE owner = ? ORDER BY id DESC LIMIT ?)", owner, owner, maxTextVersions);
    kept++;
  }
  return kept;
}

/** The kept versions of one text, the newest first. */
export const textVersions = (sql: Sql, owner: string): TextVersion[] => sql.all<TextVersion>("SELECT text, changed FROM text_version WHERE owner = ? ORDER BY id DESC", owner);
/** The person took a version back or does not need it: it goes. */
export function dropTextVersion(sql: Sql, owner: string, text: string) { sql.run("DELETE FROM text_version WHERE owner = ? AND text = ?", owner, text); }
