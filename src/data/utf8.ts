// The same UTF-8 replacement rules apply in WebView, Bun and the service interpreter.
export function utf8Bytes(text: string): Uint8Array {
  const bytes: number[] = [];
  for (let idx = 0; idx < text.length; idx++) {
    let point = text.charCodeAt(idx);
    if (point >= 0xd800 && point <= 0xdbff) { const next = text.charCodeAt(idx + 1); if (next >= 0xdc00 && next <= 0xdfff) { point = 0x10000 + (point - 0xd800) * 1024 + next - 0xdc00; idx++; } else point = 0xfffd; }
    else if (point >= 0xdc00 && point <= 0xdfff) point = 0xfffd;
    if (point < 128) bytes.push(point);
    else if (point < 2048) bytes.push(192 | point >> 6, 128 | point & 63);
    else if (point < 65536) bytes.push(224 | point >> 12, 128 | point >> 6 & 63, 128 | point & 63);
    else bytes.push(240 | point >> 18, 128 | point >> 12 & 63, 128 | point >> 6 & 63, 128 | point & 63);
  }
  return new Uint8Array(bytes);
}

export function utf8Length(text: string): number {
  let bytes = 0;
  for (let idx = 0; idx < text.length; idx++) { const point = text.charCodeAt(idx); if (point < 128) bytes++; else if (point < 2048) bytes += 2; else if (point >= 0xd800 && point <= 0xdbff && text.charCodeAt(idx + 1) >= 0xdc00 && text.charCodeAt(idx + 1) <= 0xdfff) { bytes += 4; idx++; } else bytes += 3; }
  return bytes;
}
