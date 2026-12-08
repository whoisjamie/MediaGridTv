import { describe, expect, it } from "vitest";
import { catalogs, getLanguage, setLanguage, tr } from "./i18n";

describe("i18n catalogs", () => {
  it("keeps Russian and Uzbek catalogs key-for-key identical", () => {
    const ruKeys = Object.keys(catalogs.ru).sort();
    const uzKeys = Object.keys(catalogs.uz).sort();

    expect(uzKeys).toEqual(ruKeys);
  });

  it("has no empty translations", () => {
    for (const catalog of Object.values(catalogs)) {
      for (const [key, value] of Object.entries(catalog)) {
        expect(value.trim(), `translation for "${key}"`).not.toBe("");
      }
    }
  });

  it("keeps parameter placeholders in every translation", () => {
    for (const [language, catalog] of Object.entries(catalogs)) {
      for (const [key, value] of Object.entries(catalog)) {
        const placeholders = key.match(/\{[a-zA-Z]+\}/g) ?? [];

        for (const placeholder of placeholders) {
          expect(value, `${language} translation for "${key}"`).toContain(placeholder);
        }
      }
    }
  });
});

describe("tr", () => {
  it("falls back to the source string for unknown keys and English", () => {
    const initial = getLanguage();

    setLanguage("en");
    expect(tr("Devices")).toBe("Devices");

    setLanguage("ru");
    expect(tr("Devices")).toBe("Устройства");
    expect(tr("12.3 MB")).toBe("12.3 MB");

    setLanguage("uz");
    expect(tr("Devices")).toBe("Qurilmalar");

    setLanguage(initial);
  });

  it("interpolates parameters", () => {
    const initial = getLanguage();

    setLanguage("ru");
    expect(tr("{count} shown", { count: 4 })).toBe("Показано: 4");

    setLanguage(initial);
  });
});
