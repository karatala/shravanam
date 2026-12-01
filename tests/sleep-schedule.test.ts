import { expect, test } from "bun:test";
import { AdaptiveSleepTimer, type SleepContext } from "../src/sleep-engine";
import { defaultSleepSettings, defaultSpeechSettings, type SleepCommand, type SleepEffect, type SleepSettings, type TimeWindow } from "../src/sleep";
import { notificationPreferences } from "../src/notifications";

const date = (hour: number, minute: number, second = 0, day = 1) => new Date(2026, 11, day, hour, minute, second);
const night: TimeWindow = { enabled: true, start: "21:00", end: "06:00", days: [0, 1, 2, 3, 4, 5, 6] };
function fixture(start: Date, options: Partial<SleepSettings> = {}, locked: boolean | null = true) {
  const timer = new AdaptiveSleepTimer({ ...defaultSleepSettings, firstMinutes: 1, repeatMinutes: 1, signalSeconds: 5, repeats: 1, schedule: night, ...options }, { ...defaultSpeechSettings, enabled: false });
  const context: SleepContext = { mediaId: "book", time: 100, playing: true, available: true, volume: 80, screenLocked: locked === null ? undefined : locked };
  let elapsed = 0, wall = start;
  function apply(effects: SleepEffect[]) { for (const effect of effects) { if (effect.type === "volume") context.volume = effect.value; if (effect.type === "pause") context.playing = false; if (effect.type === "resume") context.playing = true; } return effects; }
  apply(timer.tick(context, elapsed, wall));
  return {
    timer, context,
    step() { elapsed += 1000; wall = new Date(wall.getTime() + 1000); if (context.playing) context.time++; return apply(timer.tick(context, elapsed, wall)); },
    advance(seconds: number) { const effects: SleepEffect[] = []; for (let index = 0; index < seconds; index++) effects.push(...this.step()); return effects; },
    at(next: Date) { elapsed += 1000; wall = next; return apply(timer.tick(context, elapsed, wall)); },
    command(type: "start" | "respond" | "stop") { return apply(timer.command({ type }, context, elapsed, wall)); },
    commandAt(command: SleepCommand, next: Date) { elapsed += 1000; wall = next; return apply(timer.command(command, context, elapsed, wall)); },
    activity() { return apply(timer.command({ type: "activity", kind: "volume" }, context, elapsed, wall)); },
  };
}

test("the awake boundary ends every running scheduled phase before another signal or automatic pause", () => {
  for (const scenario of [
    { start: date(5, 59, 10), seconds: 49, phase: "countdown", settings: {} },
    { start: date(5, 58, 40), seconds: 79, phase: "signal", settings: { signalSeconds: 30 } },
    { start: date(5, 58), seconds: 119, phase: "repeat", settings: {} },
    { start: date(5, 57, 53), seconds: 126, phase: "signal", settings: {} },
    { start: date(5, 58), seconds: 119, phase: "paused", settings: { repeats: 0 } },
    { start: date(5, 55), seconds: 299, phase: "expired", settings: { responseMinutes: 0 } },
  ]) {
    const check = fixture(scenario.start, scenario.settings); check.advance(scenario.seconds);
    expect(check.timer.phase).toBe(scenario.phase);
    const playing = check.context.playing, history = JSON.stringify(check.timer.snapshot().timeline), effects = check.step();
    expect(check.timer.snapshot()).toMatchObject({ phase: "idle", remainingSeconds: 0, totalRemainingSeconds: 0 });
    expect(effects).toContainEqual({ type: "signal-stop" });
    expect(effects.some(effect => ["signal-start", "reset-signal", "pause", "resume"].includes(effect.type))).toBe(false);
    expect(check.context.volume).toBe(80);
    expect(check.context.playing).toBe(playing);
    expect(JSON.stringify(check.timer.snapshot().timeline)).toBe(history);
    expect(check.timer.snapshot().marker?.pausedAt === null).toBe(false);
  }
});

test("a scheduled cycle cannot restart during the awake window and the next sleep window starts with its full delay", () => {
  const check = fixture(date(5, 59, 10)); check.advance(50);
  for (const operation of [() => check.activity(), () => check.command("start"), () => check.command("respond"), () => check.advance(120)]) {
    const effects = operation();
    expect(check.timer.phase).toBe("idle");
    expect(effects.some(effect => ["signal-start", "reset-signal", "pause", "resume"].includes(effect.type))).toBe(false);
  }
  check.at(date(21, 0));
  expect(check.timer.snapshot()).toMatchObject({ phase: "countdown", remainingSeconds: 60 });
  expect(check.advance(59).some(effect => effect.type === "signal-start")).toBe(false);
  expect(check.step().some(effect => effect.type === "signal-start")).toBe(true);
});

test("same-day and overnight schedules close at their exact end and respect the starting weekday", () => {
  const sameDay = fixture(date(8, 59, 10), { schedule: { ...night, start: "08:00", end: "09:00" } });
  sameDay.advance(50); expect(sameDay.timer.phase).toBe("idle");
  const mondayNight = fixture(date(5, 59, 10), { schedule: { ...night, days: [1] } });
  mondayNight.advance(50); expect(mondayNight.timer.phase).toBe("idle");
  mondayNight.at(date(21, 0)); expect(mondayNight.timer.phase).toBe("idle");
  mondayNight.at(date(21, 0, 0, 7)); expect(mondayNight.timer.phase).toBe("countdown");
  const allTuesday = fixture(date(23, 59, 10), { schedule: { enabled: true, start: "00:00", end: "00:00", days: [2] } });
  allTuesday.advance(50); expect(allTuesday.timer.phase).toBe("idle");
});

test("schedule boundaries do not weaken the authoritative locked-screen requirement or restrict unscheduled timers", () => {
  for (const locked of [false, null]) {
    const check = fixture(date(5, 58), {}, locked);
    expect(check.advance(119).some(effect => effect.type === "signal-start")).toBe(false);
    expect(check.timer.remainingSeconds).toBe(60);
    check.step(); expect(check.timer.phase).toBe("idle");
  }
  const manual = fixture(date(12, 0), { schedule: { ...night, enabled: false } });
  manual.command("start");
  expect(manual.advance(60).some(effect => effect.type === "signal-start")).toBe(true);
});

test("a missed awake interval cannot carry the previous signal into another scheduled sleep window", () => {
  const check = fixture(date(5, 57, 53)); check.advance(126);
  expect(check.timer.phase).toBe("signal");
  expect(check.context.volume).toBeLessThan(80);
  const effects = check.at(date(21, 0));
  expect(check.timer.snapshot()).toMatchObject({ phase: "countdown", remainingSeconds: 60 });
  expect(effects).toContainEqual({ type: "signal-stop" });
  expect(effects.some(effect => effect.type === "signal-start" || effect.type === "pause")).toBe(false);
  check.command("stop"); expect(check.context.volume).toBe(80);
});

test("an explicit scheduled start while playback is paused belongs to the selected sleep window", () => {
  const timer = new AdaptiveSleepTimer({ ...defaultSleepSettings, firstMinutes: 1, schedule: night });
  const context: SleepContext = { mediaId: "book", time: 100, playing: false, available: true, volume: 80, screenLocked: true };
  timer.command({ type: "start" }, context, 0, date(23, 0));
  timer.tick(context, 1000, date(23, 0, 1));
  expect(timer.snapshot()).toMatchObject({ phase: "countdown", remainingSeconds: 60, waitingFor: "playback" });
  const effects = timer.tick(context, 2000, date(6, 0, 0, 2));
  expect(timer.phase).toBe("idle");
  expect(effects).toContainEqual({ type: "signal-stop" });
  expect(effects.some(effect => effect.type === "resume")).toBe(false);
});

test("an input or settings command at the awake boundary cannot restart noise before the next timer tick", () => {
  for (const command of [
    { type: "start" }, { type: "respond" }, { type: "activity", kind: "button" },
    { type: "configure", settings: { ...defaultSleepSettings, firstMinutes: 2, schedule: night }, speech: defaultSpeechSettings },
    { type: "notifications", notifications: notificationPreferences(defaultSleepSettings, defaultSpeechSettings) },
  ] as SleepCommand[]) {
    const check = fixture(date(5, 58, 40), { signalSeconds: 30 }); check.advance(70);
    expect(check.timer.phase).toBe("signal");
    const effects = check.commandAt(command, date(6, 0));
    expect(check.timer.phase).toBe("idle");
    expect(effects).toContainEqual({ type: "signal-stop" });
    expect(effects.some(effect => effect.type === "signal-start" || effect.type === "reset-signal")).toBe(false);
  }
});
