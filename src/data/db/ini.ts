type Section = { lines: string[]; values: Map<string, { text: string; line: number }> };

export class IniError extends Error {
  constructor(public file: string, public invalid: string) {
    super(`Cannot read ${file}: the line "${invalid}" is not correct or repeats an earlier one. Write each setting one time below its section, for example [Player] and then Mode=listen. / Не удалось прочитать ${file}: строка «${invalid}» неверна или повторяет другую. Запишите каждую настройку один раз под её разделом, например [Player], затем Mode=listen.`);
  }
}

/**
 * Text of an INI file in the form that KoMandir uses: `[Section]`, `Key=Value`, comments on their own lines that start with ; or #.
 * Section and key names ignore letter case. A change replaces only its value, so comments, unknown keys, order, line ends and BOM stay.
 */
export class IniDocument {
  private readonly sections = new Map<string, Section>();
  private readonly newline: string;
  private readonly mark: string;

  constructor(file: string, source: string) {
    this.newline = source.includes("\r\n") ? "\r\n" : "\n";
    this.mark = source.startsWith("\uFEFF") ? "\uFEFF" : "";
    let section: Section = { lines: [], values: new Map() };
    this.sections.set("", section);
    const body = source.slice(this.mark.length).replace(/\r?\n$/, "");
    for (const line of body ? body.split(/\r?\n/) : []) {
      const text = line.trim(), header = /^\[([^\]]+)\]\s*(?:[;#].*)?$/.exec(text);
      if (header) {
        const name = header[1].trim().toLowerCase();
        if (!name || this.sections.has(name)) throw new IniError(file, text.slice(0, 80));
        section = { lines: [line], values: new Map() };
        this.sections.set(name, section);
        continue;
      }
      if (text && !/^[;#]/.test(text)) {
        const separator = line.indexOf("="), key = line.slice(0, Math.max(0, separator)).trim().toLowerCase();
        if (!key || section === this.sections.get("") || section.values.has(key)) throw new IniError(file, text.slice(0, 80));
        section.values.set(key, { text: line.slice(separator + 1).trim(), line: section.lines.length });
      }
      section.lines.push(line);
    }
  }

  get(section: string, key: string): string | undefined {
    return this.sections.get(section.toLowerCase())?.values.get(key.toLowerCase())?.text;
  }

  set(sectionName: string, key: string, value: string) {
    if (/[\r\n]/.test(value)) throw new Error(`The value of ${sectionName}/${key} has more than one line.`);
    const name = sectionName.toLowerCase(), keyName = key.toLowerCase();
    let section = this.sections.get(name);
    if (!section) {
      const first = [...this.sections.values()].every(item => !item.lines.length);
      section = { lines: first ? [`[${sectionName}]`] : ["", `[${sectionName}]`], values: new Map() };
      this.sections.set(name, section);
    }
    const previous = section.values.get(keyName);
    if (previous) {
      const line = section.lines[previous.line];
      section.lines[previous.line] = line.slice(0, line.indexOf("=") + 1) + value;
      previous.text = value;
      return;
    }
    // Empty lines and comments at the end can belong to the next section, so the new key goes directly after the last key.
    const end = Math.max(...[...section.values.values()].map(item => item.line), section.lines.findIndex(line => line.trim())) + 1;
    section.lines.splice(end, 0, `${key}=${value}`);
    section.values.set(keyName, { text: value, line: end });
  }

  render(): string {
    const lines = [...this.sections.values()].flatMap(section => section.lines);
    return this.mark + lines.map(line => line + this.newline).join("");
  }
}
