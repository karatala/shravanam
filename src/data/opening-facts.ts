import { parseSubtitles, type SubtitleCue } from "../timed-text";

type Facts = { previous: string; cues: Record<string, SubtitleCue[]> };
/** The lines of a subtitle text. A text that is not correct has no lines. */
export function cuesOf(text: string): SubtitleCue[] { try { return parseSubtitles(text); } catch { return []; } }

/**
 * Slow results of the last opening of the Android library: the lines of each subtitle text and the check of the recovery copy. Each result has the digest of its text, so a changed text is read again.
 * The packaged Android engine needed seconds for this work at each start (2027-01-02). The owner keeps the text of `changed` in a private file and gives it back only to the same installed version, because another version can have other rules.
 */
export class OpeningFacts {
  private saved: Facts = { previous: "", cues: {} };
  private next: Facts = { previous: "", cues: {} };
  private different = false;
  constructor(text: string | null | undefined, private hash: (text: string) => string) {
    if (text) try { const facts = JSON.parse(text) as Facts; if (typeof facts.previous === "string" && facts.cues) this.saved = facts; } catch { /* The opening does the complete work and writes the file again. */ }
  }
  cues(text: string): SubtitleCue[] {
    const key = this.hash(text), known = this.next.cues[key] ?? this.saved.cues[key];
    if (!known) this.different = true;
    return this.next.cues[key] = known ?? cuesOf(text);
  }
  /** Runs `check` only for a recovery copy that did not pass it before. An error of the check stays the error of the caller. */
  previous(text: string, check: () => void) {
    const key = this.hash(text);
    if (key !== this.saved.previous) { check(); this.different = true; }
    this.next.previous = key;
  }
  /** The text to keep for the next opening, or null when it is the same as the saved one. */
  changed(): string | null { return this.different || Object.keys(this.next.cues).length !== Object.keys(this.saved.cues).length ? JSON.stringify(this.next) : null; }
}
