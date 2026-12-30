import { expect, test } from "bun:test";
import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import { createSystemControls, systemActionCommand, systemScreenLocked, systemShortcut } from "../desktop/system-controls.js";

const state = { currentId: "book", loading: false, paused: false, time: 25, duration: 60, backward: 17, forward: 43 };

test("screen eligibility requires known locked session and powered-off display", () => {
  expect(systemScreenLocked({ sessionLocked: true, displayOff: true })).toBe(true);
  expect(systemScreenLocked({ sessionLocked: true, displayOff: false })).toBe(false);
  expect(systemScreenLocked({ sessionLocked: false, displayOff: true })).toBe(false);
  expect(systemScreenLocked({ sessionLocked: false, displayOff: false })).toBe(false);
  for (const message of [undefined, {}, { sessionLocked: true }, { displayOff: true }, { sessionLocked: true, displayOff: null }, { sessionLocked: "true", displayOff: true }]) expect(systemScreenLocked(message)).toBeUndefined();
});

test("helper device messages reset on display wake and clear stale eligibility on disconnect", async () => {
  const helper = Object.assign(new EventEmitter(), { stdin: new PassThrough(), stdout: new PassThrough(), stderr: new PassThrough(), exitCode: null, signalCode: null });
  helper.kill = () => { helper.exitCode = 0; helper.emit("exit", 0); return true; };
  let activities = 0;
  const controls = createSystemControls({
    getPlaybackState: () => ({ ...state, items: [] }),
    command: () => {},
    onScreenActivity: () => { activities++; },
  }, { platform: "win32", spawnProcess: () => helper });
  const receive = message => helper.stdout.write(JSON.stringify(message) + "\n");
  try {
    expect(controls.screenLocked()).toBeUndefined();
    receive({ type: "device", sessionLocked: true, displayOff: true, activity: false });
    expect(controls.screenLocked()).toBeUndefined();
    receive({ type: "ready" });
    receive({ type: "configured", shortcuts: [] });
    expect(await controls.ready()).toBe(true);
    expect(controls.screenLocked()).toBe(true);
    receive({ type: "device", sessionLocked: true, displayOff: false, activity: true });
    await Promise.resolve();
    expect(controls.screenLocked()).toBe(false);
    expect(activities).toBe(1);
    receive({ type: "device", sessionLocked: true, displayOff: true, activity: true });
    await Promise.resolve();
    expect(controls.screenLocked()).toBe(true);
    expect(activities).toBe(2);
    helper.exitCode = 0;
    helper.emit("exit", 0);
    expect(controls.screenLocked()).toBeUndefined();
  } finally { controls.terminate(); }
});

test("removed headphones pause a playing recording and never start a paused one", async () => {
  const helper = Object.assign(new EventEmitter(), { stdin: new PassThrough(), stdout: new PassThrough(), stderr: new PassThrough(), exitCode: null, signalCode: null });
  helper.kill = () => { helper.exitCode = 0; helper.emit("exit", 0); return true; };
  const commands = [];
  let paused = false;
  const controls = createSystemControls({ getPlaybackState: () => ({ ...state, paused, items: [] }), command: command => { commands.push(command); }, onScreenActivity: () => {} }, { platform: "win32", spawnProcess: () => helper });
  const receive = message => helper.stdout.write(JSON.stringify(message) + "\n");
  try {
    receive({ type: "ready" }); receive({ type: "configured", shortcuts: [] });
    expect(await controls.ready()).toBe(true);
    receive({ type: "output-removed" }); await Bun.sleep(20);
    expect(commands).toEqual([{ type: "pause", value: true }]);
    paused = true; receive({ type: "output-removed" }); await Bun.sleep(20);
    expect(commands).toHaveLength(1);
  } finally { controls.terminate(); }
});

test("system media Play, Pause, and Stop use idempotent commands", () => {
  expect(systemActionCommand("play", state)).toEqual({ type: "pause", value: false });
  expect(systemActionCommand("pause", state)).toEqual({ type: "pause", value: true });
  expect(systemActionCommand("stop", state)).toEqual({ type: "pause", value: true });
  expect(systemActionCommand("toggle", state)).toEqual({ type: "toggle" });
  expect(systemActionCommand("play", { ...state, currentId: null })).toBeNull();
  expect(systemActionCommand("next", { ...state, loading: true })).toBeNull();
});

test("system next/previous and transport seeking use configured intervals and media limits", () => {
  expect(systemActionCommand("previous", state)).toEqual({ type: "seek", time: 8 });
  expect(systemActionCommand("next", state)).toEqual({ type: "seek", time: 60 });
  expect(systemActionCommand("back", { ...state, time: 5 })).toEqual({ type: "seek", time: 0 });
  expect(systemActionCommand({ action: "seek", position: 80 }, state)).toEqual({ type: "seek", time: 60 });
  expect(systemActionCommand({ action: "seek", position: -1 }, state)).toBeNull();
  expect(systemActionCommand({ action: "speed", value: 1.25 }, state)).toEqual({ type: "speed", value: 1.25 });
  expect(systemActionCommand({ action: "speed", value: 20 }, state)).toBeNull();
  expect(systemActionCommand({ action: "speed", value: 1.1875 }, { ...state, tapeRate: 95 })).toEqual({ type: "speed", value: 1.25 });
  expect(systemActionCommand({ action: "speed", value: 1.25 }, { ...state, tapeRate: 95, tapeIndependent: false })).toBeNull();
});

test("global shortcuts require explicit modifiers, known keys, and supported actions", () => {
  expect(systemShortcut({ action: "toggle", key: "Ctrl+Alt+Space" })).toEqual({ action: "toggle", key: "Ctrl+Alt+Space", modifiers: 3, virtualKey: 32 });
  expect(systemShortcut({ action: "open", key: "Ctrl+Alt+Home" }).virtualKey).toBe(36);
  expect(systemShortcut({ action: "back", key: "Ctrl+Alt+Left" }).virtualKey).toBe(37);
  expect(systemShortcut({ action: "forward", key: "Ctrl+Alt+F24" }).virtualKey).toBe(135);
  for (const key of ["Space", "A", "Shift+A", "Ctrl+Ctrl+A", "Ctrl+MediaPlayPause", "Ctrl+F25", "Ctrl+", "Ctrl+toString", "toString+A"]) expect(systemShortcut({ action: "toggle", key })).toBeNull();
  expect(systemShortcut({ action: "quit", key: "Ctrl+Alt+Q" })).toBeNull();
});
