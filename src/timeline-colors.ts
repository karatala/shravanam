const markerKinds = ["chapter", "bookmark", "note", "subtitle", "pause", "rewind", "signal", "sleep", "returnPoint"] as const;
type MarkerKind = typeof markerKinds[number];
/** CSS colors of the markers: the named theme tokens --app-marker-<kind> in theme.css, so each theme sets its own palette (light colors on the dark page, deeper saturated ones on the light page). */
export const timelineMarkerColors = Object.fromEntries(markerKinds.map(kind => [kind, `var(--app-marker-${kind === "returnPoint" ? "return-point" : kind})`])) as Record<MarkerKind, string>;
/** Marker colors on the shared time badge. A theme whose page is light sets --app-marker-badge-<kind> to the bright palette, because the badge there is dark; other themes use the ordinary marker color. */
export const timelineMarkerBadgeColors = Object.fromEntries(markerKinds.map(kind => { const name = kind === "returnPoint" ? "return-point" : kind; return [kind, `var(--app-marker-badge-${name}, var(--app-marker-${name}))`]; })) as Record<MarkerKind, string>;
