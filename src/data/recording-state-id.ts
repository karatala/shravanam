import { textHash } from "./content-identity";

export const recordingStateId = (mediaId: string) => `rs-${textHash.digest(mediaId)}`;
