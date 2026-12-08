import { describe, expect, it } from "vitest";
import { localeForLanguage } from "./datetime-field-utils";

describe("localeForLanguage", () => {
  it("maps each supported language to its display locale", () => {
    expect(localeForLanguage("en")).toBe("en-GB");
    expect(localeForLanguage("ru")).toBe("ru-RU");
    expect(localeForLanguage("uz")).toBe("uz-Latn-UZ");
  });
});
