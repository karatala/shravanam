/**
 * The message about a cover or subtitle file that the exchange with the library folder left out because of a size limit (2026-12-28): it names the recording and the reason.
 * The interface shows each new one in the status banner (`limitProblem` finds them). `LibraryExchange.java` writes the same text on Android.
 * `file`: the file is larger than 8 MiB, the limit of one file in the folder. `library`: the library with this file would break its limits (`MAX_BYTES` and `MAX_TIMED_TEXT_BYTES` in data/model.ts).
 * `device`: the same on Android, where all subtitles and transcripts can take only `ANDROID_TIMED_TEXT_BYTES`. In each case the file stays in the folder and on the other devices.
 */
export const limitProblemStart = "Skipped in the exchange: ";
export function limitProblem(title: string | null, id: string, reason: "file" | "library" | "device") {
  const cover = id.startsWith("covers/"), name = title ? `"${title}"` : id, nameRu = title ? `«${title}»` : id;
  const what = cover ? `the cover of ${name}` : `the subtitles of ${name}`, whatRu = cover ? `обложка записи ${nameRu}` : `субтитры записи ${nameRu}`;
  if (reason === "file") return `${limitProblemStart}${what} (${id}) is larger than 8 MiB, the limit of one file in the library folder. Make it smaller on the device where it was made. / Пропущено при обмене: ${whatRu} (${id}) больше 8 МиБ, это предел одного файла в папке библиотеки. Уменьшите его на устройстве, где его сделали.`;
  if (reason === "device") return `${limitProblemStart}${what} (${id}) does not fit into the library of this phone: all subtitles and transcripts on a phone can take up to 16 MiB, because a phone has less memory (a computer keeps up to 96 MiB). The file stays in the library folder and on your other devices. Remove texts that you do not need on this phone, then press Sync now. / Пропущено при обмене: ${whatRu} (${id}) не помещается в библиотеку этого телефона: все субтитры и расшифровки на телефоне могут занимать до 16 МиБ, потому что у телефона меньше памяти (компьютер хранит до 96 МиБ). Файл остаётся в папке библиотеки и на других устройствах. Удалите ненужные на телефоне тексты и нажмите «Обменяться сейчас».`;
  return `${limitProblemStart}${what} (${id}) does not fit into the library: all subtitles and transcripts can take up to 96 MiB, the other data up to 16 MiB. Remove texts that you do not need, then press Sync now. / Пропущено при обмене: ${whatRu} (${id}) не помещается в библиотеку: все субтитры и расшифровки могут занимать до 96 МиБ, остальные данные до 16 МиБ. Удалите ненужные тексты и нажмите «Обменяться сейчас».`;
}
export const isLimitProblem = (text: string) => text.startsWith(limitProblemStart);
