import {expect, test} from "bun:test";
import {appendLog, boundedLog, createSessionLog, formatLogReport, groupLogEntries, logLimits, logTime, redactLog} from "../src/local-log";
import {allowMaterialAttempt, materialRetryDelay, rememberMaterialAttempt} from "../src/material-attempts";
import {validLibraryRequest} from "../src/library-client";
test("local logs remove addresses paths and credentials before retention or display", () => {
  const value = redactLog('Authorization: Bearer abcsecret\npassword="private" token=tokensecret https://cdn.example/video?sig=signedsecret file:///C:/Secret/book.mp3 content://provider/tree/private\nC:\\Users\\person\\private.mp3\n/home/person/private.mp3 user@example.com');
  for (const secret of ["abcsecret", "private", "tokensecret", "signedsecret", "provider", "person", "example.com"]) expect(value).not.toContain(secret);
  expect(value).toContain("[address]"); expect(value).toContain("[path]");
  expect(redactLog('Authorization=Bearer hidden-token\nCookie: sid=hidden-cookie; session=hidden-session')).not.toContain("hidden-");
  const encoded = redactLog("HTTP 403 https%3A%2F%2Fmedia.invalid%2Fvideoplayback%3Fsig%3Dencoded-secret");
  expect(encoded).toContain("HTTP 403"); expect(encoded).toContain("[address]"); expect(encoded).not.toContain("media.invalid"); expect(encoded).not.toContain("encoded-secret");
});
test("local log coalesces repeats and enforces count byte and message bounds", () => {
  let entries = appendLog([], "error", "metadata", "Repeated", "interface", 1000);
  entries = appendLog(entries, "error", "metadata", "Repeated", "interface", 2000);
  expect(entries).toHaveLength(1); expect(entries[0].repeats).toBe(2); expect(entries[0].firstAt).toBe(1000);
  for (let index = 0; index < 300; index++) entries = appendLog(entries, "info", `event.${index}`, "Ж".repeat(2000), "interface", 40000 + index);
  expect(entries.length).toBeLessThanOrEqual(logLimits.entries); expect(entries.every(entry => entry.message.length <= logLimits.message)).toBe(true);
  expect(new TextEncoder().encode(JSON.stringify(entries)).byteLength).toBeLessThanOrEqual(logLimits.bytes);
  expect(boundedLog([{id: "bad", message: "keep"}])).toEqual([]);
  const extreme = boundedLog([{...entries[0],at:1e300,firstAt:1e300}])[0]; expect(() => new Date(extreme.at).toISOString()).not.toThrow();
  const host = createSessionLog("host"); host.add("info", "one", "First"); const copy = host.read(); copy[0].message = "Changed"; expect(host.read()[0].message).toBe("First"); host.clear(); expect(host.read()).toEqual([]);
  expect(validLibraryRequest({type:"log",command:"read"})).toBe(true); expect(validLibraryRequest({type:"log",command:"clear",path:"/private"})).toBe(false);
});
test("log times are local with their offset", () => {
  const at = Date.UTC(2026, 11, 29, 0, 31, 48, 123);
  expect(logTime(at, 180)).toBe("2026-12-29 03:31:48.123 +03:00"); expect(logTime(at, -210)).toBe("2026-12-28 21:01:48.123 -03:30"); expect(logTime(at, 0)).toBe("2026-12-29 00:31:48.123 +00:00");
  expect(formatLogReport(appendLog([], "info", "event", "Text", "interface", at))).toStartWith(`${logTime(at)} interface INFO event`); expect(() => logTime(8640000000000000, 180)).not.toThrow();
});
test("automatic material attempts survive reload cooldown while explicit callers can still retry", () => {
  const values = new Map<string,string>(), storage = {getItem:(key:string) => values.get(key) ?? null,setItem:(key:string,value:string) => {values.set(key,value);}};
  expect(allowMaterialAttempt("media", "ru", storage, 1000)).toBe(true); rememberMaterialAttempt("media", "ru", storage, 1000);
  expect(allowMaterialAttempt("media", "ru", storage, 2000)).toBe(false); expect(allowMaterialAttempt("media", "en", storage, 2000)).toBe(true);
  expect(allowMaterialAttempt("media", "ru", storage, 1000 + materialRetryDelay)).toBe(true);
  rememberMaterialAttempt("media", "ru", storage, 2000); expect(allowMaterialAttempt("media", "ru", storage, 3000)).toBe(false);
  expect(allowMaterialAttempt("media", "ru", {getItem:()=>{throw new Error("Unavailable");}}, 3000)).toBe(true);
});
test("the viewer groups separated repetitions and retains the latest and first occurrence", () => {
  let entries = appendLog([], "error", "library.read", "Unavailable", "interface", 1000);
  entries = appendLog(entries, "error", "library.read", "Unavailable", "interface", 2000);
  entries = appendLog(entries, "error", "download", "Unavailable", "host", 80000);
  entries = appendLog(entries, "error", "library.read", "Unavailable", "interface", 90000);
  const groups = groupLogEntries(entries);
  expect(groups).toHaveLength(2);
  expect(groups[0]).toMatchObject({ event: "library.read", repeats: 3, at: 90000, firstAt: 1000 });
  expect(groups[1]).toMatchObject({ event: "download", repeats: 1 });
  expect(entries[0]).toMatchObject({ repeats: 2, at: 2000 });
});
