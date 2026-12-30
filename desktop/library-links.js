// Finds library records by kind and turns a saved address into a source that the player can open.
import { youtubeSource } from "./youtube.js";
import { isSiteSource, siteSource } from "./site-media.js";

/** @typedef {import("../src/data/model.ts").LibraryRecord} LibraryRecord */
/**
 * Gives the records of one kind. The result has the value type of that kind.
 * @template {LibraryRecord["kind"]} Kind
 * @param {LibraryRecord[]} records
 * @param {Kind} kind
 * @returns {Extract<LibraryRecord, { kind: Kind }>[]}
 */
export function recordsOf(records, kind) {
  /** @param {LibraryRecord} record @returns {record is Extract<LibraryRecord, { kind: Kind }>} */
  const wanted = record => record.kind === kind;
  return records.filter(wanted);
}
/**
 * Finds the record of one kind that has this id.
 * @template {LibraryRecord["kind"]} Kind
 * @param {LibraryRecord[]} records
 * @param {Kind} kind
 * @param {string | null | undefined} id
 */
export const recordOf = (records, kind, id) => recordsOf(records, kind).find(record => record.id === id);
/** @param {string} url */
export const linkSource = url => { try { return youtubeSource(url); } catch (error) { if (isSiteSource(url)) return siteSource(url); throw error; } };
/** Sources of the recent links in the settings. An invalid link is left out. @param {unknown} links */
export function savedLinks(links) {
  return (Array.isArray(links) ? links.slice(0, 20) : []).flatMap(saved => {
    try {
      const source = linkSource(saved.url);
      return [{ ...source, name: typeof saved.name === "string" ? saved.name.slice(0, 300) : ("videoId" in source ? source.videoId : undefined) ?? source.url, kind: "site" in source ? source.mediaType : "video" }];
    } catch { return []; }
  });
}
