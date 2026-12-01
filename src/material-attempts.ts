const key = "shravanam-material-attempts-v1";
export const materialRetryDelay = 6 * 60 * 60 * 1000;
type Attempt = { key: string; at: number };
function attempts(storage: Pick<Storage, "getItem"> | null): Attempt[] {
  try { const values = JSON.parse(storage?.getItem(key) ?? "[]"); return Array.isArray(values) ? values.filter(value => value && typeof value.key === "string" && /^[a-z0-9_-]{1,96}:[a-z0-9-]{2,35}$/i.test(value.key) && Number.isFinite(value.at) && value.at >= 0).slice(-100) : []; } catch { return []; }
}
export function allowMaterialAttempt(mediaId: string, language: string, storage: Pick<Storage, "getItem"> | null, now = Date.now()) { const entry = attempts(storage).find(value => value.key === `${mediaId}:${language.toLowerCase()}`); return !entry || now < entry.at || now - entry.at >= materialRetryDelay; }
export function rememberMaterialAttempt(mediaId: string, language: string, storage: Pick<Storage, "getItem" | "setItem"> | null, now = Date.now()) { const id = `${mediaId}:${language.toLowerCase()}`; try { storage?.setItem(key, JSON.stringify([...attempts(storage).filter(entry => entry.key !== id), {key: id, at: now}].slice(-100))); } catch { /* The existing session attempt set still prevents repeat work. */ } }
