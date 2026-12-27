/**
 * A comment is hidden when it has more emoji than letters and digits. One emoji is one grapheme: a joined family, a flag or an emoji with a skin tone counts once.
 * The caller never hides a comment that the person marked or saved, and nothing is deleted.
 */
const pictograph = /\p{Extended_Pictographic}|\p{Regional_Indicator}/u;
const letterOrDigit = /[\p{L}\p{N}]/gu;
const segmenter = typeof Intl !== "undefined" && "Segmenter" in Intl ? new Intl.Segmenter(undefined, { granularity: "grapheme" }) : null;

export function emojiCount(text: string) {
  if (segmenter) { let count = 0; for (const { segment } of segmenter.segment(text)) if (pictograph.test(segment)) count++; return count; }
  // Without Intl.Segmenter: count pictographs and pairs of flag letters, but not joiners, skin tones and variation selectors.
  return (text.match(/\p{Extended_Pictographic}/gu)?.length ?? 0) + Math.floor((text.match(/\p{Regional_Indicator}/gu)?.length ?? 0) / 2) - (text.match(/\u200d\p{Extended_Pictographic}/gu)?.length ?? 0);
}

export function emojiHeavy(text: string) {
  const emoji = emojiCount(text);
  return emoji > 0 && emoji > (text.match(letterOrDigit)?.length ?? 0);
}
