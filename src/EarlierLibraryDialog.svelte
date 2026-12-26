<script lang="ts">
  import UiButton from "@karatala/ui/UiButton.svelte";
  import UiSelect from "@karatala/ui-rachana/UiSelect.svelte";
  import UiModalDialog from "@karatala/ui-rachana/UiModalDialog.svelte";
  import { formatDateTime } from "@karatala/karatala-ts/date-format";
  import { dateFormat } from "./date-format";
  import type { EarlierLibrary, LibraryFacts } from "./data/folder-sync";
  import ErrorNotice from "./ErrorNotice.svelte";
  import BusyButton from "./BusyButton.svelte";

  let { earlier, busy, failure, russian, onanswer, onclose }: { earlier: EarlierLibrary; busy: boolean; failure: string; russian: boolean; /** The place of the chosen library, or null to keep the one on the phone. */ onanswer: (take: number | null) => Promise<void>; onclose: () => void } = $props();
  const text = (english: string, translation: string) => russian ? translation : english;
  const newest = () => earlier.there.reduce((best, library, idx) => library.readable && (best < 0 || library.changed > earlier.there[best].changed) ? idx : best, -1);
  let selected = $state(newest()), answer = $state<number | null>(null);
  const library = $derived(earlier.there[selected]);
  const reply = (take: number | null) => { answer = take; void onanswer(take); };
  const facts = (library: LibraryFacts) => `${text("recordings", "записей")} ${library.recordings}, ${text("changed", "изменена")} ${library.changed ? formatDateTime(library.changed, $dateFormat, russian ? "ru" : "en") : text("at an unknown time", "неизвестно когда")}`;
</script>

<UiModalDialog title={text("Which library to use?", "Какую оставить?")} layoutKey="earlier-library" onclose={() => { if (!busy) onclose(); }}>
  <ErrorNotice message={failure} action={{ label: text("Retry", "Повторить"), run: () => onanswer(answer) }} />
  <p><strong>{text("Library on the phone", "Библиотека на телефоне")}:</strong> {facts(earlier.here)}</p>
  {#if earlier.there.length > 1}<UiSelect label={text("Library in the folder", "Библиотека в папке")} value={String(selected)} disabled={busy} onchange={event => { selected = Number(event.currentTarget.value); }}>{#each earlier.there as item, idx (idx)}<option value={String(idx)} disabled={!item.readable}>{item.folder}{item.readable ? "" : text(" - cannot be read", " - не читается")}</option>{/each}</UiSelect>{/if}
  <p><strong>{text("In the folder", "В папке")}:</strong> {facts(library)}</p>
  <p>{text(`“${library.folder}” has an earlier library${library.own ? "" : ", possibly of another device"}. If you take it, it replaces the library and settings on this phone, and the app starts again. The replaced data stays in the app as a copy. The library files in the folder do not change.`, `В папке «${library.folder}» лежит прежняя библиотека${library.own ? "" : ", возможно с другого устройства"}. Если взять её, она заменит библиотеку и настройки на телефоне, и приложение откроется заново. Заменённые данные останутся в приложении как копия. Файлы библиотеки в папке не изменятся.`)}</p>
  {#if earlier.exchange}<p>{text("With both answers the chosen folder is then used for the exchange between devices.", "При любом ответе выбранная папка затем будет использоваться для обмена между устройствами.")}</p>{/if}
  {#snippet actions()}
    <UiButton label={text("Keep the library of the phone", "Оставить библиотеку телефона")} text={text("Keep the phone's", "Оставить на телефоне")} disabled={busy} onclick={() => reply(null)} />
    <BusyButton busy={busy && answer !== null} label={text("Taking the library from the folder…", "Беру библиотеку из папки…")}><UiButton label={text("Replace with the library from the folder", "Заменить библиотекой из папки")} text={text("Take from folder", "Взять из папки")} disabled={busy} onclick={() => reply(selected)} /></BusyButton>
  {/snippet}
</UiModalDialog>

<style>
  p { margin: 6px 0; font-size: var(--ui-font-normal); line-height: 1.5; }
</style>
