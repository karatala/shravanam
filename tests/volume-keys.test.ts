import { expect, test } from "bun:test";
import { defaultVolumeKeys, validVolumeKeys, volumeKeysChanged } from "../src/volume-keys";

test("the keys change the volume until the person chooses an action", () => {
  expect(volumeKeysChanged(defaultVolumeKeys)).toBe(false);
  expect(volumeKeysChanged({ ...defaultVolumeKeys, up: "bookmark" })).toBe(true);
});

test("only known actions and complete values are accepted", () => {
  expect(validVolumeKeys(defaultVolumeKeys)).toBe(true);
  expect(validVolumeKeys({ up: "seek-forward", down: "seek-back", screenOff: false })).toBe(true);
  expect(validVolumeKeys({ up: "stop", down: "volume", screenOff: true })).toBe(false);
  expect(validVolumeKeys({ up: "volume", down: "volume" })).toBe(false);
  expect(validVolumeKeys({ ...defaultVolumeKeys, extra: 1 })).toBe(false);
  expect(validVolumeKeys(null)).toBe(false);
});
