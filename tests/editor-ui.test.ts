import { describe, expect, test } from "bun:test";
import { DraftHistory } from "../src/draft-history";

describe("recording editor draft history", () => {
  test("groups typing, supports redo and discards the redo branch after a new edit", () => {
    const history = new DraftHistory("original");
    history.record("first", 1000); history.record("first word", 1200); history.record("second", 3000);
    expect(history.undo()).toBe("first word"); expect(history.undo()).toBe("original");
    expect(history.redo()).toBe("first word"); history.record("replacement", 3100);
    expect(history.canRedo).toBe(false); expect(history.undo()).toBe("first word");
  });
  test("separate recording histories retain their own drafts", () => {
    const first = new DraftHistory("A"), second = new DraftHistory("B");
    first.record("A edited", 1000); second.record("B edited", 1000);
    expect(first.undo()).toBe("A"); expect(second.undo()).toBe("B"); expect(first.redo()).toBe("A edited");
  });
  test("formatting stays separate from fast typing before and after the command", () => {
    const history = new DraftHistory("word");
    history.record("word typed", 1000); history.breakGroup();
    history.record("**word typed**", 1100); history.breakGroup();
    history.record("**word typed** after", 1200);
    expect(history.undo()).toBe("**word typed**"); expect(history.undo()).toBe("word typed"); expect(history.undo()).toBe("word");
    expect(history.redo()).toBe("word typed"); expect(history.redo()).toBe("**word typed**");
  });
});
