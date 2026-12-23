<script lang="ts">
  import { localization } from "./localization";
  import { onDestroy, untrack } from "svelte";
  import UiButton from "@karatala/ui/UiButton.svelte";
  import UiHelp from "@karatala/ui-rachana/UiHelp.svelte";
  import ErrorNotice from "./ErrorNotice.svelte";
  import TextEditor from "./TextEditor.svelte";
  import { registerApplicationWriter } from "./application-writes";
  import { iconPaths } from "./icon-paths";
  import { sourceBridge, sourceErrorText } from "./source-client";
  import { validSourceIdRules } from "./source-file-id";

  let { active }: { active: boolean } = $props();
  const russian = $derived($localization.language === "ru");
  const text = (english: string, translation: string) => russian ? translation : english;
  let loaded = $state(false), busy = $state(false);
  let draft = $state("[]"), baseline = $state("[]"), failure = $state("");
  let retry = $state<() => Promise<void>>();
  const example = '[{"host":"example.org","prefix":"ex","segment":1}]';
  const dirty = $derived(draft !== baseline);
  onDestroy(registerApplicationWriter(async () => {
    if (busy || dirty) throw new Error(text("Save the filename rules before continuing.", "Сохраните правила имён файлов перед продолжением."));
  }));
  $effect(() => { if (active && !loaded) untrack(() => { void refresh(); }); });
  async function refresh() {
    const bridge = sourceBridge();
    if (!bridge || busy) return;
    busy = true;
    failure = "";
    try {
      const { idRules } = await bridge.getState();
      if (!idRules) throw new Error("Cannot read filename rules. / Не удалось загрузить правила имён файлов.");
      baseline = draft = JSON.stringify(idRules, null, 2);
      loaded = true;
    } catch (problem) { failure = sourceErrorText(problem); retry = refresh; }
    finally { busy = false; }
  }
  async function save() {
    const bridge = sourceBridge();
    if (!bridge || !loaded || !dirty || busy) return;
    failure = "";
    retry = undefined;
    let rules: unknown;
    try { rules = JSON.parse(draft); } catch { /* Report the same correction below. */ }
    if (!validSourceIdRules(rules)) {
      failure = text("Invalid filename rules. Check the example and use unique prefixes.", "Неверные правила имён файлов. Сверьтесь с примером и используйте разные префиксы.");
      return;
    }
    busy = true;
    try {
      const result = await bridge.command({ type: "source-id-rules", rules });
      baseline = draft = JSON.stringify(result.idRules ?? rules, null, 2);
    } catch (problem) { failure = sourceErrorText(problem); retry = save; }
    finally { busy = false; }
  }
</script>

<section aria-label={text("Filename source IDs", "ID источника в имени файла")}>
  <header>
    <h3>{text("Filename source IDs", "ID источника в имени файла")}</h3>
    <UiHelp label={text("Filename rules help", "Справка о правилах имён файлов")} sections={[{title:text("Source IDs", "ID источников"), text:text(`YouTube uses yt_ID. For another service, specify a hostname, prefix, and query parameter or zero-based path segment. Example ${example}.`, `Для YouTube используется yt_ID. Для другого сервиса укажите домен, префикс и параметр запроса или номер части пути с нуля. Пример ${example}.`)}]} />
    <UiButton label={text("Save filename rules", "Сохранить правила имён файлов")} disabled={!loaded || busy || !dirty} variant="icon" path={iconPaths.save} onclick={save} />
  </header>
  <TextEditor label={text("Filename rules", "Правила имён файлов")} language="json" rows={3} maxLength={8192} bind:value={draft} disabled={!loaded || busy} />
  <ErrorNotice message={failure} action={retry ? {label:text("Retry", "Повторить"), run:retry} : undefined} />
</section>

<style>
  section { min-width: 0; margin-top: 14px; }
  header { display: flex; align-items: center; gap: 4px; padding-block: 2px; }
  h3 { flex: 1; min-width: 0; margin: 0; font-size: var(--ui-font-normal); font-weight: 600; color: var(--karatala-color-muted); }
</style>
