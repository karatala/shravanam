import type { LibraryRecord } from "./data/model";

// The Android service runs these rules in Rhino, which has no "u" flag and no \p classes, so the signs between words are written out: spaces, punctuation, symbols and emoji.
const signs = "\\s\\u0000-/:-@\\[-`{-\\u00bf\\u00d7\\u00f7\\u2000-\\u2bff\\u2e00-\\u2e7f\\u3000-\\u3020\\u3030\\ufe00-\\ufe0f\\uff01-\\uff0f\\uff1a-\\uff20\\uff3b-\\uff40\\uff5b-\\uff65\\ud800-\\udfff";
const dashes = "\\-\\u2010-\\u2015\\u2e3a\\u2e3b\\uff0d";
const beforeName = new RegExp("[\\s\"'«‘‚‛“„‟‹(\\[{〈《「『【〔〖（［｛｟｢" + dashes + ":：|/·]+$"), afterName = new RegExp("^[\\s\"'»’”›)\\]}〉》」』】〕〗）］｝｠｣" + dashes + ":：|/·,.;!?]+");
function words(value: string) {
  const found: { 0: string; index: number }[] = [], pattern = new RegExp("[^" + signs + "]+", "g");
  for (let match = pattern.exec(value); match; match = pattern.exec(value)) found.push({ 0: match[0], index: match.index });
  return found;
}
const normalized = (value: string) => value.normalize("NFKC").toLowerCase();

export function playlistTrackTitle(title: string, playlist: string) {
  const sequence = words(playlist).map(match => normalized(match[0]));
  const matches = words(title);
  if (!sequence.length || sequence.length >= matches.length) return title;
  const titleWords = matches.map(match => normalized(match[0]));
  const spans: {start: number; end: number}[] = [];
  for (let idx = 0; idx <= matches.length - sequence.length; idx++) {
    if (!sequence.every((word, offset) => titleWords[idx + offset] === word)) continue;
    const last = matches[idx + sequence.length - 1];
    spans.push({start: matches[idx].index, end: last.index + last[0].length});
    idx += sequence.length - 1;
  }
  let cleaned = title;
  for (const {start, end} of spans.reverse()) {
    const left = cleaned.slice(0, start).replace(beforeName, "");
    const right = cleaned.slice(end).replace(afterName, "");
    cleaned = left && right ? left + " " + right : left || right;
  }
  return cleaned.trim() || title;
}

export function playlistTitlesByMedia(records: readonly LibraryRecord[]) {
  const titles = new Map<string, Set<string>>();
  for (const record of records) {
    if (record.kind !== "playlist") continue;
    const title = record.value.title.trim();
    if (!title) continue;
    for (const mediaId of record.value.mediaIds) {
      const membership = titles.get(mediaId);
      if (membership) membership.add(title);
      else titles.set(mediaId, new Set([title]));
    }
  }
  return titles;
}

export function inferRecordingAlbum(title: string, playlists?: ReadonlySet<string>) {
  if (!playlists?.size) return "";
  const names = Array.from(playlists);
  if (names.length === 1) return names[0];
  const titleWords = words(title).map(match => normalized(match[0]));
  const matches = names.filter(playlist => {
    const prefix = words(playlist).map(match => normalized(match[0]));
    return prefix.length > 0 && prefix.length < titleWords.length && prefix.every((word, index) => titleWords[index] === word);
  });
  return matches.length === 1 ? matches[0] : "";
}

/** Chooses the playlist to link from the player for the current recording: the active queue's playlist, then the album, then the first membership. */
export function recordingPlaylist(records: readonly LibraryRecord[], mediaId: string | null | undefined, preferredId?: string | null, album = "") {
  if (!mediaId) return undefined;
  const playlists = records.flatMap(record => record.kind === "playlist" && record.value.mediaIds.includes(mediaId) ? [{ id: record.id, title: record.value.title }] : []);
  const name = album.trim();
  return playlists.find(playlist => playlist.id === preferredId) ?? (name ? playlists.find(playlist => playlist.title.trim() === name) : undefined) ?? playlists[0];
}
