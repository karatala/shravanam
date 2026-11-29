import { expect, test } from "bun:test";
import { defaultUiScale, readUiScale, uiScaleKey, validUiScale } from "../src/ui-scale";

const storage = (entries: Record<string, string>) => ({ getItem: (key: string) => entries[key] ?? null });
test("fresh Android and iOS interfaces start at 150 percent, desktop at 100", () => {
  for (const platform of ["android", "ios"]) {
    expect(defaultUiScale(platform)).toBe(150);
    expect(readUiScale(platform, storage({}))).toBe(150);
  }
  expect(readUiScale("web", storage({}))).toBe(100);
});
test("an explicit scale wins over defaults and mobile choices stay independent", () => {
  const saved = storage({"shravanam-ui-scale": "100", "shravanam-ui-scale-mobile": "150"});
  expect(readUiScale("android", saved)).toBe(150);
  expect(readUiScale("web", saved)).toBe(100);
  expect(readUiScale("ios", storage({"shravanam-ui-scale": "125"}))).toBe(125);
  expect(uiScaleKey("android")).not.toBe(uiScaleKey("web"));
});
test("invalid or blocked storage keeps the mobile default and bounded settings", () => {
  for (const value of ["", "NaN", "0", "200", "-1"]) expect(readUiScale("android", storage({"shravanam-ui-scale-mobile": value}))).toBe(150);
  expect(readUiScale("ios", {getItem() { throw new Error("denied"); }})).toBe(150);
  expect(validUiScale(150)).toBe(true);
  expect(validUiScale(175)).toBe(true);
  expect(validUiScale(Infinity)).toBe(false);
});
