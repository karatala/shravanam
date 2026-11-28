// Monaco accepts complete hex colors rather than arbitrary CSS theme expressions.
export function editorColor(value: string, fallback = "#000000"): string {
  const color = value.trim().toLowerCase();
  if (/^#[\da-f]{3,4}$/.test(color)) return "#" + Array.from(color.slice(1), digit => digit + digit).join("");
  if (/^#[\da-f]{6}(?:[\da-f]{2})?$/.test(color)) return color;
  const named: Record<string, string> = { black: "#000000", white: "#ffffff", transparent: "#00000000" };
  if (Object.hasOwn(named, color)) return named[color];
  const match = /^rgba?\(([^()]*)\)$/.exec(color);
  if (match) {
    const sections = match[1].split("/");
    const parts = sections[0].includes(",") ? sections[0].split(",").map(part => part.trim()) : sections[0].trim().split(/\s+/);
    const alpha = sections.length === 2 ? sections[1].trim() : parts.length === 4 ? parts.pop() : undefined;
    if (sections.length <= 2 && parts.length === 3 && [...parts, ...(alpha === undefined ? [] : [alpha])].every(part => /^[+-]?(?:\d+\.?\d*|\.\d+)%?$/.test(part))) {
      const byte = (part: string, opacity = false) => { const value = Number.parseFloat(part); return Math.round(Math.min(255, Math.max(0, part.endsWith("%") ? value * 255 / 100 : opacity ? value * 255 : value))).toString(16).padStart(2, "0"); };
      return "#" + parts.map(part => byte(part)).join("") + (alpha === undefined ? "" : byte(alpha, true));
    }
  }
  return /^#[\da-f]{6}(?:[\da-f]{2})?$/i.test(fallback) ? fallback.toLowerCase() : "#000000";
}
