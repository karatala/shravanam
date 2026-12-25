/** Conversion of files to base64 and back. The packaged Android runtime replaces it with native code, because its interpreter needs too much time for each byte. */
export const byteText = {
  encode(data: Uint8Array): string { let text = ""; for (let idx = 0; idx < data.length; idx += 8192) text += String.fromCharCode(...data.subarray(idx, idx + 8192)); return btoa(text); },
  decode(text: string): Uint8Array { return Uint8Array.from(atob(text), char => char.charCodeAt(0)); },
};
