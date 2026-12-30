import { errorFacts } from "./error-facts.js";
const fileName = "progress.json";

/** While a recording plays, the position and the listening span go to the small file progress.json. The library gets them on pause, stop, change or once in `libraryInterval`. */
export function createProgressJournal(library, files, libraryInterval) {
  let pendingHistory = null, written = "", librarySavedAt = 0, savedSpan = { id: "", to: 0 };
  return {
    /** The last position that the library does not have yet: { binding, position, duration, completed }. */
    progress: /** @type {any} */ (null),
    /** Takes the current listening span. Gives the earlier span that is not in the library yet: it must get there before the new one replaces it. */
    hear(heard) {
      const earlier = heard && pendingHistory && pendingHistory.id !== heard.id ? pendingHistory : null;
      if (heard) pendingHistory = heard;
      return earlier;
    },
    forget(mediaIds) {
      if (this.progress && mediaIds.has(this.progress.binding.mediaId)) this.progress = null;
      if (pendingHistory && mediaIds.has(pendingHistory.value.mediaId)) pendingHistory = null;
    },
    /** A deferred save keeps the library file untouched. */
    async save(deferred) {
      if (deferred && Date.now() - librarySavedAt < libraryInterval) {
        // The position belongs to this state of the recording. After a crash the two must still match. The time of a change can be ahead of the clock, so it is never compared with the clock.
        const changed = this.progress ? library.changedAt(this.progress.binding.mediaId) : undefined;
        const text = JSON.stringify({ progress: this.progress, history: pendingHistory, changed });
        if ((this.progress || pendingHistory) && text !== written) {
          await files.write(fileName, JSON.stringify({ version: 1, changed, progress: this.progress, history: pendingHistory, ...(pendingHistory?.id === savedSpan.id ? { savedTo: savedSpan.to } : {}) }));
          written = text;
        }
        return;
      }
      if (this.progress) await library.saveProgress(this.progress.binding, this.progress.position, this.progress.duration, this.progress.completed);
      if (pendingHistory) {
        await library.put("history", pendingHistory.value, pendingHistory.id);
        savedSpan = { id: pendingHistory.id, to: pendingHistory.value.to };
        pendingHistory = null;
      }
      librarySavedAt = Date.now();
      if (written) { await files.remove(fileName); written = ""; }
    },
    /** Applies a position that a crash left in progress.json, unless the recording changed in the library after it. */
    async restore() {
      let journal;
      try { journal = JSON.parse(await files.read(fileName)); }
      catch (error) { if (errorFacts(error).code !== "ENOENT") console.warn("Cannot read the saved playback position", errorFacts(error).code ?? errorFacts(error).name); return; }
      try {
        const records = library.snapshot().records, { progress, history: span, changed } = journal;
        const record = progress && records.find(saved => saved.id === progress.binding?.progressId && saved.kind === "progress");
        if (record && Number.isSafeInteger(changed) && library.changedAt(record.value.mediaId) === changed) await library.saveProgress({ mediaId: progress.binding.mediaId, progressId: progress.binding.progressId, generation: library.generation() }, progress.position, progress.duration, progress.completed);
        const previous = span && records.find(saved => saved.id === span.id);
        if (span && typeof span.id === "string" && /^h-/.test(span.id) && records.some(saved => saved.id === span.value?.mediaId && saved.kind === "media") && (!previous || previous.kind === "history" && previous.value.endedAt < span.value.endedAt)) {
          // The tables keep only counts, so the part that they already have must not be added again.
          const from = Number.isFinite(journal.savedTo) ? Math.max(span.value.from, journal.savedTo) : span.value.from;
          if (from < span.value.to) await library.put("history", { ...span.value, from }, span.id);
        }
      } catch (error) { console.warn("Cannot restore the saved playback position", errorFacts(error).code ?? errorFacts(error).name); }
      finally { await files.remove(fileName).catch(() => {}); }
    },
  };
}
