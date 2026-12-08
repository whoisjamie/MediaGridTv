import type { Language } from "./i18n";

export function localeForLanguage(language: Language): string {
  switch (language) {
    case "ru":
      return "ru-RU";
    case "uz":
      return "uz-Latn-UZ";
    default:
      return "en-GB";
  }
}
