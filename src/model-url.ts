import { localHost } from "./sites/local-address";

/**
 * A whisper.cpp model that the person downloads from their own link (owner request of 2026-12-27). Only the computer keeps several of them, in `models/custom`.
 * Only https addresses that are not on this device or the local network; every redirect is checked again by the host. Tokens and cookies are never sent.
 */
export const modelUrlLimits = { maxBytes: 4 * 1024 ** 3, maxFiles: 50, urlLength: 2048 } as const;

export type ModelLink = { kind: "file"; url: string; file: string } | { kind: "folder"; api: string; base: string };
export type ModelUrlFile = { file: string; url: string; bytes: number | null; sha256: string | null };
export type ModelUrlProbe = { files: ModelUrlFile[] };
export type CustomModel = { file: string; bytes: number };

export const modelUrlErrors = {
  address: "Paste an https link of a whisper.cpp model file (.bin), for example https://huggingface.co/ggerganov/whisper.cpp/blob/main/ggml-base.bin. / Вставьте https-ссылку на файл модели whisper.cpp (.bin), например https://huggingface.co/ggerganov/whisper.cpp/blob/main/ggml-base.bin.",
  local: "This link points to this device or the local network. Use a public https link of the model file. / Эта ссылка ведёт на это устройство или в локальную сеть. Используйте открытую https-ссылку на файл модели.",
  none: "No .bin model files at this link. Open the folder of the model and paste the link of one .bin file. / По этой ссылке нет файлов моделей .bin. Откройте папку модели и вставьте ссылку на один файл .bin.",
  large: "This file is larger than 4 GB. Choose a smaller model file. / Этот файл больше 4 ГБ. Выберите файл модели меньше.",
  html: "The link gives a web page, not a model file. On Hugging Face open the file and paste its link, or use Download on its page. / По ссылке открывается веб-страница, а не файл модели. На Hugging Face откройте файл и вставьте его ссылку или ссылку кнопки скачивания.",
  gguf: "This is a GGUF file of another program. whisper.cpp needs a ggml .bin model, for example ggml-base.bin. / Это файл GGUF другой программы. whisper.cpp нужна модель ggml .bin, например ggml-base.bin.",
  archive: "This is an archive. Unpack it and use the .bin model file inside, or paste the link of that file. / Это архив. Распакуйте его и используйте файл модели .bin внутри или вставьте ссылку на этот файл.",
  format: "This file is not a whisper.cpp model. Use a ggml .bin model, for example ggml-base.bin. / Этот файл не модель whisper.cpp. Используйте модель ggml .bin, например ggml-base.bin.",
  trial: "whisper.cpp cannot open this model. Use a ggml .bin model of whisper.cpp, for example ggml-base.bin. / whisper.cpp не может открыть эту модель. Используйте модель ggml .bin для whisper.cpp, например ggml-base.bin.",
  redirect: "The server sent the download to an address that is not allowed (not https, or on the local network). Use another link. / Сервер перенаправил загрузку на запрещённый адрес (не https или в локальной сети). Используйте другую ссылку.",
  changed: "The file at this link changed during the download. Press Download again to start from the beginning. / Файл по ссылке изменился во время загрузки. Нажмите «Скачать» снова, чтобы начать сначала.",
} as const;

/** A file name that is safe in the models folder: letters, digits, dot, dash and underscore, ending with .bin. */
export function safeModelFile(name: string) {
  const base = (name.split(/[\\/]/).pop() ?? "").replace(/\.bin$/i, "").replace(/[^A-Za-z0-9._-]+/g, "-").replace(/^[.-]+|[.-]+$/g, "").slice(0, 96);
  return base ? `${base}.bin` : "";
}

/** True when value looks like a link, so the model search shows the link download in place of the catalog. */
export function looksLikeModelUrl(value: string) { return /^\s*https?:\/\//i.test(value); }

/**
 * Reads a pasted link. A Hugging Face file page (/blob/) becomes its direct address (/resolve/); a Hugging Face repository or folder gives the address
 * of its public file list. Any other https address of a .bin file is used as it is. Throws an error text of modelUrlErrors.
 */
export function parseModelLink(input: string): ModelLink {
  const value = input.trim();
  let url: URL;
  try { url = new URL(value); } catch { throw new Error(modelUrlErrors.address); }
  if (value.length > modelUrlLimits.urlLength || url.protocol !== "https:" || url.username || url.password || (url.port && url.port !== "443")) throw new Error(modelUrlErrors.address);
  if (localHost(url.hostname)) throw new Error(modelUrlErrors.local);
  url.hash = "";
  if (url.hostname === "huggingface.co" || url.hostname === "www.huggingface.co") {
    const parts = url.pathname.split("/").filter(Boolean).map(part => decodeURIComponent(part));
    if (parts.length < 2 || ["api", "datasets", "spaces", "docs", "models"].includes(parts[0])) throw new Error(modelUrlErrors.address);
    const [owner, repo, action, revision = "main", ...rest] = parts;
    const path = rest.join("/");
    if ((action === "blob" || action === "resolve") && /\.bin$/i.test(path)) return { kind: "file", url: `https://huggingface.co/${[owner, repo, "resolve", revision, ...rest].map(encodeURIComponent).join("/")}`, file: safeModelFile(path) };
    if (action === undefined || action === "tree") {
      const encoded = [owner, repo].map(encodeURIComponent).join("/");
      return { kind: "folder", api: `https://huggingface.co/api/models/${encoded}/tree/${encodeURIComponent(revision)}${path ? `/${rest.map(encodeURIComponent).join("/")}` : ""}`, base: `https://huggingface.co/${encoded}/resolve/${encodeURIComponent(revision)}/` };
    }
    throw new Error(modelUrlErrors.address);
  }
  const file = safeModelFile(decodeURIComponent(url.pathname));
  if (!file || !/\.bin$/i.test(url.pathname)) throw new Error(modelUrlErrors.address);
  return { kind: "file", url: url.href, file };
}

/** The .bin files of a Hugging Face file list (its public API answer), with their size and SHA-256 when the list has them. */
export function folderModelFiles(listing: unknown, base: string): ModelUrlFile[] {
  if (!Array.isArray(listing)) return [];
  const files: ModelUrlFile[] = [];
  for (const entry of listing) {
    if (!entry || typeof entry !== "object") continue;
    const item = entry as { type?: unknown; path?: unknown; size?: unknown; lfs?: { oid?: unknown; size?: unknown } };
    if (item.type !== "file" || typeof item.path !== "string" || !/\.bin$/i.test(item.path)) continue;
    const size = Number(item.lfs?.size ?? item.size);
    const sha = typeof item.lfs?.oid === "string" && /^[a-f0-9]{64}$/.test(item.lfs.oid) ? item.lfs.oid : null;
    files.push({ file: safeModelFile(item.path), url: base + item.path.split("/").map(encodeURIComponent).join("/"), bytes: Number.isSafeInteger(size) && size > 0 ? size : null, sha256: sha });
    if (files.length >= modelUrlLimits.maxFiles) break;
  }
  return files.filter(item => item.file);
}

/** Facts of a file from its response headers: Hugging Face gives the size and SHA-256 of large files in x-linked-size and x-linked-etag. */
export function headerModelFacts(headers: { get(name: string): string | null }) {
  const linkedSize = Number(headers.get("x-linked-size"));
  const range = /\/(\d+)$/.exec(headers.get("content-range") ?? "")?.[1];
  const length = Number(range ?? headers.get("content-length"));
  const bytes = Number.isSafeInteger(linkedSize) && linkedSize > 0 ? linkedSize : Number.isSafeInteger(length) && length > 0 && (range || !headers.get("content-encoding")) ? length : null;
  const etag = (headers.get("x-linked-etag") ?? "").replace(/^W\//, "").replace(/"/g, "");
  return { bytes, sha256: /^[a-f0-9]{64}$/.test(etag) ? etag : null };
}

/**
 * Checks the first bytes of a download before the rest arrives. whisper.cpp models start with the number 0x67676d6c ("ggml") in little-endian order.
 * Returns null for a whisper.cpp model, or the error text for a web page, a GGUF file, an archive or an unknown file.
 */
export function modelSignatureError(head: Uint8Array) {
  if (head.length < 4) return modelUrlErrors.format;
  const text = String.fromCharCode(...head.subarray(0, 4));
  if (text === "lmgg") return null;
  if (text === "GGUF") return modelUrlErrors.gguf;
  if (text.startsWith("PK") || (head[0] === 0x1f && head[1] === 0x8b) || text === "7z\xbc\xaf" || text === "Rar!") return modelUrlErrors.archive;
  const start = String.fromCharCode(...head.subarray(0, Math.min(head.length, 64))).trimStart().toLowerCase();
  if (start.startsWith("<") || start.startsWith("{")) return modelUrlErrors.html;
  return modelUrlErrors.format;
}
