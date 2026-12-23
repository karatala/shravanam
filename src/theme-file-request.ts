export type ThemeFileRequest = { type: "list" } | { type: "write"; name: string; text: string } | { type: "remove"; name: string };

export function validThemeFileRequest(value: unknown): value is ThemeFileRequest {
  if (!value || typeof value !== "object") return false;
  const { type, name, text } = value as { type?: unknown; name?: unknown; text?: unknown };
  return type === "list" || typeof name === "string" && (type === "remove" || type === "write" && typeof text === "string");
}
