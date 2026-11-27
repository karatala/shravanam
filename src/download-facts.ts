export type DownloadFacts = { bytes?: number; height?: number; audioBitrateKbps?: number };

export function checkedDownloadFacts(value: DownloadFacts): DownloadFacts {
  return {
    ...(Number.isSafeInteger(value.bytes) && value.bytes! > 0 ? { bytes: value.bytes } : {}),
    ...(Number.isInteger(value.height) && value.height! > 0 && value.height! <= 16384 ? { height: value.height } : {}),
    ...(typeof value.audioBitrateKbps === "number" && Number.isFinite(value.audioBitrateKbps) && value.audioBitrateKbps > 0 && value.audioBitrateKbps <= 100000 ? { audioBitrateKbps: value.audioBitrateKbps } : {}),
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
  if (!/^FACTS:[^|\r\n]{1,40}\|[^|\r\n]{1,40}$/.test(line)) return {};
  const [height, bitrate] = line.slice(6).split("|").map(Number);
  return checkedDownloadFacts({ height, audioBitrateKbps: bitrate });
}
