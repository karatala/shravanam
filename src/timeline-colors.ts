/** Base marker colors. They are light, for the dark page. */
export const timelineMarkerHex = {
  chapter: "#f2c65d",
  bookmark: "#ef7a82",
  note: "#81d2a8",
  subtitle: "#80ade0",
  pause: "#a3d97c",
  rewind: "#5fcfa0",
  signal: "#c3a2f0",
  sleep: "#9ba3f2",
  returnPoint: "#b3dc85",
} as const;
type MarkerKind = keyof typeof timelineMarkerHex;
/** CSS colors of the markers. --app-marker-strength and --app-marker-ink (theme.css) are named theme tokens: 100% on dark pages, lower on the light page, where the light base colors are mixed with the dark ink to stay readable. */
export const timelineMarkerColors = Object.fromEntries(Object.entries(timelineMarkerHex).map(([kind, color]) => [kind, `color-mix(in srgb, ${color} var(--app-marker-strength, 100%), var(--app-marker-ink, var(--ui-text)))`])) as Record<MarkerKind, string>;
