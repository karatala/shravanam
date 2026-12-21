import { provideRachanaUiHost } from "@karatala/ui-rachana/host.ts";

const russianLabels: Record<string, string> = { "Close": "Закрыть", "Move window": "Переместить окно", "Resize window": "Изменить размер окна", "Decrease {value1}": "Уменьшить: {value1}", "Increase {value1}": "Увеличить: {value1}",
  "Press keys": "Нажмите клавиши", "+ hotkey": "+ клавиша", "Add shortcut": "Добавить сочетание", "Edit shortcuts": "Изменить сочетания", "Remove {shortcut}": "Удалить {shortcut}", "Replace {shortcut}": "Заменить {shortcut}", "Reset to default": "Сбросить", "Cancel": "Отмена" };

export function provideSharedUiHost(isRussian: () => boolean): void {
  provideRachanaUiHost({ translate: (text, values) => {
    const label = isRussian() ? russianLabels[text] ?? text : text;
    return label.replace(/\{([^}]+)\}/g, (match, key: string) => String(values?.[key] ?? match));
  } });
}
