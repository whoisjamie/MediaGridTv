import type { SupportedLanguage } from "@mediagrid/domain-types";

export const defaultLanguage: SupportedLanguage = "en";
export const fallbackOrder: SupportedLanguage[] = ["uz", "ru", "en"];

export type LocalizedText = Partial<Record<SupportedLanguage, string>>;

export function pickLocalizedText(value: LocalizedText, preferred: SupportedLanguage): string {
  return value[preferred] ?? fallbackOrder.map((language) => value[language]).find(Boolean) ?? "";
}
