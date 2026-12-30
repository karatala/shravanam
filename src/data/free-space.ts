/** True when a save failed because the disk, the browser quota or the phone memory is full. The reason can lie under several other errors. */
export function outOfSpace(error: unknown): boolean {
  for (let depth = 0, current = error; depth < 6 && current && typeof current === "object"; depth++) {
    const { code, name, message, cause } = current as { code?: unknown; name?: unknown; message?: unknown; cause?: unknown };
    if (["ENOSPC", "EDQUOT", "SQLITE_FULL", "space"].includes(String(code)) || name === "QuotaExceededError" || /\bENOSPC\b|no space left|database or disk is full/i.test(String(message ?? ""))) return true;
    current = cause;
  }
  return false;
}
