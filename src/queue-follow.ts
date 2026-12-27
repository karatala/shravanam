// Decides when the queue list scrolls to the current row. key is "<queue id>:<current index>", or "" without a current recording.
// "none": the same current row (a playback update, a new queue object, a cover that loaded) never moves the list.
// "scroll": the list opens with a current row, or the current recording changed while its earlier row was visible and nothing held the list.
// "stay": the current recording changed while the person had scrolled away or held the list; the list keeps its place.
export type QueueFollow = "none" | "scroll" | "stay";

export function queueFollow(followed: string, key: string, currentVisible: boolean, touching: boolean): QueueFollow {
  if (!key || key === followed) return "none";
  return !followed || currentVisible && !touching ? "scroll" : "stay";
}
