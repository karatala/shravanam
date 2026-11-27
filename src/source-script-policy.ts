function metadataValues(source: string, pattern: RegExp) { const values: string[] = []; let match: RegExpExecArray | null; while ((match = pattern.exec(source))) values.push(match[1]); return values; }
export type SourceScriptMetadata = { identity: string; name: string; matches: string[]; excludes: string[]; runAt: string; source: string; enabled: boolean };
function utf8Bytes(value: string) { let length = 0; for (let idx = 0; idx < value.length; idx++) { const code = value.charCodeAt(idx); if (code < 128) length++; else if (code < 2048) length += 2; else if (code >= 0xd800 && code <= 0xdbff && value.charCodeAt(idx + 1) >= 0xdc00 && value.charCodeAt(idx + 1) <= 0xdfff) { length += 4; idx++; } else length += 3; } return length; }
function validSitePattern(value: string) {
  const match = /^(?:https|\*):\/\/(\*|(?:\*\.)?[a-z\d](?:[a-z\d.-]*[a-z\d])?)\/[^\s]*$/i.exec(value);
  if (!match) return false;
  const host = match[1].replace(/^\*\./, "");
  return host === "*" || host.length <= 253 && host.split(".").every(label => label.length <= 63 && /^[a-z\d](?:[a-z\d-]*[a-z\d])?$/i.test(label));
}

function runSourceScript(script: Omit<SourceScriptMetadata, "identity"> & { id: string }, execute: () => void) {
  if (window.top !== window.self) return;
  const escape = (value: string) => value.split("*").map(part => part.replace(/[|\\{}()[\]^$+?.]/g, "\\$&")).join(".*");
  const matches = (patterns: string[]) => patterns.some(pattern => {
      const parts = /^(?:https|\*):\/\/([^/]+)(\/.*)$/i.exec(pattern)!;
      const hostname = parts[1].toLowerCase();
      const host = hostname === "*" || (hostname.startsWith("*.") ? location.hostname === hostname.slice(2) || location.hostname.endsWith(hostname.slice(1)) : location.hostname === hostname);
      return location.protocol === "https:" && host && new RegExp("^" + escape(parts[2]) + "$").test(location.pathname + location.search);
  });
  if (!matches(script.matches) || matches(script.excludes)) return;
  const run = () => { try { execute(); } catch { console.error("Shravanam site script failed: " + script.id); } };
  const ready = () => script.runAt === "document-idle" ? setTimeout(run, 0) : run();
  if (script.runAt === "document-start") run();
  else if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", ready, { once: true });
  else ready();
}

export function parseSourceScriptMetadata(source: string, filename: string, checkSyntax = true) {
  if (typeof source !== "string" || utf8Bytes(source) > 128 * 1024 || source.includes("\0")) throw new Error(`Cannot import «${filename}». Use a UTF-8 .js file under 128 KiB. / Не удалось импортировать «${filename}». Выберите UTF-8 файл .js размером до 128 КиБ.`);
  const metadata = source.match(/\/\/\s*==UserScript==([\s\S]*?)\/\/\s*==\/UserScript==/);
  const matches = metadataValues(metadata?.[1] ?? "", /^\s*\/\/\s*@match\s+(\S+)\s*$/gm);
  const excludes = metadataValues(metadata?.[1] ?? "", /^\s*\/\/\s*@exclude(?:-match)?\s+(\S+)\s*$/gm);
  if (!metadata || !matches.length || matches.length + excludes.length > 32 || [...matches, ...excludes].some(pattern => !validSitePattern(pattern))) throw new Error(`Cannot import «${filename}». Use HTTPS site rules, for example // @match https://www.youtube.com/*, inside a ==UserScript== header. / Не удалось импортировать «${filename}». Укажите HTTPS-правила сайтов, например // @match https://www.youtube.com/*, в заголовке ==UserScript==.`);
  const runAt = metadata[1].match(/^\s*\/\/\s*@run-at\s+(\S+)/m)?.[1] ?? "document-end";
  if (!["document-start", "document-end", "document-idle"].includes(runAt)) throw new Error("Use @run-at document-start, document-end or document-idle. / Используйте @run-at document-start, document-end или document-idle.");
  if (/^\s*\/\/\s*@(?:require|resource)\s/m.test(metadata[1]) || metadataValues(metadata[1], /^\s*\/\/\s*@grant\s+(\S+)/gm).some(value => value !== "none")) throw new Error(`Cannot import «${filename}»: GM APIs and remote dependencies are not supported. Use @grant none and place the required code in the .js file. / Не удалось импортировать «${filename}»: API GM и внешние зависимости пока не поддерживаются. Используйте @grant none и поместите нужный код в сам файл .js.`);
  try { if (checkSyntax) new Function(source); }
  catch { throw new Error(`Cannot import «${filename}»: JavaScript syntax is invalid. Fix the .js file and import it again. / Не удалось импортировать «${filename}»: ошибка синтаксиса JavaScript. Исправьте файл .js и импортируйте снова.`); }
  const name = metadata[1].match(/^\s*\/\/\s*@name\s+(.+)$/m)?.[1]?.trim().slice(0, 160) || filename.slice(0, 160);
  const namespace = metadata[1].match(/^\s*\/\/\s*@namespace\s+(.+)$/m)?.[1]?.trim() ?? "";
  return { identity: `${namespace}\0${name}`, name, matches, excludes, runAt, source, enabled: true };
}


export function sourceScriptPreload(scripts: (Omit<SourceScriptMetadata, "identity"> & { id: string })[]) { return scripts.filter(script => script.enabled).map(({ source, ...metadata }) => `(${runSourceScript.toString()})(${JSON.stringify(metadata)}, () => {\n${source}\n});`).join("\n"); }

// WebKit origin rules use *.host for subdomains only; userscript matches include its apex too.
export function sourceScriptOrigins(scripts: { enabled: boolean; matches: string[] }[]) {
  const origins: string[] = [];
  const add = (value: string) => { if (!origins.includes(value)) origins.push(value); };
  for (const script of scripts.filter(script => script.enabled)) for (const pattern of script.matches) {
    const host = /^(?:https|\*):\/\/([^/]+)\//i.exec(pattern)![1].toLowerCase();
    if (host === "*") add("*");
    else { add(`https://${host}`); if (host.startsWith("*.")) add(`https://${host.slice(2)}`); }
  }
  return origins;
}
