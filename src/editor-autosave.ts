export type AutosaveState = { pending: number; saving: boolean; error: unknown | null };
type Job = { write: () => Promise<unknown>; error?: unknown };

// Capture the target in each write. A newer draft can replace a queued write, never an in-flight one.
export class EditorAutosave {
  private jobs = new Map<string, Job>();
  private timer?: ReturnType<typeof setTimeout>;
  private active?: Promise<void>;
  public constructor(private changed: (state: AutosaveState) => void, private delay = 450) {}
  private publish() { this.changed({ pending: this.jobs.size, saving: !!this.active, error: [...this.jobs.values()].find(job => job.error)?.error ?? null }); }
  public schedule(key: string, write: () => Promise<unknown>) {
    this.jobs.set(key, { write });
    clearTimeout(this.timer);
    this.timer = setTimeout(() => { void this.flush(); }, this.delay);
    this.publish();
  }
  public retry() { for (const job of this.jobs.values()) delete job.error; return this.flush(); }
  public flush(): Promise<void> {
    clearTimeout(this.timer);
    if (this.active) return this.active;
    const batch = [...this.jobs].filter(([, job]) => !job.error);
    if (!batch.length) { this.publish(); return Promise.resolve(); }
    this.active = this.writeBatch(batch).finally(() => {
      this.active = undefined; this.publish();
      clearTimeout(this.timer);
      if ([...this.jobs.values()].some(job => !job.error)) this.timer = setTimeout(() => { void this.flush(); }, this.delay);
    });
    this.publish();
    return this.active;
  }
  private async writeBatch(batch: [string, Job][]) {
    for (const [key, job] of batch) {
      if (this.jobs.get(key) !== job) continue;
      try { await job.write(); if (this.jobs.get(key) === job) this.jobs.delete(key); }
      catch (error) { if (this.jobs.get(key) === job) job.error = error || new Error("Cannot save edits"); }
      this.publish();
    }
  }
  public async finish() { await this.flush(); if ([...this.jobs.values()].some(job => !job.error)) await this.finish(); }
}
