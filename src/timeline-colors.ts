const markerKinds = ["chapter", "bookmark", "note", "subtitle", "pause", "rewind", "signal", "sleep", "returnPoint"] as const;
type MarkerKind = typeof markerKinds[number];
/** CSS colors of the markers: the named theme tokens --app-marker-<kind> in theme.css, so each theme sets its own palette (light colors on the dark page, deeper saturated ones on the light page). */
export const timelineMarkerColors = Object.fromEntries(markerKinds.map(kind => [kind, `var(--app-marker-${kind === "returnPoint" ? "return-point" : kind})`])) as Record<MarkerKind, string>;
/** Named theme color of a selected filter button; its icon is white. */
export const timelineFilterFills = { chapter: "orange", bookmark: "red", sleep: "indigo", signal: "purple", pause: "green", rewind: "teal", note: "mint", subtitle: "blue" } as const;
