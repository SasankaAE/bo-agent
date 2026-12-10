import { describe, expect, it } from "vitest";
import { fromCents, sanitizeText, toCents } from "./money";

describe("money", () => {
  it("parses the supported amount formats into cents", () => {
    expect(toCents("-12.50")).toBe(-1250);
    expect(toCents("(12.50)")).toBe(-1250);
    expect(toCents("1,234.50")).toBe(123450);
    expect(toCents("$1.2")).toBe(120);
    expect(toCents("0.00")).toBeNull();
    expect(toCents("nope")).toBeNull();
  });

  it("round-trips cents without a binary fraction", () => {
    expect(fromCents(-1250)).toBe("-12.50");
    expect(fromCents(123450)).toBe("1234.50");
    expect(toCents(fromCents(10))).toBe(10);
  });

  it("strips control characters and limits length", () => {
    expect(sanitizeText(" cafe\u0000\nlatte ", 8)).toBe("cafe lat");
  });
});
