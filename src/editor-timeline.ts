/** A point of a recording on a timeline. The Editor timeline that collected these points moved to .deleted/editor-page-2026-12-28 with the Editor page (owner notes of 2026-12-28). */
export type EditorPoint = { id: string; recordId: string; time: number; end?: number; kind: "chapter" | "bookmark" | "note" | "subtitle"; label: string };
