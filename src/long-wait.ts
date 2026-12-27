// A wait that runs longer than longWaitMs gets a short note and, where the operation can be repeated or stopped, an action beside it.
// Without a network the note says so first, because more waiting does not help then.
export const longWaitMs = 8000;

export function waitNote(longWait: boolean, online: boolean, russian: boolean) {
  if (!online) return russian ? "Нет сети" : "No network";
  return longWait ? russian ? "Дольше обычного" : "Taking longer than usual" : "";
}
