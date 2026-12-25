import { expect, test } from "bun:test";
import { decryptChunkedBytes, openWithPassword, openWithRecoveryKey } from "@karatala/karatala-ts/encryption";
import fixture from "./fixtures/folder-crypto.json";

const bytes = (text: string) => Uint8Array.from(Buffer.from(text, "base64"));
const content = (length: number) => Uint8Array.from({ length }, (_value, idx) => idx * 31 + Math.floor(idx / 251));

// FolderCryptoTest.java opens the `desktop` part of the same file.
test("Files that the Android application encrypts open on the desktop", async () => {
  const { android } = fixture, keyFile = bytes(android.keyFile);
  for (const key of [await openWithPassword(keyFile, android.password), await openWithRecoveryKey(keyFile, android.recoveryKey)]) {
    expect(await decryptChunkedBytes(key, bytes(android.data0), "covers/yt-1.jpg")).toEqual(content(0));
    expect(await decryptChunkedBytes(key, bytes(android.data100), "covers/yt-1.jpg")).toEqual(content(100));
  }
});
