import { expect, test } from "bun:test";
import { sourceControlSize, sourceToolbar } from "../src/source-toolbar";

test("browser controls fit one row through phone and small-window breakpoints", () => {
  for (const width of [280, 320, 359, 360, 361, 371, 375, 390, 429, 499, 500, 667, 719, 720, 1000]) {
    const { button, icon } = sourceControlSize(width);
    expect(button * sourceToolbar.controlCount + sourceToolbar.reservedWidth).toBeLessThanOrEqual(width);
    expect(icon).toBeLessThanOrEqual(button - 6);
    expect(icon).toBeGreaterThan(0);
  }
  expect(sourceControlSize(320)).toEqual({ button: 26, icon: 19 });
  expect(sourceControlSize(1000)).toEqual({ button: 40, icon: 28 });
});

test("browser starts in Watch mode with a separate inline-address breakpoint", () => {
  expect(sourceToolbar.defaultAudioOnly).toBe(false);
  expect(sourceToolbar.addressInlineAt).toBe(720);
  expect(sourceToolbar.qualities).toContain(sourceToolbar.defaultQuality);
});
