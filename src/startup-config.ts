import type { StartupLabels } from "@karatala/ui-bootstrap";

export const startupBrand = { title: "Shravanam", logoUrl: "./icons/icon-192.png" };
export const startupMessages: Record<"en" | "ru", { labels: StartupLabels; failure: string }> = {
  en: {
    labels: { loading: "Loading application...", errorTitle: "Application error", errorDetails: "Error details", copy: "Copy error", copied: "Copied", copyManually: "Select the error text and copy it manually.", reload: "Reload application", minimize: "Minimize", maximize: "Maximize or restore", close: "Close" },
    failure: "Shravanam cannot continue. Reload the app. If it still fails, connect to the internet and try again.",
  },
  ru: {
    labels: { loading: "Загрузка приложения...", errorTitle: "Ошибка приложения", errorDetails: "Сведения об ошибке", copy: "Скопировать ошибку", copied: "Скопировано", copyManually: "Выделите текст ошибки и скопируйте его вручную.", reload: "Загрузить снова", minimize: "Свернуть", maximize: "Развернуть или восстановить", close: "Закрыть" },
    failure: "Shravanam не может продолжить работу. Загрузите приложение снова. Если ошибка повторяется, подключитесь к сети и повторите попытку.",
  },
};
