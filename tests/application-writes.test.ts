import { expect, test } from "bun:test";
import { flushApplicationWrites, registerApplicationWriter } from "../src/application-writes";

test("write barriers retain a failed draft and do not continue to later work", async () => {
  const events: string[] = [];
  const removeFirst = registerApplicationWriter(async () => { events.push("draft"); throw new Error("Retained failed draft"); });
  const removeSecond = registerApplicationWriter(async () => { events.push("later"); });
  try { await expect(flushApplicationWrites()).rejects.toThrow("Retained failed draft"); expect(events).toEqual(["draft"]); }
  finally { removeFirst(); removeSecond(); }
});
