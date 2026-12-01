import { ContentHash } from "./content-identity";
import { utf8Bytes } from "./utf8";

export function recordingStateId(mediaId: string) {
  const hash = new ContentHash();
  hash.update(utf8Bytes(mediaId));
  return `rs-${hash.digest()}`;
}
