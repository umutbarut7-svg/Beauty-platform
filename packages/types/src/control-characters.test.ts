import { describe, expect, it } from "vitest";
import { hasAsciiControlCharacters } from "./control-characters.js";

describe("ASCII control character validation", () => {
  it("rejects exactly C0 and DEL across the entire ASCII range", () => {
    for (let code = 0; code <= 127; code++) {
      expect(hasAsciiControlCharacters(String.fromCharCode(code))).toBe(
        code <= 31 || code === 127,
      );
    }
  });

  it("preserves Turkish and other non-ASCII text", () => {
    expect(hasAsciiControlCharacters("İstanbul saç bakımı 💇")).toBe(false);
    expect(hasAsciiControlCharacters("")).toBe(false);
    expect(hasAsciiControlCharacters(String.fromCharCode(128))).toBe(false);
    expect(hasAsciiControlCharacters("ORZELL" + String.fromCharCode(0))).toBe(
      true,
    );
  });
});
