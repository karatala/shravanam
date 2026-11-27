import { formatTime } from "./playback";
import { parseTime } from "./timed-text";

export type ClipboardMarker = { time: number; label: string };

export function markerClipboardText(markers: ClipboardMarker[]) {
  if (markers.length > 500) throw new Error("Copy no more than 500 markers at a time. / Копируйте не более 500 маркеров за раз.");
  return markers.map(marker => {
    const rounded = Math.round(marker.time * 1000) / 1000, fraction = rounded % 1;
    const stamp = formatTime(rounded) + (fraction ? fraction.toFixed(3).slice(1).replace(/0+$/, "") : "");
    return `${stamp}\t${marker.label.replace(/[\r\n\t]+/g, " ").trim()}`;
  }).join("\n");
}

export function parseMarkerClipboard(source: string, duration: number): ClipboardMarker[] {
  if (!source.trim() || source.length > 100000) throw new Error("Paste up to 500 timestamped lines, for example 00:52 Bookmark. / Вставьте до 500 строк со временем, например 00:52 Закладка.");
  const lines = source.trim().split(/\r?\n/);
  if (lines.length > 500) throw new Error("Paste no more than 500 markers at a time. / Вставляйте не более 500 маркеров за раз.");
  const markers = lines.map(line => {
    const parts = /^(\d+(?::\d{1,2}){1,2}(?:[.,]\d+)?)\s*(.*)$/.exec(line.trim());
    if (!parts) throw new Error("Each line needs a time and optional name, for example 00:52 Bookmark. / В каждой строке нужны время и необязательное название, например 00:52 Закладка.");
    let time: number;
    try { time = parseTime(parts[1].replace(",", ".")); }
    catch { throw new Error(`Cannot read time «${parts[1]}». Use 00:52 or 01:02:03.5. / Не удалось прочитать время «${parts[1]}». Используйте 00:52 или 01:02:03.5.`); }
    const label = parts[2].trim();
    if (duration > 0 && time > duration || label.length > 160) throw new Error("Use times within this recording and names up to 160 characters. / Укажите время внутри этой записи и названия до 160 символов.");
    return { time, label };
  });
  return markers.filter((marker, index) => markers.findIndex(other => other.time === marker.time && other.label === marker.label) === index);
}
