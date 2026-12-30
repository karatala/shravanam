/**
 * The facts of a caught value. JavaScript can throw any value, so a `catch` block reads the code, name and message here and not from the value itself.
 * @param {unknown} error
 * @returns {{ code: string | undefined, name: string, message: string }}
 */
export function errorFacts(error) {
  const code = error && typeof error === "object" && "code" in error && typeof error.code === "string" ? error.code : undefined;
  return error instanceof Error ? { code, name: error.name, message: error.message } : { code, name: "Error", message: String(error) };
}
