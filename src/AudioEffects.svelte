<script lang="ts">
  import { registerApplicationWriter } from "./application-writes";
  import ErrorNotice from "./ErrorNotice.svelte";
  import UiButton from "@karatala/ui-rachana/UiButton.svelte";
  import UiCheckboxButton from "@karatala/ui-rachana/UiCheckboxButton.svelte";
  import UiNumberStepper from "@karatala/ui-rachana/UiNumberStepper.svelte";
  import { onDestroy } from "svelte";
  import { defaultAudioEffects, recordingAudioEffects, validAudioEffects, validNoiseProfile, type AudioEffectsSettings } from "./audio-effects";
  import { EditorAutosave } from "./editor-autosave";
  import { hashText } from "./data/archive";
  import type { Library } from "./data/model";
  import type { LibraryCommand } from "./library";
  import type { PlaybackCommand, PlaybackState } from "./playback";
  import { iconPaths } from "./icon-paths";
  let { library, mediaId, state: playback, oncommand, onlibrarycommand, russian, onerror = () => {} }: { library: Library; mediaId: string; state: PlaybackState; oncommand: (command: PlaybackCommand) => Promise<unknown>; onlibrarycommand: (command: LibraryCommand) => Promise<unknown>; russian: boolean; onerror?: (message: string) => void } = $props();
  const text = (english: string, translation: string) => russian ? translation : english;
  let owner = $state("");
  let loadedSignature = $state("");
  let draft = $state<AudioEffectsSettings>(structuredClone($state.snapshot(defaultAudioEffects)));
  const drafts = new Map<string, AudioEffectsSettings>();
  let pending = $state(false);
  let failure = $state("");
  let learningTarget = $state<{ mediaId: string; id: string; start: number; end: number; accepted: boolean } | null>(null);
  const autosave = new EditorAutosave(status => { pending = !!status.pending; if (status.error) failure = text("Cannot save effects. Retry.", "Не удалось сохранить эффекты. Повторите."); else if (!status.pending) failure = ""; });
  onDestroy(registerApplicationWriter(async () => { await autosave.finish(); if (pending || drafts.size) throw new Error(text("Save effects before updating.", "Сохраните эффекты перед обновлением.")); }));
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
    const target = mediaId, value = structuredClone($state.snapshot(next));
    draft = value; drafts.set(target, value); failure = "";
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

<section class="effects" aria-label={text("Recording effects", "Эффекты записи")}>
  <ErrorNotice message={current ? playback.audioEffectsError : ""} />
  <ErrorNotice message={failure} action={{label: text("Retry", "Повторить"), run: () => autosave.retry()}} />
  <div class="effects-heading"><span>{text("Add an effect", "Добавить эффект")}</span><small role="status">{pending ? text("Saving…", "Сохранение…") : ""}</small><div class="retry-slot" class:inactive={!failure} aria-hidden={!failure}><UiButton label={text("Retry saving effects", "Повторить сохранение эффектов")} path={iconPaths.refresh} variant="icon" disabled={!failure} onclick={() => { void autosave.retry(); }} /></div></div>
  <div class="effect-card">
    <div class="effect-title"><UiCheckboxButton label={text("Cassette correction", "Коррекция кассеты")} checked={draft.tapeRate !== 100} onchange={enabled => update({ ...draft, tapeRate: enabled ? 95 : 100 })} />
      {#if draft.tapeRate !== 100}<UiNumberStepper label={text("Cassette correction", "Коррекция кассеты")} value={draft.tapeRate} min={80} max={120} step={1} suffix="%" field={numberField(value => update({ ...draft, tapeRate: value }))} />{/if}
    </div>
  </div>
  <div class="effect-card"><UiCheckboxButton label={text("Equalizer", "Эквалайзер")} checked={draft.equalizer.enabled} onchange={enabled => update({ ...draft, equalizer: { ...draft.equalizer, enabled } })} />
    {#if draft.equalizer.enabled}<div class="fields">{#each [{key: "low" as const, name: "125 Hz"}, {key: "mid" as const, name: "1 kHz"}, {key: "high" as const, name: "8 kHz"}] as band}<div class="control-field">{band.name}<UiNumberStepper label={band.name} value={draft.equalizer[band.key]} min={-12} max={12} step={0.5} suffix="dB" field={numberField(value => update({ ...draft, equalizer: { ...draft.equalizer, [band.key]: value } }))} /></div>{/each}</div>{/if}
  </div>
  <div class="effect-card"><UiCheckboxButton label={text("Compressor", "Компрессор")} checked={draft.compressor.enabled} onchange={enabled => update({ ...draft, compressor: { ...draft.compressor, enabled } })} />
    {#if draft.compressor.enabled}<div class="fields"><div class="control-field">{text("Threshold", "Порог")}<UiNumberStepper label={text("Compressor threshold", "Порог компрессора")} value={draft.compressor.thresholdDb} min={-60} max={0} step={1} suffix="dB" field={numberField(value => update({ ...draft, compressor: { ...draft.compressor, thresholdDb: value } }))} /></div><div class="control-field">{text("Ratio", "Сжатие")}<UiNumberStepper label={text("Compression ratio", "Степень сжатия")} value={draft.compressor.ratio} min={1} max={20} step={0.5} suffix=":1" field={numberField(value => update({ ...draft, compressor: { ...draft.compressor, ratio: value } }))} /></div><div class="control-field">{text("Attack", "Атака")}<UiNumberStepper label={text("Compressor attack", "Атака компрессора")} value={draft.compressor.attackMs} min={1} max={100} step={1} suffix="ms" field={numberField(value => update({ ...draft, compressor: { ...draft.compressor, attackMs: value } }))} /></div><div class="control-field">{text("Release", "Спад")}<UiNumberStepper label={text("Compressor release", "Спад компрессора")} value={draft.compressor.releaseMs} min={20} max={2000} step={20} suffix="ms" field={numberField(value => update({ ...draft, compressor: { ...draft.compressor, releaseMs: value } }))} /></div></div>{/if}
  </div>
  <div class="effect-card"><div class="effect-title"><UiCheckboxButton label={text("Limiter", "Лимитер")} checked={draft.limiter.enabled} onchange={enabled => update({ ...draft, limiter: { ...draft.limiter, enabled } })} />{#if draft.limiter.enabled}<UiNumberStepper label={text("Limiter ceiling", "Предел лимитера")} value={draft.limiter.ceilingDb} min={-20} max={0} step={0.5} suffix="dB" field={numberField(value => update({ ...draft, limiter: { ...draft.limiter, ceilingDb: value } }))} />{/if}</div></div>
  <div class="effect-card"><UiCheckboxButton label={text("Noise suppression", "Подавление шума")} checked={draft.noise.enabled} onchange={enabled => update({ ...draft, noise: { ...draft.noise, enabled } })} />
    {#if draft.noise.enabled}<div class="fields"><div class="control-field">{text("Noise floor", "Уровень шума")}<UiNumberStepper label={text("Noise floor", "Уровень шума")} value={draft.noise.floorDb} min={-90} max={-10} step={0.1} suffix="dB" field={numberField(value => update({ ...draft, noise: { ...draft.noise, floorDb: value } }))} /></div><div class="control-field">{text("Reduction", "Подавление")}<UiNumberStepper label={text("Noise reduction", "Подавление шума")} value={draft.noise.reductionDb} min={0} max={40} step={1} suffix="dB" field={numberField(value => update({ ...draft, noise: { ...draft.noise, reductionDb: value } }))} /></div></div>
    <div class="sample"><div class="control-field">{text("From", "От")}<UiNumberStepper label={text("Noise sample start", "Начало образца шума")} value={draft.noise.sampleStart} min={0} max={playback.duration || 10000000} step={0.1} suffix={text("sec", "сек")} field={numberField(value => update({ ...draft, noise: { ...draft.noise, sampleStart: Math.round(value * 10) / 10, sampleEnd: Math.max(Math.round(value * 10) / 10 + 0.1, Math.min(draft.noise.sampleEnd, value + 30)) } }))} /></div><div class="control-field">{text("To", "До")}<UiNumberStepper label={text("Noise sample end", "Конец образца шума")} value={draft.noise.sampleEnd} min={draft.noise.sampleStart + 0.1} max={Math.min(draft.noise.sampleStart + 30, playback.duration || 10000030)} step={0.1} suffix={text("sec", "сек")} field={numberField(value => update({ ...draft, noise: { ...draft.noise, sampleEnd: Math.round(value * 10) / 10 } }))} /></div></div>
    <div class="sample-actions"><UiButton label={looping ? text("Stop loop", "Выключить повтор") : text("Loop sample", "Повторять фрагмент")} text={looping ? text("Stop loop", "Стоп повтора") : text("Loop", "Повтор")} path={iconPaths.refresh} active={looping} disabled={!audition || playback.noiseLearning} onclick={() => action({ type: "audio-loop", id: playback.currentId!, start: draft.noise.sampleStart, end: draft.noise.sampleEnd, enabled: !looping })} /><UiButton label={text("Measure noise", "Измерить шум")} text={current && playback.noiseLearning ? text("Measuring…", "Измерение…") : text("Measure noise", "Измерить шум")} path={iconPaths.noise} disabled={!audition || playback.noiseLearning} onclick={() => { void measureNoise(); }} /></div>
    {/if}
  </div>
  {#if !playback.audioEffectsSupported}<small>{text("Saved for this recording. Update the app to apply these effects.", "Сохранено для этой записи. Обновите приложение, чтобы применять эффекты.")}</small>{:else if !current}<small>{text("Saved for this recording. Open it in the player to preview.", "Сохранено для этой записи. Откройте её в плеере для прослушивания.")}</small>{/if}
</section>
<style>
  .effects { display: grid; gap: 8px; min-width: 0; }
  .effects-heading, .effect-title, .sample-actions { display: flex; align-items: center; flex-wrap: wrap; gap: 6px; }
  .effects-heading { display: grid; grid-template-columns: minmax(0, 1fr) 7ch 26px; min-height: 26px; }
  .effects-heading small { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .retry-slot { display: flex; width: 26px; height: 26px; }
  .inactive { visibility: hidden; }
  .effect-card { padding: 6px; background: var(--ui-subtle-surface); border-radius: 4px; min-width: 0; }
  .fields, .sample { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 140px), 1fr)); gap: 6px; margin-top: 6px; }
  .control-field { display: grid; gap: 3px; font-size: 11px; color: var(--ui-text-muted); min-width: 0; }
  .sample-actions { margin-top: 6px; justify-content: space-between; }
  small { font-size: 10px; color: var(--ui-text-muted); }
</style>
