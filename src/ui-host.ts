import { provideRachanaUiHost } from "@karatala/ui-rachana/host.ts";

const russianLabels: Record<string, string> = { "Close": "Закрыть", "Move window": "Переместить окно", "Resize window": "Изменить размер окна", "Decrease {value1}": "Уменьшить: {value1}", "Increase {value1}": "Увеличить: {value1}" };

export function provideSharedUiHost(): void {
  provideRachanaUiHost({ translate: (text, values) => {
    const label = document.documentElement.lang === "ru" ? russianLabels[text] ?? text : text;
    return label.replace(/\{([^}]+)\}/g, (match, key: string) => String(values?.[key] ?? match));
  } });
}
