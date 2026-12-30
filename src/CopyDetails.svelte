<script lang="ts">
  import { libraryContents } from "./data/library-contents";
  import type { Library } from "./data/model";

  /** What a copy holds, before a restore or an import. `file`: an archive that passed its check; the copy before the last change is a part of the library and has no file. */
  let { library, file, russian }: { library: Library; file?: { bytes: number; version: number }; russian: boolean } = $props();
  const text = (english: string, translation: string) => russian ? translation : english;
  const contents = $derived(libraryContents(library));
  const number = (value: number, digits = 0) => value.toLocaleString(russian ? "ru" : "en", { minimumFractionDigits: digits, maximumFractionDigits: digits });
  const rows = $derived<[string, string][]>([
    ...([[text("Recordings", "Записи"), contents.recordings], [text("Saved positions", "Сохранённые позиции"), contents.listened], [text("Marks and chapters", "Метки и главы"), contents.marks], [text("Notes", "Заметки"), contents.notes], [text("Texts and subtitles", "Тексты и субтитры"), contents.texts], [text("Playlists", "Плейлисты"), contents.playlists], [text("Covers", "Обложки"), contents.covers]] as [string, number][]).filter(([, count]) => count > 0).map(([label, count]): [string, string] => [label, number(count)]),
    ...(file ? [[text("Size", "Размер"), `${number(file.bytes / 1024 / 1024, 1)} ${text("MB", "МБ")}`], [text("Format version", "Версия формата"), String(file.version)], [text("File check", "Проверка файла"), text("No damage", "Повреждений нет")]] as [string, string][] : []),
    [text("Encryption", "Шифрование"), text("No", "Нет")],
    [text("Audio and video files", "Аудио и видео"), text("Not included", "Не входят")],
  ]);
</script>

<dl data-ui-owner="CopyDetails">
  {#each rows as [label, value] (label)}<div><dt>{label}</dt><dd>{value}</dd></div>{/each}
</dl>

<style>
  dl { display: grid; gap: var(--app-space-1); margin: var(--app-space-2) 0; font-size: var(--ui-font-normal); line-height: 1.45; }
  div { display: flex; justify-content: space-between; gap: var(--app-space-3); }
  dt { color: var(--karatala-color-muted); }
  dd { margin: 0; text-align: right; color: var(--karatala-color-text); }
</style>
