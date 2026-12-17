/**
 * Addresses inside the person's own device or home network: loopback, private, link-local, unique-local and carrier NAT.
 * A public page or feed must not send the application there. Written without URL or regular-expression features that the
 * Android script runtime lacks.
 */

/** The four bytes of an IPv4 host in any form that URL readers accept (127.0.0.1, 127.1, 0x7f000001, 2130706433), null for a name, or undefined for a damaged number. */
function ipv4Bytes(host: string): number[] | null | undefined {
  const parts = host.split(".");
  if (!/^(?:\d+|0x[0-9a-f]*)$/i.test(parts[parts.length - 1])) return null;
  if (parts.length > 4) return undefined;
  const numbers = parts.map(part => /^0x[0-9a-f]*$/i.test(part) ? parseInt(part.slice(2) || "0", 16) : /^0[0-7]*$/.test(part) ? parseInt(part, 8) : /^[1-9]\d*$/.test(part) ? Number(part) : NaN);
  let value = numbers[numbers.length - 1];
  if (!(value < Math.pow(256, 5 - parts.length))) return undefined;
  for (let idx = 0; idx < numbers.length - 1; idx++) {
    if (!(numbers[idx] < 256)) return undefined;
    value += numbers[idx] * Math.pow(256, 3 - idx);
  }
  return [24, 16, 8, 0].map(shift => Math.floor(value / Math.pow(2, shift)) % 256);
}
function localBytes([first, second]: number[]) {
  return first === 0 || first === 10 || first === 127 || first === 169 && second === 254 || first === 172 && second >= 16 && second < 32 || first === 192 && second === 168 || first === 100 && second >= 64 && second < 128;
}
/** The eight groups of an IPv6 address without a zone, or null. */
function ipv6Groups(address: string): number[] | null {
  const tail = /^(.*:)(\d+\.\d+\.\d+\.\d+)$/.exec(address);
  if (tail) {
    const bytes = ipv4Bytes(tail[2]);
    if (!bytes) return null;
    address = tail[1] + (bytes[0] * 256 + bytes[1]).toString(16) + ":" + (bytes[2] * 256 + bytes[3]).toString(16);
  }
  const halves = address.split("::");
  if (halves.length > 2) return null;
  const read = (text: string) => text ? text.split(":").map(group => /^[0-9a-f]{1,4}$/i.test(group) ? parseInt(group, 16) : NaN) : [];
  const start = read(halves[0]), end = halves.length === 2 ? read(halves[1]) : [];
  const missing = 8 - start.length - end.length;
  if (halves.length === 2 ? missing < 1 : missing !== 0) return null;
  const groups = start.slice();
  for (let idx = 0; idx < missing; idx++) groups.push(0);
  const all = groups.concat(end);
  return all.some(group => group !== group) ? null : all;
}
/** True for an IP address of this device or a local network. A damaged address counts as local, so callers refuse it. */
export function localIp(address: string): boolean {
  const plain = address.replace(/^\[|\]$/g, "").replace(/%.*$/, "");
  if (plain.indexOf(":") < 0) { const bytes = ipv4Bytes(plain); return !bytes || localBytes(bytes); }
  const groups = ipv6Groups(plain);
  if (!groups) return true;
  const zeros = (count: number) => groups.slice(0, count).every(group => group === 0);
  const embedded = (idx: number) => localBytes([Math.floor(groups[idx] / 256), groups[idx] % 256]);
  // Unique-local fc00::/7, link-local fe80::/10 and the old site-local fec0::/10.
  if (groups[0] >= 0xfc00 && groups[0] < 0xfe00 || groups[0] >= 0xfe80) return groups[0] < 0xff00;
  // IPv4 inside IPv6: ::1, ::a.b.c.d, ::ffff:a.b.c.d, 64:ff9b::a.b.c.d and 2002:ab:cd::.
  if (zeros(6) || zeros(5) && groups[5] === 0xffff) return embedded(6);
  if (groups[0] === 0x64 && groups[1] === 0xff9b) return embedded(6);
  return groups[0] === 0x2002 && embedded(1);
}
/** True when the host itself shows a local address: an IP address, localhost, a name without a dot, or a name of a home network. */
export function localHost(host: string): boolean {
  const name = host.toLowerCase().replace(/\.$/, "");
  if (name.indexOf(":") >= 0 || ipv4Bytes(name) !== null) return localIp(name);
  return name.indexOf(".") < 0 || /\.(?:localhost|local|lan|internal|home\.arpa)$/.test(name);
}