const lifetime = 30 * 60 * 1000;

/** Keeps the stream address of the next recording of the queue, prepared before the current one ends. The address stays in memory and is used once. */
export function createQueuePreload() {
  let prepared = null;
  const fresh = () => Date.now() - prepared.at < lifetime;
  function cancel() { prepared?.abort.abort(); prepared = null; }
  return {
    sourceId: () => prepared?.sourceId,
    cancel,
    /**
     * One check for each queue state: the timer calls this four times a second and the library can be large.
     * `nextMediaId` finds the next recording, `sourceOf` its link (null when this device has its file), and `resolve` reads the stream address.
     */
    check(queue, nextMediaId, sourceOf, resolve) {
      if (prepared?.queue === queue && fresh()) return;
      const mediaId = nextMediaId(queue);
      if (mediaId && prepared?.mediaId === mediaId && prepared.stream && fresh()) { prepared.queue = queue; return; }
      cancel();
      const next = prepared = { queue, mediaId, sourceId: /** @type {string | null} */ (null), at: Date.now(), abort: new AbortController(), stream: /** @type {Promise<unknown> | null} */ (null) };
      const source = mediaId ? sourceOf(mediaId) : null;
      if (!source) return;
      next.sourceId = source.id;
      const stream = next.stream = resolve(source, next.abort.signal);
      // A failure is not shown: opening the recording asks again and reports its own error.
      stream.catch(error => { next.stream = null; if (!next.abort.signal.aborted) console.warn("Cannot prepare the next recording", error.code ?? error.name); });
    },
    /** The prepared stream of this source, once. A different source makes the prepared one useless. */
    take(source) {
      if (prepared?.stream && prepared.sourceId === source.id && fresh()) { const { stream } = prepared; prepared = null; return stream; }
      cancel();
      return null;
    },
  };
}
