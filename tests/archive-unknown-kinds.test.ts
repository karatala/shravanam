import { expect, test } from "bun:test";
import { decodeArchive, encodeArchive, hashText } from "../src/data/archive";
import { canonical, DataError, type Library } from "../src/data/model";

const library: Library = { schemaVersion: 1, records: [{ kind: "settings", id: "playback-settings", updatedAt: 1, value: { speed: 1, backward: 15, forward: 30 } }] };

test("an archive of a newer version opens without its unknown records and removal marks, and counts them", async () => {
  const known = JSON.parse(await encodeArchive(library));
  const { sha256: _hash, ...body } = { ...known, payload: { ...known.payload, records: [...known.payload.records, { id: "x-1", kind: "future-kind", updatedAt: 2, value: { any: true } }], tombstones: [{ id: "x-2", kind: "future-kind", revision: { changeId: `d${"a".repeat(32)}-1`, clock: { [`d${"a".repeat(32)}`]: 1 } }, deletedAt: 3 }] } };
  const archive = await decodeArchive(JSON.stringify({ ...body, sha256: await hashText(canonical(body)) }));
  expect(archive.payload.records).toEqual(library.records);
  expect(archive.payload.tombstones).toEqual([]);
  expect(archive.skipped).toBe(2);
});

test("a known record that breaks a rule still refuses the archive", async () => {
  const known = JSON.parse(await encodeArchive(library));
  const { sha256: _hash, ...body } = { ...known, payload: { ...known.payload, records: [{ ...known.payload.records[0], value: { speed: 9 } }] } };
  await expect(decodeArchive(JSON.stringify({ ...body, sha256: await hashText(canonical(body)) }))).rejects.toBeInstanceOf(DataError);
});
