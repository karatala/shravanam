/**
 * The one parser of a link to a single YouTube video for the interface, the desktop host and the packaged Android scripts.
 * tests/fixtures/youtube-addresses.json lists the accepted and refused forms; change both together.
 * It uses no URL, DOM, crypto or filesystem API, so it also runs in packaged Rhino.
 */
export type YouTubeAddress = { videoId: string; url: string; start?: number };

const addressPattern = /^https:\/\/(youtu\.be|(?:www\.|m\.|music\.)?youtube\.com)(\/[^?#]*)?(?:\?([^#]*))?(?:#(.*))?$/i;
const maximumStart = 2147483647;

/** First value of each name. Returns null when a name or value has a damaged percent escape, or when a name in unique is repeated. */
function parameters(text: string, unique: string[]) {
  const values: Record<string, string> = {};
  for (const part of text.split("&")) {
    const equals = part.indexOf("=");
    let name: string, value: string;
    try { name = decodeURIComponent(equals < 0 ? part : part.slice(0, equals)); value = equals < 0 ? "" : decodeURIComponent(part.slice(equals + 1)); } catch { return null; }
    const known = Object.prototype.hasOwnProperty.call(values, name);
    if (known && unique.indexOf(name) >= 0) return null;
    if (!known) values[name] = value;
  }
  return values;
}

function startSeconds(time: string) {
  let seconds: number;
  if (/^\d+$/.test(time)) seconds = Number(time);
  else {
    const match = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/.exec(time);
    if (!match || !time) return null;
    seconds = Number(match[1] || 0) * 3600 + Number(match[2] || 0) * 60 + Number(match[3] || 0);
  }
  return seconds <= maximumStart ? seconds : null;
}

/** The video of a YouTube link with its canonical address and optional start time in seconds, or null for any other text. */
export function youtubeAddress(value: unknown): YouTubeAddress | null {
  if (typeof value !== "string" || value.length > 2048) return null;
  const address = addressPattern.exec(value.trim());
  if (!address) return null;
  const host = address[1].toLowerCase(), path = address[2] || "/";
  const query = parameters(address[3] || "", ["v"]), fragment = parameters(address[4] || "", []);
  if (!query || !fragment) return null;
  let videoId = "";
  if (host === "youtu.be") videoId = (/^\/([\w-]{11})\/?$/.exec(path) || [])[1] || "";
  else if (path === "/watch") videoId = query.v || "";
  else videoId = (/^\/(?:shorts|embed|live)\/([\w-]{11})\/?$/.exec(path) || [])[1] || "";
  if (!/^[A-Za-z0-9_-]{11}$/.test(videoId)) return null;
  const own = (values: Record<string, string>, name: string) => Object.prototype.hasOwnProperty.call(values, name) ? values[name] : null;
  let time = own(query, "t");
  if (time === null) time = own(query, "start");
  if (time === null) time = own(fragment, "t");
  const result: YouTubeAddress = { videoId, url: "https://www.youtube.com/watch?v=" + videoId };
  if (time !== null) {
    const start = startSeconds(time);
    if (start === null) return null;
    result.start = start;
  }
  return result;
}