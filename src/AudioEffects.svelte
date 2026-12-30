<script lang="ts">
  import { registerApplicationWriter } from "./application-writes";
  import ErrorNotice from "./ErrorNotice.svelte";
  import UiButton from "@karatala/ui/UiButton.svelte";
  import UiCheckboxButton from "@karatala/ui-rachana/UiCheckboxButton.svelte";
  import UiNumberStepper from "@karatala/ui-rachana/UiNumberStepper.svelte";
  import { onDestroy } from "svelte";
  import { defaultAudioEffects, recordingAudioEffects, validAudioEffects, validNoiseProfile, type AudioEffectsSettings } from "./audio-effects";
  import { EditorAutosave } from "./editor-autosave";
  import { hashText } from "./data/archive";
  import type { Library } from "./data/model";
  import type { LibraryCommand } from "./library";
  import type { PlaybackCommand, PlaybackState } from "./playback";
  import { iconPaths, type IconName } from "./icon-paths";
  import Icon from "./Icon.svelte";
  import { recordingHistory } from "./recording-history";
  /**
   * The sound effects of a recording. Each change is a step of the one history of the recording (src/recording-history.ts): quick changes of one control join, and Undo puts the earlier effects back.
   * onedit turns the pencil of the details on after a change, so Undo shows at once (owner choice of 2026-12-29). historyOwner is the panel whose steps go when it closes.
   */
  let { library, mediaId, state: playback, oncommand, onlibrarycommand, russian, onerror = () => {}, onedit, historyOwner }: { library: Library; mediaId: string; state: PlaybackState; oncommand: (command: PlaybackCommand) => Promise<unknown>; onlibrarycommand: (command: LibraryCommand) => Promise<unknown>; russian: boolean; onerror?: (message: string) => void; onedit?: () => void; historyOwner?: object } = $props();
  const text = (english: string, translation: string) => russian ? translation : english;
  let owner = $state("");
  let loadedSignature = $state("");
  let draft = $state<AudioEffectsSettings>(structuredClone($state.snapshot(defaultAudioEffects)));
  const drafts = new Map<string, AudioEffectsSettings>();
  let pending = $state(false);
  let failure = $state("");
  let learningTarget = $state<{ mediaId: string; id: string; start: number; end: number; accepted: boolean } | null>(null);
  const autosave = new EditorAutosave(status => { pending = !!status.pending; if (status.error) failure = text("Cannot save effects. Retry.", "Не удалось сохранить эффекты. Повторите."); else if (!status.pending) failure = ""; });
  onDestroy(registerApplicationWriter(async () => { await autosave.finish(); if (pending || drafts.size) throw new Error(text("Save effects before continuing.", "Сохраните эффекты перед продолжением.")); }));
  onDestroy(() => { void autosave.finish(); });
  const current = $derived((playback.libraryMediaId ?? playback.currentId) === mediaId && !!playback.currentId);
  const looping = $derived(current && !!playback.audioLoop);
  const audition = $derived(current && playback.audioEffectsSupported === true && playback.audioAuditionReady !== false && !playback.loading);
  $effect(() => {
    const target = mediaId, saved = recordingAudioEffects(library.records, target), signature = JSON.stringify(saved);
    if (owner !== target) {
      owner = target; loadedSignature = signature;
      draft = structuredClone($state.snapshot(drafts.get(target) ?? saved ?? { ...defaultAudioEffects, ...(current && playback.tapeRate !== undefined ? { tapeRate: playback.tapeRate } : {}) }));
    } else if (saved && signature !== loadedSignature && !pending && !drafts.has(target)) { loadedSignature = signature; draft = structuredClone($state.snapshot(saved)); }
  });
  function numberField(change: (value: number) => void) {
    return { required: true, oninput: (event: Event & { currentTarget: HTMLInputElement }) => { if (event.currentTarget.validity.valid) change(event.currentTarget.valueAsNumber); } };
  }
  function update(next: AudioEffectsSettings) {
    if (!validAudioEffects(next)) return;
    const target = mediaId, before = structuredClone($state.snapshot(draft)), after = structuredClone($state.snapshot(next));
    if (JSON.stringify(before) === JSON.stringify(after)) return;
    // Undo and Redo of a step of another recording write that recording, not the shown one.
    const write = (settings: AudioEffectsSettings) => { if (mediaId === target) apply(target, settings); else { drafts.set(target, settings); save(target, settings); } };
    recordingHistory.push(target, { tab: "fx", key: "fx:" + target, sets: true, owner: historyOwner, undo: () => write(before), redo: () => write(after) });
    apply(target, after);
    onedit?.();
  }
  /** Reset of the FX edit row: every effect off; Undo brings them back. */
  export function reset() { update({ ...structuredClone($state.snapshot(defaultAudioEffects)), noise: { ...structuredClone($state.snapshot(defaultAudioEffects)).noise, sampleStart: draft.noise.sampleStart, sampleEnd: draft.noise.sampleEnd } }); }
  function apply(target: string, next: AudioEffectsSettings) {
    const value = structuredClone(next);
    draft = value; drafts.set(target, value); failure = "";
    save(target, value);
  }
  function save(target: string, value: AudioEffectsSettings) {
    const existing = library.records.find(record => record.kind === "audio-effects" && record.value.mediaId === target);
    autosave.schedule(target, async () => {
      const id = existing?.id ?? "fx-" + await hashText(target);
      await onlibrarycommand({ type: "save", kind: "audio-effects", id, value: { mediaId: target, settings: value } });
      if (JSON.stringify(drafts.get(target)) === JSON.stringify(value)) drafts.delete(target);
    });
  }
  async function action(command: PlaybackCommand) { try { await oncommand(command); } catch { onerror(text("Cannot preview this fragment. Open the recording in the player and retry.", "Не удалось прослушать фрагмент. Откройте запись в плеере и повторите.")); } }
  async function measureNoise() {
    const target = { mediaId, id: playback.currentId!, start: draft.noise.sampleStart, end: draft.noise.sampleEnd, accepted: false };
    try {
      await autosave.finish();
      if (pending || mediaId !== target.mediaId || playback.currentId !== target.id) return;
      learningTarget = target; learned = "";
      await oncommand({ type: "audio-noise-learn", id: target.id, start: target.start, end: target.end });
      if (learningTarget?.id === target.id && learningTarget.start === target.start && learningTarget.end === target.end) learningTarget = { ...target, accepted: true };
    } catch { learningTarget = null; onerror(text("Cannot measure this fragment. Check access, finish saving effects and retry.", "Не удалось измерить фрагмент. Проверьте доступ, завершите сохранение эффектов и повторите.")); }
  }
  let learned = "";
  const activeCount = $derived([draft.tapeRate !== 100, draft.equalizer.enabled, draft.compressor.enabled, draft.limiter.enabled, draft.noise.enabled].filter(Boolean).length);
  const signed = (value: number) => value > 0 ? `+${value}` : String(value);
  $effect(() => {
    const target = learningTarget;
    if (!current || !target?.accepted || target.mediaId !== mediaId || target.id !== playback.currentId || target.start !== draft.noise.sampleStart || target.end !== draft.noise.sampleEnd || typeof playback.noiseLearnedDb !== "number" || playback.noiseLearning) return;
    const signature = `${mediaId}:${playback.noiseLearnedDb}:${JSON.stringify(playback.noiseLearnedProfile)}:${draft.noise.sampleStart}:${draft.noise.sampleEnd}`;
    if (learned === signature) return;
    learned = signature;
    learningTarget = null;
    update({ ...draft, noise: { ...draft.noise, floorDb: Math.round(playback.noiseLearnedDb * 10) / 10, ...(validNoiseProfile(playback.noiseLearnedProfile) ? { profile: playback.noiseLearnedProfile } : {}) } });
  });

</script>

{#snippet head(icon: IconName, label: string, enabled: boolean, onchange: (enabled: boolean) => void, summary: string)}
  <div class="effect-head">
    <span class="effect-icon"><Icon name={icon} size={18} /></span>
    <span class="effect-name">{label}{#if enabled && summary}<small class="effect-summary">{summary}</small>{/if}</span>
    <UiCheckboxButton compact appearance="mark" {label} checked={enabled} {onchange} text="" />
  </div>
{/snippet}
{#snippet stepper(caption: string, label: string, value: number, min: number, max: number, step: number, suffix: string, change: (value: number) => void)}
  <div class="control-field"><span>{caption}</span><UiNumberStepper {label} {value} {min} {max} {step} {suffix} field={numberField(change)} /></div>
{/snippet}

<section class="effects" aria-label={text("Recording effects", "Эффекты записи")}>
  <ErrorNotice message={current ? playback.audioEffectsError : ""} />
  <ErrorNotice message={failure} action={{label: text("Retry", "Повторить"), run: () => autosave.retry()}} />
  <header class="effects-status">
    <span>{activeCount ? text(`Active: ${activeCount}`, `Включено: ${activeCount}`) : text("No effects", "Эффекты выключены")}</span>
    {#if pending}<small>{text("Saving…", "Сохранение…")}</small>{:else if !playback.audioEffectsSupported}<small>{text("Update the app to hear effects", "Обновите приложение, чтобы слышать эффекты")}</small>{:else if !current}<small>{text("Open in the player to preview", "Откройте в плеере для прослушивания")}</small>{/if}
  </header>
  <div class="effect-card" class:enabled={draft.tapeRate !== 100}>
    {@render head("cassette", text("Cassette correction", "Коррекция кассеты"), draft.tapeRate !== 100, enabled => update({ ...draft, tapeRate: enabled ? 95 : 100 }), `${draft.tapeRate}%`)}
    {#if draft.tapeRate !== 100}<div class="fields">{@render stepper(text("Speed", "Скорость"), text("Cassette correction", "Коррекция кассеты"), draft.tapeRate, 80, 120, 1, "%", value => update({ ...draft, tapeRate: value }))}</div>{/if}
  </div>
  <div class="effect-card" class:enabled={draft.equalizer.enabled}>
    {@render head("equalizer", text("Equalizer", "Эквалайзер"), draft.equalizer.enabled, enabled => update({ ...draft, equalizer: { ...draft.equalizer, enabled } }), [draft.equalizer.low, draft.equalizer.mid, draft.equalizer.high].map(signed).join(" / ") + " dB")}
    {#if draft.equalizer.enabled}<div class="fields bands">{#each [{key: "low" as const, name: "125 Hz"}, {key: "mid" as const, name: "1 kHz"}, {key: "high" as const, name: "8 kHz"}] as band}{@render stepper(band.name, band.name, draft.equalizer[band.key], -12, 12, 0.5, "dB", value => update({ ...draft, equalizer: { ...draft.equalizer, [band.key]: value } }))}{/each}</div>{/if}
  </div>
  <div class="effect-card" class:enabled={draft.compressor.enabled}>
    {@render head("compressor", text("Compressor", "Компрессор"), draft.compressor.enabled, enabled => update({ ...draft, compressor: { ...draft.compressor, enabled } }), `${draft.compressor.thresholdDb} dB · ${draft.compressor.ratio}:1`)}
    {#if draft.compressor.enabled}<div class="fields">
      {@render stepper(text("Threshold", "Порог"), text("Compressor threshold", "Порог компрессора"), draft.compressor.thresholdDb, -60, 0, 1, "dB", value => update({ ...draft, compressor: { ...draft.compressor, thresholdDb: value } }))}
      {@render stepper(text("Ratio", "Сжатие"), text("Compression ratio", "Степень сжатия"), draft.compressor.ratio, 1, 20, 0.5, ":1", value => update({ ...draft, compressor: { ...draft.compressor, ratio: value } }))}
      {@render stepper(text("Attack", "Атака"), text("Compressor attack", "Атака компрессора"), draft.compressor.attackMs, 1, 100, 1, "ms", value => update({ ...draft, compressor: { ...draft.compressor, attackMs: value } }))}
      {@render stepper(text("Release", "Спад"), text("Compressor release", "Спад компрессора"), draft.compressor.releaseMs, 20, 2000, 20, "ms", value => update({ ...draft, compressor: { ...draft.compressor, releaseMs: value } }))}
    </div>{/if}
  </div>
  <div class="effect-card" class:enabled={draft.limiter.enabled}>
    {@render head("limiter", text("Limiter", "Лимитер"), draft.limiter.enabled, enabled => update({ ...draft, limiter: { ...draft.limiter, enabled } }), `${draft.limiter.ceilingDb} dB`)}
    {#if draft.limiter.enabled}<div class="fields">{@render stepper(text("Ceiling", "Предел"), text("Limiter ceiling", "Предел лимитера"), draft.limiter.ceilingDb, -20, 0, 0.5, "dB", value => update({ ...draft, limiter: { ...draft.limiter, ceilingDb: value } }))}</div>{/if}
  </div>
  <div class="effect-card" class:enabled={draft.noise.enabled}>
    {@render head("noise", text("Noise suppression", "Подавление шума"), draft.noise.enabled, enabled => update({ ...draft, noise: { ...draft.noise, enabled } }), `−${draft.noise.reductionDb} dB`)}
    {#if draft.noise.enabled}<div class="fields">
      {@render stepper(text("Noise floor", "Уровень шума"), text("Noise floor", "Уровень шума"), draft.noise.floorDb, -90, -10, 0.1, "dB", value => update({ ...draft, noise: { ...draft.noise, floorDb: value } }))}
      {@render stepper(text("Reduction", "Подавление"), text("Noise reduction", "Подавление шума"), draft.noise.reductionDb, 0, 40, 1, "dB", value => update({ ...draft, noise: { ...draft.noise, reductionDb: value } }))}
    </div>
    <div class="sample">
      <span class="sample-caption">{text("Noise sample", "Образец шума")}</span>
      <div class="fields">
        {@render stepper(text("From", "От"), text("Noise sample start", "Начало образца шума"), draft.noise.sampleStart, 0, playback.duration || 10000000, 0.1, text("sec", "сек"), value => update({ ...draft, noise: { ...draft.noise, sampleStart: Math.round(value * 10) / 10, sampleEnd: Math.max(Math.round(value * 10) / 10 + 0.1, Math.min(draft.noise.sampleEnd, value + 30)) } }))}
        {@render stepper(text("To", "До"), text("Noise sample end", "Конец образца шума"), draft.noise.sampleEnd, draft.noise.sampleStart + 0.1, Math.min(draft.noise.sampleStart + 30, playback.duration || 10000030), 0.1, text("sec", "сек"), value => update({ ...draft, noise: { ...draft.noise, sampleEnd: Math.round(value * 10) / 10 } }))}
      </div>
      <div class="sample-actions"><UiButton size="medium" label={looping ? text("Stop loop", "Выключить повтор") : text("Loop sample", "Повторять фрагмент")} text={looping ? text("Stop loop", "Стоп повтора") : text("Loop", "Повтор")} path={iconPaths.refresh} active={looping} disabled={!audition || playback.noiseLearning} onclick={() => action({ type: "audio-loop", id: playback.currentId!, start: draft.noise.sampleStart, end: draft.noise.sampleEnd, enabled: !looping })} /><UiButton size="medium" label={text("Measure noise", "Измерить шум")} text={current && playback.noiseLearning ? text("Measuring…", "Измерение…") : text("Measure noise", "Измерить шум")} path={iconPaths.noise} disabled={!audition || playback.noiseLearning} onclick={() => { void measureNoise(); }} /></div>
    </div>
    {/if}
  </div>
</section>
<style>
  .effects { display: grid; gap: var(--app-space-2); min-width: 0; }
  .effects-status { display: flex; align-items: baseline; justify-content: space-between; gap: var(--app-space-2); padding: 0 var(--app-space-half); font-size: var(--ui-font-small); color: var(--karatala-color-muted); text-transform: uppercase; letter-spacing: .04em; }
  .effects-status small { text-transform: none; letter-spacing: 0; }
  .effect-card { display: grid; gap: var(--app-space-2); padding: var(--app-space-2) var(--app-space-2); border-radius: var(--app-radius-control); border-inline-start: 3px solid transparent; background: var(--karatala-color-surface); min-width: 0; transition: border-color .15s, background-color .15s; }
  .effect-card.enabled { border-inline-start-color: var(--karatala-color-focus); background: color-mix(in srgb, var(--karatala-color-focus) 6%, var(--karatala-color-surface)); }
  .effect-head { display: flex; align-items: center; gap: var(--app-space-2); min-height: 28px; min-width: 0; }
  .effect-icon { display: grid; place-items: center; flex: 0 0 28px; height: 28px; border-radius: 50%; color: var(--karatala-color-muted); background: var(--karatala-color-background); }
  .enabled .effect-icon { color: var(--karatala-color-focus); }
  .effect-name { flex: 1; display: grid; min-width: 0; font-weight: 600; overflow-wrap: anywhere; }
  .effect-card:not(.enabled) .effect-name { font-weight: 400; color: var(--karatala-color-muted); }
  .effect-summary { font-weight: 400; font-variant-numeric: tabular-nums; }
  .fields { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 128px), 1fr)); gap: var(--app-space-2) var(--app-space-2); }
  .bands { grid-template-columns: repeat(3, minmax(0, 1fr)); }
  .control-field { display: grid; gap: var(--app-space-1); font-size: var(--ui-font-small); color: var(--karatala-color-muted); min-width: 0; }
  .sample { display: grid; gap: var(--app-space-2); padding-top: var(--app-space-2); border-top: 1px solid color-mix(in srgb, var(--karatala-color-muted) 20%, transparent); }
  .sample-caption { font-size: var(--ui-font-small); color: var(--karatala-color-muted); }
  .sample-actions { display: flex; align-items: center; flex-wrap: wrap; gap: var(--app-space-2); justify-content: flex-end; }
  small { font-size: var(--ui-font-small); color: var(--karatala-color-muted); }
  @media (max-width: 300px) { .bands { grid-template-columns: minmax(0, 1fr); } }
</style>
