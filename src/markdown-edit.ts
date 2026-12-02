export type MarkdownAction = "bold" | "italic" | "heading" | "list" | "link" | "code" | "highlight" | "strike" | "case";
export type MarkdownEdit = { start: number; end: number; text: string; selectionStart: number; selectionEnd: number };

/** A plain-text edit with selection offsets in the resulting document. */
export function markdownEdit(text: string, selection: { start: number; end: number }, action: MarkdownAction): MarkdownEdit {
  const clamp = (offset: number) => Math.max(0, Math.min(text.length, Number.isFinite(offset) ? Math.trunc(offset) : 0));
  const start = Math.min(clamp(selection.start), clamp(selection.end)), end = Math.max(clamp(selection.start), clamp(selection.end));
  const selected = text.slice(start, end);
  if (action === "case") {
    const upper = selected.toUpperCase();
    const replacement = selected === upper ? selected.toLowerCase() : upper;
    return { start, end, text: replacement, selectionStart: start, selectionEnd: start + replacement.length };
  }
  if (action === "heading" || action === "list") {
    const lineStart = start === 0 ? 0 : Math.max(text.lastIndexOf("\n", start - 1), text.lastIndexOf("\r", start - 1)) + 1;
    let lineEndFrom = end > start && /[\r\n]/.test(text[end - 1]) ? end - 1 : end;
    if (text[lineEndFrom] === "\n" && text[lineEndFrom - 1] === "\r") lineEndFrom--;
    const nextBreak = text.slice(lineEndFrom).search(/[\r\n]/), lineEnd = nextBreak < 0 ? text.length : lineEndFrom + nextBreak;
    const prefix = action === "heading" ? "## " : "- ", body = text.slice(lineStart, lineEnd);
    if (!body) {
      const placeholder = action === "heading" ? "Heading" : "Item";
      return { start: lineStart, end: lineEnd, text: prefix + placeholder, selectionStart: lineStart + prefix.length, selectionEnd: lineStart + prefix.length + placeholder.length };
    }
    const parts = body.split(/(\r\n|\n|\r)/), lines = parts.filter((part, idx) => idx % 2 === 0 && part.length > 0);
    const remove = lines.length > 0 && lines.every(line => line.startsWith(prefix));
    let originalOffset = lineStart, resultOffset = lineStart;
    const offsets = [start, end], mapped = [start, end];
    const replacement = parts.map((part, idx) => {
      if (idx % 2 !== 0) { originalOffset += part.length; resultOffset += part.length; return part; }
      const added = !part ? 0 : remove ? -prefix.length : prefix.length;
      for (let selectedIdx = 0; selectedIdx < offsets.length; selectedIdx++) {
        if (offsets[selectedIdx] >= originalOffset && offsets[selectedIdx] <= originalOffset + part.length) mapped[selectedIdx] = resultOffset + Math.max(0, offsets[selectedIdx] - originalOffset + added);
      }
      originalOffset += part.length; resultOffset += part.length + added;
      return !part ? part : remove ? part.slice(prefix.length) : prefix + part;
    }).join("");
    for (let selectedIdx = 0; selectedIdx < offsets.length; selectedIdx++) if (offsets[selectedIdx] > lineEnd) mapped[selectedIdx] = offsets[selectedIdx] + replacement.length - body.length;
    return { start: lineStart, end: lineEnd, text: replacement, selectionStart: mapped[0], selectionEnd: mapped[1] };
  }
  const content = selected || "text";
  if (action === "link") {
    const prefix = `[${content}](`, url = "https://";
    return { start, end, text: prefix + url + ")", selectionStart: start + prefix.length, selectionEnd: start + prefix.length + url.length };
  }
  let longestTicks = 0;
  if (action === "code") for (const match of content.matchAll(/`+/g)) longestTicks = Math.max(longestTicks, match[0].length);
  const marker = action === "bold" ? "**" : action === "italic" ? "_" : action === "highlight" ? "==" : action === "strike" ? "~~" : "`".repeat(longestTicks + 1);
  if ((action === "highlight" || action === "strike") && selected && start >= marker.length && text.slice(start - marker.length, start) === marker && text.startsWith(marker, end)) {
    return { start: start - marker.length, end: end + marker.length, text: selected, selectionStart: start - marker.length, selectionEnd: end - marker.length };
  }
  const padding = action === "code" && (content.startsWith("`") || content.endsWith("`")) ? " " : "";
  return { start, end, text: marker + padding + content + padding + marker, selectionStart: start + marker.length + padding.length, selectionEnd: start + marker.length + padding.length + content.length };
}
