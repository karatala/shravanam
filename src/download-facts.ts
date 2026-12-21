import { maxMediaDuration } from "./data/model";
/** duration: seconds of the completed file, so a card can show it before the recording is first opened. */
export type DownloadFacts = { bytes?: number; height?: number; audioBitrateKbps?: number; duration?: number };

export function checkedDownloadFacts(value: DownloadFacts): DownloadFacts {
  return {
    ...(Number.isSafeInteger(value.bytes) && value.bytes! > 0 ? { bytes: value.bytes } : {}),
    ...(Number.isInteger(value.height) && value.height! > 0 && value.height! <= 16384 ? { height: value.height } : {}),
    ...(typeof value.audioBitrateKbps === "number" && Number.isFinite(value.audioBitrateKbps) && value.audioBitrateKbps > 0 && value.audioBitrateKbps <= 100000 ? { audioBitrateKbps: value.audioBitrateKbps } : {}),
    ...(typeof value.duration === "number" && Number.isFinite(value.duration) && value.duration > 0 && value.duration <= maxMediaDuration ? { duration: value.duration } : {}),
  };
}

export function downloadFactsLabel(value: DownloadFacts, russian = false): string {
  const facts = checkedDownloadFacts(value), parts: string[] = [];
  if (facts.bytes) parts.push(`${(facts.bytes / 1000000).toFixed(1)} ${russian ? "МБ" : "MB"}`);
  if (facts.height) parts.push(`${facts.height}p`);
  if (facts.audioBitrateKbps) parts.push(`${Math.round(facts.audioBitrateKbps)} ${russian ? "кбит/с" : "kbps"}`);
  return parts.join(" · ");
}

// Only numeric selected-format fields are accepted, never extractor objects or URLs.
export function parseDownloadFormatFacts(line: string): DownloadFacts {
  if (!/^FACTS:[^|\r\n]{1,40}\|[^|\r\n]{1,40}(?:\|[^|\r\n]{1,40})?$/.test(line)) return {};
  const [height, bitrate, duration] = line.slice(6).split("|").map(Number);
  return checkedDownloadFacts({ height, audioBitrateKbps: bitrate, duration });
}
