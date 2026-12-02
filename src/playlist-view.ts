export function playlistTrackTitle(title: string, playlist: string) {
  const words = (value: string) => [...value.matchAll(/[\p{L}\p{M}\p{N}]+/gu)];
  const normalized = (value: string) => value.normalize("NFKC").toLowerCase();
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
    const left = cleaned.slice(0, start).replace(/[\s"'\p{Pi}\p{Ps}\p{Pd}:：|/·]+$/u, "");
    const right = cleaned.slice(end).replace(/^[\s"'\p{Pf}\p{Pe}\p{Pd}:：|/·,.;!?]+/u, "");
    cleaned = left && right ? left + " " + right : left || right;
  }
  return cleaned.trim() || title;
}
