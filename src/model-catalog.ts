/**
 * Speech recognition models for whisper.cpp that the person can download with an explicit press (owner decision of 2026-12-27).
 * Source: https://huggingface.co/ggerganov/whisper.cpp (MIT). Sizes and SHA-256 come from its file list of 2026-12-27; a download is used only when both match.
 * Only multilingual models are listed: the .en models know only English. Three are on view, the others come through search.
 * Audio never leaves the device: only the model file is downloaded.
 */
export type SpeechModel = { file: string; bytes: number; sha256: string };

export const speechModelSource = "https://huggingface.co/ggerganov/whisper.cpp";
export const featuredSpeechModels = ["ggml-base-q5_1.bin", "ggml-small-q5_1.bin", "ggml-large-v3-turbo-q5_0.bin"] as const;
/** Keep this much free space after the download. */
export const modelReserveBytes = 256 * 1024 * 1024;

export const speechModels: readonly SpeechModel[] = [
  { file: "ggml-tiny-q5_1.bin", bytes: 32152673, sha256: "818710568da3ca15689e31a743197b520007872ff9576237bda97bd1b469c3d7" },
  { file: "ggml-tiny-q8_0.bin", bytes: 43537433, sha256: "c2085835d3f50733e2ff6e4b41ae8a2b8d8110461e18821b09a15c40c42d1cca" },
  { file: "ggml-tiny.bin", bytes: 77691713, sha256: "be07e048e1e599ad46341c8d2a135645097a538221678b7acdd1b1919c6e1b21" },
  { file: "ggml-base-q5_1.bin", bytes: 59707625, sha256: "422f1ae452ade6f30a004d7e5c6a43195e4433bc370bf23fac9cc591f01a8898" },
  { file: "ggml-base-q8_0.bin", bytes: 81768585, sha256: "c577b9a86e7e048a0b7eada054f4dd79a56bbfa911fbdacf900ac5b567cbb7d9" },
  { file: "ggml-base.bin", bytes: 147951465, sha256: "60ed5bc3dd14eea856493d334349b405782ddcaf0028d4b5df4088345fba2efe" },
  { file: "ggml-small-q5_1.bin", bytes: 190085487, sha256: "ae85e4a935d7a567bd102fe55afc16bb595bdb618e11b2fc7591bc08120411bb" },
  { file: "ggml-small-q8_0.bin", bytes: 264464607, sha256: "49c8fb02b65e6049d5fa6c04f81f53b867b5ec9540406812c643f177317f779f" },
  { file: "ggml-small.bin", bytes: 487601967, sha256: "1be3a9b2063867b937e64e2ec7483364a79917e157fa98c5d94b5c1fffea987b" },
  { file: "ggml-medium-q5_0.bin", bytes: 539212467, sha256: "19fea4b380c3a618ec4723c3eef2eb785ffba0d0538cf43f8f235e7b3b34220f" },
  { file: "ggml-medium-q8_0.bin", bytes: 823369779, sha256: "42a1ffcbe4167d224232443396968db4d02d4e8e87e213d3ee2e03095dea6502" },
  { file: "ggml-medium.bin", bytes: 1533763059, sha256: "6c14d5adee5f86394037b4e4e8b59f1673b6cee10e3cf0b11bbdbee79c156208" },
  { file: "ggml-large-v3-turbo-q5_0.bin", bytes: 574041195, sha256: "394221709cd5ad1f40c46e6031ca61bce88931e6e088c188294c6d5a55ffa7e2" },
  { file: "ggml-large-v3-turbo-q8_0.bin", bytes: 874188075, sha256: "317eb69c11673c9de1e1f0d459b253999804ec71ac4c23c17ecf5fbe24e259a1" },
  { file: "ggml-large-v3-turbo.bin", bytes: 1624555275, sha256: "1fc70f774d38eb169993ac391eea357ef47c88757ef72ee5943879b7e8e2bc69" },
  { file: "ggml-large-v3-q5_0.bin", bytes: 1081140203, sha256: "d75795ecff3f83b5faa89d1900604ad8c780abd5739fae406de19f23ecd98ad1" },
  { file: "ggml-large-v3.bin", bytes: 3095033483, sha256: "64d182b440b98d5203c4f9bd541544d84c605196c4f7b845dfa11fb23594d1e2" },
  { file: "ggml-large-v2-q5_0.bin", bytes: 1080732091, sha256: "3a214837221e4530dbc1fe8d734f302af393eb30bd0ed046042ebf4baf70f6f2" },
  { file: "ggml-large-v2-q8_0.bin", bytes: 1656129691, sha256: "fef54e6d898246a65c8285bfa83bd1807e27fadf54d5d4e81754c47634737e8c" },
  { file: "ggml-large-v2.bin", bytes: 3094623691, sha256: "9a423fe4d40c82774b6af34115b8b935f34152246eb19e80e376071d3f999487" },
  { file: "ggml-large-v1.bin", bytes: 3094623691, sha256: "7d99f41a10525d0206bddadd86760181fa920438b6b33237e3118ff6c83bb53d" },
];

export function speechModel(file: string) { return speechModels.find(model => model.file === file) ?? null; }
export function speechModelUrl(file: string) {
  if (!speechModel(file)) throw new Error("Choose a model from the list. / Выберите модель из списка.");
  return `${speechModelSource}/resolve/main/${file}`;
}
/** A short name for the list, for example "small q5_1" for ggml-small-q5_1.bin. */
export function speechModelName(file: string) { return file.replace(/^ggml-/, "").replace(/\.bin$/, "").replace(/-(q\d_\d)$/, " $1"); }
/** The three models on view, or the models whose name has every word of the query. */
export function searchSpeechModels(query: string) {
  const words = query.toLowerCase().split(/[\s_-]+/).filter(Boolean);
  if (!words.length) return speechModels.filter(model => (featuredSpeechModels as readonly string[]).includes(model.file));
  return speechModels.filter(model => words.every(word => model.file.toLowerCase().replace(/[_-]/g, " ").includes(word)));
}

/** total is 0 while the size of a link download is unknown; custom marks a model of a link of the person (src/model-url.ts). */
/** retrying: Android waits before an automatic new attempt after a broken connection, until retryAt (epoch ms), and continues from the kept part. */
export type ModelDownload = { file: string; received: number; total: number; phase: "downloading" | "verifying" | "retrying" | "complete" | "cancelled" | "failed"; error: string; custom?: boolean; retryAt?: number };
export function enoughModelSpace(model: SpeechModel, received: number, freeBytes: number) { return freeBytes >= model.bytes - received + modelReserveBytes; }
export const modelErrors = {
  space: "Not enough free space for this model. Free some space or choose a smaller model. / Недостаточно места для этой модели. Освободите место или выберите модель меньше.",
  network: "Cannot download the model. Check the connection and press Download again; the downloaded part is kept. / Не удалось скачать модель. Проверьте соединение и снова нажмите «Скачать»: скачанная часть сохранится.",
  /** The Android text after the automatic attempts (ModelDownloader.NETWORK); tests/model-download.test.ts keeps both equal. */
  connection: "The connection broke while the model downloaded. Press Continue: the downloaded part is kept. / Связь оборвалась во время загрузки модели. Нажмите «Продолжить»: скачанная часть сохранится.",
  checksum: "The downloaded model is damaged. Press Download to get it again. / Скачанная модель повреждена. Нажмите «Скачать», чтобы получить её заново.",
  busy: "Wait for transcription to finish or cancel it before changing the model. / Дождитесь завершения распознавания либо отмените его перед сменой модели.",
  save: "Cannot save the model. Check free space and folder access, then retry. / Не удалось сохранить модель. Проверьте свободное место и доступ к папке, затем повторите.",
} as const;
