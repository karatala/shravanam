import { expect, test } from "bun:test";
import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import { mkdtemp, readFile, mkdir } from "node:fs/promises";
import { join } from "node:path";
import { createSystemControls } from "../desktop/system-controls.js";
import { defaultSystemControlSettings, validSystemControlSettings, capturedSystemShortcut } from "../src/system-controls";
import { validPlaybackCommand } from "../src/playback";

function fixture(profile?: string) {
  const helper = Object.assign(new EventEmitter(), { stdin: new PassThrough(), stdout: new PassThrough(), stderr: new PassThrough(), exitCode: null as number | null, signalCode: null });
  helper.kill = () => { helper.exitCode = 0; helper.emit("exit", 0); return true; };
  const sent: any[] = [], commands: unknown[] = [], owners: boolean[] = [];
  let activities = 0;
  helper.stdin.on("data", chunk => { for (const line of chunk.toString().trim().split("\n")) sent.push(JSON.parse(line)); });
  const controls = createSystemControls({ profile, getPlaybackState: () => ({ items: [], currentId: "book", loading: false, paused: true, time: 30, duration: 60, backward: 15, forward: 30 }), command: value => { commands.push(value); }, onScreenActivity: () => { activities++; }, onMediaOwner: value => { owners.push(value); } }, { platform: "linux", spawnProcess: () => helper, helperOptions: { which: () => "/python" } });
  const receive = (message: unknown) => helper.stdout.write(JSON.stringify(message) + "\n");
  receive({ type: "ready", capabilities: { media: true, shortcuts: "native", screenLock: true, displayPower: true, activity: true } });
  receive({ type: "configured", shortcuts: [] });
  return { controls, commands, owners, sent, receive, activities: () => activities };
}
test("only media keys are enabled by default and custom shortcut validation rejects duplicates", () => {
  expect(defaultSystemControlSettings()).toEqual({ mediaEnabled: true, shortcuts: [] });
  expect(validSystemControlSettings({ mediaEnabled: true, shortcuts: [{ action: "toggle", key: "Ctrl+Alt+P" }] })).toBe(true);
  for (const value of [null, {}, { mediaEnabled: "true", shortcuts: [] }, { mediaEnabled: true, shortcuts: [{ action: "open", key: "Space" }] }, { mediaEnabled: true, shortcuts: [{ action: "toggle", key: "Ctrl+P" }, { action: "open", key: "Control+P" }] }, { mediaEnabled: true, shortcuts: [{ action: "toggle", key: "Ctrl+P" }, { action: "toggle", key: "Ctrl+T" }] }]) expect(validSystemControlSettings(value)).toBe(false);
  expect(validPlaybackCommand({ type: "system-controls", value: defaultSystemControlSettings() })).toBe(true);
  expect(capturedSystemShortcut({ code: "KeyP", ctrlKey: true, altKey: true, shiftKey: false, metaKey: false })).toBe("Ctrl+Alt+P");
  expect(capturedSystemShortcut({ code: "Space", ctrlKey: false, altKey: false, shiftKey: false, metaKey: false })).toBeNull();
});
test("default helper configuration never requests global shortcuts", async () => {
  const current = fixture();
  try {
    await current.controls.ready();
    expect(current.sent.find(message => message.type === "configure")).toEqual({ type: "configure", mediaEnabled: true, shortcuts: [] });
    expect(current.controls.snapshot().shortcuts).toEqual([]);
    expect(current.controls.snapshot().error).toBe("");
  } finally { current.controls.terminate(); }
});
test("private configuration survives restart and disabled media keys retain device observation and explicit shortcuts", async () => {
  const profile = await mkdtemp(join(process.cwd(), "tmp", "system-controls-settings-"));
  const selected = { mediaEnabled: false, shortcuts: [{ action: "back" as const, key: "Ctrl+Alt+B" }] };
  const current = fixture(profile);
  try {
    await current.controls.configure(selected);
    expect(await readFile(join(profile, "config.ini"), "utf8")).toBe("[Hotkeys]\nMediaKeys=0\nPlayPause=\nBack=Ctrl+Alt+B\nForward=\nOpen=\n");
    expect(current.sent.filter(message => message.type === "configure").at(-1)).toMatchObject({ mediaEnabled: false, shortcuts: [{ action: "back", key: "Ctrl+Alt+B" }] });
    current.receive({ type: "action", action: "play" });
    current.receive({ type: "action", action: "back", origin: "shortcut" });
    current.receive({ type: "device", sessionLocked: true, displayOff: true, activity: true });
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(current.commands).toEqual([{ type: "seek", time: 15 }]);
    expect(current.controls.screenLocked()).toBe(true);
    expect(current.activities()).toBe(1);
    expect(current.owners.at(-1)).toBe(true); // mpv must stay suppressed while the OS media session is off.
    expect(JSON.stringify(current.controls.snapshot())).not.toContain(profile);
  } finally { current.controls.terminate(); }
  const reopened = fixture(profile);
  try {
    expect(reopened.controls.snapshot().settings).toEqual(selected);
    await reopened.controls.configure({ mediaEnabled: true, shortcuts: [] });
    reopened.receive({ type: "configured", shortcuts: [] });
    expect(reopened.controls.snapshot().settings).toEqual(defaultSystemControlSettings());
    expect(reopened.controls.snapshot().error).toBe("");
    expect(reopened.sent.filter(message => message.type === "configure").at(-1)).toEqual({ type: "configure", mediaEnabled: true, shortcuts: [] });
  } finally { reopened.controls.terminate(); }
});
test("failed settings write retains the accepted configuration and can recover", async () => {
  const profile = await mkdtemp(join(process.cwd(), "tmp", "system-controls-failure-"));
  const current = fixture(profile), blocked = join(profile, "config.ini");
  await mkdir(blocked);
  try {
    await current.controls.configure({ mediaEnabled: false, shortcuts: [] });
    expect(current.controls.snapshot().settings).toEqual(defaultSystemControlSettings());
    expect(current.controls.snapshot().error).toContain("Cannot save");
    const { rename } = await import("node:fs/promises");
    await rename(blocked, join(profile, "blocked-write-fixture"));
    await current.controls.configure({ mediaEnabled: false, shortcuts: [] });
    expect(current.controls.snapshot().settings.mediaEnabled).toBe(false);
    expect(current.controls.snapshot().error).toBe("");
  } finally { current.controls.terminate(); }
});
