import DOMPurify from "dompurify";
import { Marked } from "marked";

function escapeHtml(text: string): string {
  return text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}

const markdown = new Marked({
  breaks: true,
  renderer: {
    html: ({ text }) => escapeHtml(text),
    image: ({ text }) => escapeHtml(text),
  },
  extensions: [{
    name: "highlight",
    level: "inline",
    start(source) { return source.indexOf("=="); },
    tokenizer(source) {
      const match = /^==([^=\r\n][^\r\n]*?)==(?!=)/.exec(source);
      if (match) return { type: "highlight", raw: match[0], tokens: this.lexer.inlineTokens(match[1]) };
    },
    renderer(token) { return `<mark>${this.parser.parseInline(token.tokens ?? [])}</mark>`; },
  }],
});

export function renderMarkdown(source: string): string | undefined {
  try {
    return DOMPurify.sanitize(markdown.parse(source, { async: false }), {
      ALLOWED_TAGS: ["a", "blockquote", "br", "code", "del", "em", "h1", "h2", "h3", "h4", "h5", "h6", "hr", "li", "mark", "ol", "p", "pre", "strong", "table", "tbody", "td", "th", "thead", "tr", "ul"],
      ALLOWED_ATTR: ["href", "title", "start", "align"],
      ALLOW_ARIA_ATTR: false,
      ALLOW_DATA_ATTR: false,
      ALLOWED_URI_REGEXP: /^(?:https?:\/\/|mailto:|#)/i,
    });
  } catch {
    return undefined;
  }
}
