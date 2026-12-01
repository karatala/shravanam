<script lang="ts">
  import ErrorNotice from "./ErrorNotice.svelte";
  import RecordingCover from "./RecordingCover.svelte";
  import { iconPaths } from "./icon-paths";
  import ModalDialog from "@karatala/ui-rachana/ModalDialog.svelte";
  import TextEditor from "./TextEditor.svelte";
  import UiCheckboxButton from "@karatala/ui-rachana/UiCheckboxButton.svelte";
  import UiSelect from "@karatala/ui-rachana/UiSelect.svelte";
  import { Capacitor } from "@capacitor/core";
  import { androidData } from "./android-data";
  import { exportSelected, selectionFormats, type SelectedExport, type SelectionFormat } from "./selected-export";
  import { recordingShare } from "./recording-share";
  import UiButton from "@karatala/ui-rachana/UiButton.svelte";
  import UiSwipeAction from "@karatala/ui-rachana/UiSwipeAction.svelte";
  import Icon from "./Icon.svelte";
  import SegmentedControl from "./SegmentedControl.svelte";
  import SegmentedFilter from "./SegmentedFilter.svelte";
  import type { Library } from "./data/model";
  import { formatTime } from "./playback";
  import { highlightedExcerpt, savedItemGroups, savedKinds, savedResourceCounts, type SavedKind, type SavedGroup } from "./saved-items";
  import type { PlaybackState } from "./playback";
  import { playbackCardAction } from "./playback-target";

  let { library, currentMediaId, onopen, onread, onedit, ontrash, playback, query = $bindable(""), view = $bindable("compact"), russian }: { library: Library; currentMediaId: string | null; onopen: (mediaId: string, time?: number) => void | Promise<void>; onread?: (mediaId: string, recordId?: string) => void | Promise<void>; onedit?: (mediaId: string) => void | Promise<void>; ontrash?: (mediaId: string) => void | Promise<void>; playback?: PlaybackState; query?: string; view?: "compact" | "covers"; russian: boolean } = $props();
  const text = (english: string, translation: string) => russian ? translation : english;
  let shareDraft = $state<{ title: string; text: string } | null>(null);
  let selected = $state<SavedKind[]>([...savedKinds]);
  let itemLimits = $state<Record<string, number>>({});
  let groupLimit = $state(40);
  let busy = $state("");
  let failure = $state("");
  let failedTrashId = $state("");
  let selecting = $state(false), toolbarWidth = $state(0);
  const filterSize = $derived(toolbarWidth > 0 ? Math.max(20, Math.min(26, Math.floor((toolbarWidth - 16) / 8))) : 26);
  let selectedIds = $state<string[]>([]);
  let exportDraft = $state.raw<{ library: Library; ids: string[]; format: SelectionFormat; file: SelectedExport } | null>(null);
  const exportIds = $derived(selectedIds.filter(id => library.records.some(record => record.id === id)));
  const labels = $derived({ bookmark: text("Bookmarks", "Закладки"), note: text("Notes", "Заметки"), description: text("Descriptions", "Описания"), subtitle: text("Subtitles", "Субтитры"), comment: text("Comments", "Комментарии"), chapter: text("Chapters", "Главы") });
  const icons = { bookmark: "bookmark", note: "note", description: "description", subtitle: "subtitles", comment: "comment", chapter: "chapter" } as const;
  const groups = $derived(savedItemGroups(library, selected, query));
  const itemCount = $derived(groups.reduce((total, group) => total + Object.values(savedResourceCounts(group.items)).reduce((count, amount) => count + amount, 0), 0));
  const visibleItems = (mediaId: string) => itemLimits[mediaId] ?? (query.trim() || selecting ? 20 : 2);
  const matchedItems = (group: SavedGroup) => selecting ? group.items : group.items.filter(item => item.matches?.length);
  const trashRetry = $derived.by(() => { const target = failedTrashId; return target ? { label: text("Retry", "Повторить"), run: () => trash(target, true) } : undefined; });
  let previousQuery = "";
  $effect(() => { if (query !== previousQuery) { previousQuery = query; itemLimits = {}; groupLimit = 40; } });

  async function action(id: string, operation: () => void | Promise<void>) {
    if (busy) return;
    busy = id; failure = ""; failedTrashId = "";
    try { await operation(); }
    catch (error) { failure = error instanceof Error && error.message.includes(" / ") ? error.message.split(" / ")[russian ? 1 : 0] : id === "export" ? text("Cannot save or copy the export. Check free space and file access, or copy the preview text manually. Text-file saving on Android requires the updated APK.", "Не удалось сохранить или скопировать экспорт. Проверьте свободное место и доступ к файлам либо скопируйте текст предпросмотра вручную. Для сохранения текстовых файлов на Android нужен обновлённый APK.") : text("Cannot open this recording. Open its file or link in the player, then try again.", "Не удалось открыть запись. Откройте её файл или ссылку в плеере и повторите попытку."); }
    finally { busy = ""; }
  }
  async function trash(mediaId: string, retry = false) {
    if (busy || !ontrash) return;
    busy = mediaId; failure = "";
    try { await ontrash(mediaId); failedTrashId = ""; }
    catch (error) { failedTrashId = mediaId; failure = text("Cannot move this recording to Trash.", "Не удалось переместить запись в корзину."); if (retry) throw error; }
    finally { busy = ""; }
  }
  async function share(mediaId: string) {
    const data = recordingShare(library, mediaId);
    if (navigator.share) {
      try { await navigator.share(data); return; }
      catch (error) { if (error instanceof Error && error.name === "AbortError") return; }
    }
    shareDraft = data;
  }
  async function copyShare() {
    failedTrashId = ""; failure = "";
    try { await navigator.clipboard.writeText(shareDraft!.text); shareDraft = null; }
    catch { failure = text("Cannot copy. Select the text and copy it manually.", "Не удалось скопировать. Выделите текст и скопируйте вручную."); }
  }
  const read = (mediaId: string, recordId?: string) => onread ? onread(mediaId, recordId) : onopen(mediaId);
  async function prepareExport() {
    const snapshot = $state.snapshot(library);
    const ids = [...exportIds];
    exportDraft = { library: snapshot, ids, format: "json", file: await exportSelected(snapshot, ids, "json") };
  }
  async function exportFormat(format: SelectionFormat) {
    const draft = exportDraft;
    if (!draft) return;
    const file = await exportSelected(draft.library, draft.ids, format);
    if (exportDraft === draft) exportDraft = { ...draft, format, file };
  }
  async function saveExport() {
    const file = exportDraft!.file;
    if (Capacitor.getPlatform() === "android") {
      if (file.mime === "application/json") await androidData.saveArchive({ archive: file.text, filename: file.filename });
      else await androidData.saveDocument({ text: file.text, filename: file.filename, mime: file.mime as "text/markdown" | "text/vtt" | "application/x-subrip" });
      return;
    }
    const url = URL.createObjectURL(new Blob([file.text], { type: file.mime }));
    const anchor = document.createElement("a"); anchor.href = url; anchor.download = file.filename;
    document.body.append(anchor); anchor.click(); anchor.remove(); setTimeout(() => URL.revokeObjectURL(url), 60000);
  }
</script>

<section data-ui-owner="SavedItems" class="saved-items" aria-label={text("Saved materials", "Сохранённые материалы")}>
  <div class="saved-toolbar" bind:clientWidth={toolbarWidth}>
    <UiButton size={filterSize} variant="icon" label={text("Select materials", "Выбрать материалы")} path={iconPaths.check} active={selecting} onclick={() => { selecting = !selecting; if (!selecting) selectedIds = []; }} />
    <SegmentedFilter size={filterSize} label={text("Material types", "Виды материалов")} value={selected} options={savedKinds.map(kind => ({ value: kind, label: labels[kind], icon: icons[kind] }))} allLabel={text("All", "Все")} iconOnly onchange={value => { selected = value; }} />
    <span class="count">{groups.length} {text("recordings", "записей")} · {itemCount}</span>
    <SegmentedControl label={text("Library layout", "Вид библиотеки")} value={view} iconOnly options={[{ value: "compact", label: text("Compact list", "Компактный список"), icon: "list" }, { value: "covers", label: text("Large covers", "Крупные обложки"), icon: "dashboard" }]} onchange={next => view = next} />
    {#if selecting}<UiButton label={text(`Export selected · ${exportIds.length}`, `Экспорт выбранного · ${exportIds.length}`)} text={String(exportIds.length)} path={iconPaths.download} disabled={!exportIds.length || !!busy} onclick={() => action("export", prepareExport)} />{/if}
  </div>
  {#if failure}<ErrorNotice message={failure} action={trashRetry} />{/if}
  {#if !groups.length}
    <p class="empty">{query || selected.length !== savedKinds.length ? text("No matching materials", "Подходящих материалов нет") : text("Saved bookmarks, notes and texts will appear here", "Здесь будут сохранённые закладки, заметки и тексты")}</p>
  {:else}
    <div class="saved-groups" class:covers={view === "covers"}>
      {#each groups.slice(0, groupLimit) as group (group.mediaId)}
        {@const counts = savedResourceCounts(group.items)}
        {@const matches = matchedItems(group)}
        {@const playing = playbackCardAction(playback, { mediaId: group.mediaId }, library) === "pause"}
        <UiSwipeAction label={group.title || text("Recording", "Запись")} removeLabel={text("Move to Trash", "В корзину")} path={iconPaths.delete} disabled={!ontrash || !!busy} onremove={() => trash(group.mediaId)}>
        <article class:current={group.mediaId === currentMediaId}>
          <div class="group-heading">
            <div class="card-cover"><RecordingCover src={group.cover} video={group.video} /><div class="cover-play"><UiButton label={playing ? text("Pause recording", "Приостановить запись") : text("Play recording", "Слушать запись")} variant="icon" shape="circle" tone="primary" size={36} iconSize={24} path={playing ? iconPaths.pause : iconPaths.play} disabled={!!busy} onclick={() => action(group.mediaId, () => onopen(group.mediaId))} /></div></div>
            <div class="card-resources">
              {#each savedKinds.filter(kind => counts[kind]) as kind (kind)}<UiButton label={`${labels[kind]} · ${counts[kind]}`} path={iconPaths[icons[kind]]} text={String(counts[kind])} disabled={!!busy} onclick={() => action(group.mediaId, () => read(group.mediaId, group.items.find(item => item.kind === kind && !item.automaticDescription)?.id))} />{/each}
            </div>
            <h3 class="recording-name">{#each highlightedExcerpt(group.title || text("Untitled recording", "Запись без названия"), query) as part}{#if part.matched}<mark>{part.text}</mark>{:else}{part.text}{/if}{/each}</h3>
            <div class="card-actions">
            <UiButton label={text("Edit recording", "Редактировать запись")} variant="icon" path={iconPaths.edit} disabled={!!busy} onclick={() => action(group.mediaId, () => onedit ? onedit(group.mediaId) : read(group.mediaId))} />
            <UiButton label={text("Share texts and links", "Поделиться текстами и ссылками")} variant="icon" path={iconPaths.share} disabled={!!busy} onclick={() => action(group.mediaId, () => share(group.mediaId))} /></div>
          </div>
          {#if group.listenedSeconds >= 60}<div class="listened">{text("Listened about", "Прослушано около")} {Math.max(1, Math.round(group.listenedSeconds / 60))} {text("min", "мин")}</div>{/if}
          {#if matches.length && (query.trim() || selecting)}
          <div class="material-list">
            {#each matches.slice(0, visibleItems(group.mediaId)) as item (item.id)}
              <div class="material-row">
                {#if selecting}<UiCheckboxButton compact label={text(`Select ${item.preview || labels[item.kind]}`, `Выбрать ${item.preview || labels[item.kind]}`)} text="" checked={selectedIds.includes(item.id)} onchange={checked => { selectedIds = checked ? [...selectedIds, item.id] : selectedIds.filter(id => id !== item.id); }} />{/if}
                <Icon name={icons[item.kind]} size={17} />
                <div class="material-copy">{#if item.language}<span class="kind">{item.language}</span>{/if}
                  {#each item.matches?.length ? item.matches : [{preview:item.preview,time:item.time}] as match}<div class="match">{#if match.time !== undefined}<UiButton label={text(`Play from ${formatTime(match.time)}`, `Слушать с ${formatTime(match.time)}`)} text={formatTime(match.time)} path={iconPaths.play} disabled={!!busy} onclick={() => action(item.id, () => onopen(group.mediaId, match.time))} />{/if}<span class="preview">{#each highlightedExcerpt(match.preview || text("Untitled", "Без названия"), query) as part}{#if part.matched}<mark>{part.text}</mark>{:else}{part.text}{/if}{/each}</span></div>{/each}
                </div>
                <UiButton label={text("Read material", "Читать материал")} path={iconPaths.eye} variant="icon" disabled={!!busy} onclick={() => action(item.id, () => read(group.mediaId, item.id))} />
              </div>
            {/each}
          </div>
          {#if matches.length > visibleItems(group.mediaId)}<UiButton label={text("Show more materials", "Показать ещё материалы")} text={text(`More · ${matches.length - visibleItems(group.mediaId)}`, `Ещё · ${matches.length - visibleItems(group.mediaId)}`)} class="more" onclick={() => { itemLimits = { ...itemLimits, [group.mediaId]: visibleItems(group.mediaId) + 20 }; }} />{/if}
          {/if}
        </article>
        </UiSwipeAction>
      {/each}
    </div>
    {#if groups.length > groupLimit}<UiButton label={text("Show more recordings", "Показать ещё записи")} text={text(`More recordings · ${groups.length - groupLimit}`, `Ещё записи · ${groups.length - groupLimit}`)} onclick={() => { groupLimit += 40; }} />{/if}
  {/if}
</section>
{#if shareDraft}<ModalDialog title={text("Share texts and links", "Поделиться текстами и ссылками")} layoutKey="share-recording" onclose={() => shareDraft = null}><ErrorNotice message={failure} /><TextEditor label={text("Texts and links", "Тексты и ссылки")} value={shareDraft.text} readOnly rows={16} />{#snippet actions()}<UiButton label={text("Copy", "Копировать")} text={text("Copy", "Копировать")} path={iconPaths.copy} onclick={copyShare} />{/snippet}</ModalDialog>{/if}
{#if exportDraft}<ModalDialog title={text("Export selected materials", "Экспорт выбранных материалов")} layoutKey="export-materials" onclose={() => exportDraft = null}><ErrorNotice message={failure} /><UiSelect label={text("Export format", "Формат экспорта")} value={exportDraft.format} onchange={event => action("export", () => exportFormat(event.currentTarget.value as SelectionFormat))}>{#each selectionFormats(exportDraft.library, exportDraft.ids) as format}<option value={format}>{format === "json" ? text("Portable archive · no media", "Архив данных · без медиа") : format.toUpperCase()}</option>{/each}</UiSelect><TextEditor label={text("Export preview", "Предпросмотр экспорта")} value={exportDraft.file.text} readOnly rows={12} />{#snippet actions()}<UiButton label={text("Copy export", "Копировать экспорт")} text={text("Copy", "Копировать")} path={iconPaths.copy} onclick={() => action("export", () => navigator.clipboard.writeText(exportDraft!.file.text))} /><UiButton label={text("Save export", "Сохранить экспорт")} text={text("Save", "Сохранить")} path={iconPaths.download} disabled={!!busy} onclick={() => action("export", saveExport)} />{/snippet}</ModalDialog>{/if}

<style>
  .saved-items { display: grid; gap: 8px; }
  .saved-toolbar { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; }
  .count, .listened { font-size: 10px; color: var(--ui-text-muted); }
  .count { margin-inline-start: auto; }
  .saved-groups { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 320px), 1fr)); gap: 8px; align-items: start; }
  article { min-width: 0; padding: 8px; border-radius: 6px; background: var(--ui-subtle-surface); }
  article.current { background: var(--ui-subtle-surface); }

  .group-heading { display: grid; grid-template-columns: 120px minmax(0, 1fr); align-items: start; gap: 6px 8px; }
  .card-cover { grid-row: 1 / 3; position: relative; min-width: 0; }
  .card-cover :global(.recording-cover) { width: 100%; aspect-ratio: 16 / 9; }
  .cover-play { position: absolute; inset: 0; display: grid; place-items: center; }
  .card-resources { display: flex; flex-wrap: wrap; align-items: start; gap: 4px; grid-column: 2; }
  .card-actions { display: flex; gap: 4px; grid-column: 2; }
  .recording-name { grid-column: 1 / -1; grid-row: 3; }
  .recording-name { flex: 1; min-width: 0; margin: 0; overflow-wrap: anywhere; font-size: 13px; font-weight: 600; text-align: left; }
  .listened { margin-top: 5px; }
  .material-list { display: grid; gap: 6px; margin-top: 8px; }
  .material-row { display: flex; align-items: start; gap: 5px; min-width: 0; color: var(--ui-text-muted); }
  .material-copy { flex: 1; min-width: 0; text-align: left; }
  .match { display: flex; align-items: start; gap: 5px; min-width: 0; }
  .match + .match { margin-top: 4px; }
  .kind { color: var(--ui-text-muted); font-size: 10px; }
  .preview { overflow-wrap: anywhere; font-size: 11px; line-height: 1.45; }
  mark { color: var(--ui-text-bright); background: color-mix(in srgb, var(--ui-accent) 32%, transparent); }
  .covers .group-heading { grid-template-columns: minmax(0, 1fr) auto; }
  .covers .card-cover { grid-column: 1 / -1; grid-row: 1; }
  .covers .recording-name { grid-row: 2; }
  .covers .card-resources { grid-column: 1; grid-row: 3; }
  .covers .card-actions { grid-column: 2; grid-row: 3; }
  :global([data-ui-owner="SavedItems"]) :global(.more) { margin-top: 4px; }
  .empty { padding: 16px 4px; color: var(--ui-text-muted); }
  @media (max-width: 540px) {
    .saved-items { gap: 5px; }
    .saved-toolbar { gap: 4px; }
    article { padding: 6px; }
    .group-heading { grid-template-columns: 96px minmax(0, 1fr); gap: 4px 6px; }
    .card-actions { justify-self: end; }
    .material-list { gap: 4px; margin-top: 5px; }
  }
</style>
