// Bounded session history. Autosaving does not discard undo or redo.
export class DraftHistory {
  private entries: string[];
  private index = 0;
  private lastInput = -Infinity;
  public constructor(initial: string) { this.entries = [initial]; }
  public get canUndo() { return this.index > 0; }
  public get canRedo() { return this.index < this.entries.length - 1; }
  public breakGroup() { this.lastInput = -Infinity; }
  public record(value: string, now = Date.now()) {
    if (value === this.entries[this.index]) return;
    const coalesce = now - this.lastInput < 750 && !this.canRedo && this.index > 0;
    this.entries.length = this.index + 1;
    if (coalesce) this.entries[this.index] = value;
    else { this.entries.push(value); this.index++; }
    this.lastInput = now;
    while (this.entries.length > 2 && (this.entries.length > 50 || this.entries.reduce((sum, entry) => sum + entry.length, 0) > 2_000_000)) { this.entries.shift(); this.index--; }
  }
  public undo() { this.lastInput = -Infinity; if (this.canUndo) this.index--; return this.entries[this.index]; }
  public redo() { this.lastInput = -Infinity; if (this.canRedo) this.index++; return this.entries[this.index]; }
}
