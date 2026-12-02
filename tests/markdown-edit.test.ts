import { describe, expect, test } from "bun:test";
import { markdownEdit, type MarkdownAction } from "../src/markdown-edit";

function apply(text: string, start: number, end: number, action: MarkdownAction) {
  const edit = markdownEdit(text, { start, end }, action);
  const result = text.slice(0, edit.start) + edit.text + text.slice(edit.end);
  return { ...edit, result, selected: result.slice(edit.selectionStart, edit.selectionEnd) };
}

describe("Markdown selection edits", () => {
  test("inline formatting changes only the selected text and keeps it selected", () => {
    expect(apply("before важное after", 7, 13, "bold")).toMatchObject({ result: "before **важное** after", selected: "важное" });
    expect(apply("a слово b", 2, 7, "italic")).toMatchObject({ result: "a _слово_ b", selected: "слово" });
    expect(apply("left `code` right", 5, 11, "code")).toMatchObject({ result: "left `` `code` `` right", selected: "`code`" });
  });
  test("highlights and strikes the selection and removes the same formatting on repeat", () => {
    const highlighted = apply("before important after", 7, 16, "highlight");
    expect(highlighted).toMatchObject({ result: "before ==important== after", selected: "important" });
    expect(apply(highlighted.result, highlighted.selectionStart, highlighted.selectionEnd, "highlight")).toMatchObject({ result: "before important after", selected: "important" });
    const struck = apply("keep remove keep", 5, 11, "strike");
    expect(struck).toMatchObject({ result: "keep ~~remove~~ keep", selected: "remove" });
    expect(apply(struck.result, struck.selectionStart, struck.selectionEnd, "strike")).toMatchObject({ result: "keep remove keep", selected: "remove" });
  });
  test("changes only selected case and handles length changes", () => {
    expect(apply("До Слово после", 3, 8, "case")).toMatchObject({ result: "До СЛОВО после", selected: "СЛОВО" });
    expect(apply("До СЛОВО после", 3, 8, "case")).toMatchObject({ result: "До слово после", selected: "слово" });
    expect(apply("a Straße b", 2, 8, "case")).toMatchObject({ result: "a STRASSE b", selected: "STRASSE" });
    expect(apply("word", 2, 2, "case")).toMatchObject({ result: "word", selected: "" });
  });
  test("empty selections insert selected editable placeholders", () => {
    expect(apply("", 0, 0, "bold")).toMatchObject({ result: "**text**", selected: "text" });
    expect(apply("", 0, 0, "heading")).toMatchObject({ result: "## Heading", selected: "Heading" });
    expect(apply("", 0, 0, "list")).toMatchObject({ result: "- Item", selected: "Item" });
  });
  test("links select their destination without prompting or changing surrounding text", () => {
    expect(apply("a title z", 2, 7, "link")).toMatchObject({ result: "a [title](https://) z", selected: "https://" });
    expect(apply("", 0, 0, "link")).toMatchObject({ result: "[text](https://)", selected: "https://" });
  });
  test("line actions expand to full selected lines and preserve CRLF outside and inside", () => {
    const source = "before\r\none\r\ntwo\r\nafter";
    const result = apply(source, 9, 15, "list");
    expect(result.result).toBe("before\r\n- one\r\n- two\r\nafter");
    expect(result.start).toBe(8); expect(result.end).toBe(16);
    expect(apply("one\r\ntwo", 0, 5, "heading")).toMatchObject({ result: "## one\r\ntwo", selected: "one\r\n" });
  });
  test("line actions retain a caret in the same text and can remove their own prefixes", () => {
    expect(apply("one\ntwo", 2, 2, "heading")).toMatchObject({ result: "## one\ntwo", selectionStart: 5, selectionEnd: 5 });
    expect(apply("- one\n- two", 2, 11, "list")).toMatchObject({ result: "one\ntwo", selectionStart: 0, selectionEnd: 7 });
  });
  test("reversed and out-of-range offsets are bounded per document", () => {
    expect(apply("alpha", 5, -3, "bold")).toMatchObject({ result: "**alpha**", selected: "alpha" });
    expect(apply("second", 0, 6, "italic")).toMatchObject({ result: "_second_", selected: "second" });
    expect(apply("😀 word", 3, 7, "code")).toMatchObject({ result: "😀 `word`", selected: "word" });
  });
});
