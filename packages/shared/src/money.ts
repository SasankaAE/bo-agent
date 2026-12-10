const MAX_CENTS = 1_000_000_000_000;

export function replaceControlChars(value: string, replacement: string): string {
  let next = "";
  for (const char of value) {
    const code = char.codePointAt(0) ?? 0;
    next += code <= 31 || code === 127 ? replacement : char;
  }
  return next;
}

function digitsToInt(digits: string): number | null {
  let value = 0;
  for (const char of digits) {
    value = value * 10 + (char.charCodeAt(0) - 48);
    if (!Number.isSafeInteger(value)) return null;
  }
  return value;
}

export function toCents(raw: string): number | null {
  let value = replaceControlChars(raw, "").trim();
  if (!value) return null;

  let negative = false;
  if (value.startsWith("(") && value.endsWith(")")) {
    negative = true;
    value = value.slice(1, -1).trim();
  }

  value = value.replace(/[$€£\s]/g, "");
  if (value.startsWith("+")) value = value.slice(1);
  if (value.startsWith("-")) {
    negative = true;
    value = value.slice(1);
  }

  value = value.replace(/,/g, "");
  if (!/^\d+(\.\d{1,2})?$/.test(value)) return null;

  const [whole, fraction = ""] = value.split(".");
  if (whole === undefined) return null;
  const wholeCents = digitsToInt(whole);
  const fractionCents = digitsToInt(fraction.padEnd(2, "0"));
  if (wholeCents === null || fractionCents === null) return null;
  const cents = wholeCents * 100 + fractionCents;
  if (!Number.isSafeInteger(cents) || cents > MAX_CENTS) return null;
  if (cents === 0) return null;
  return negative ? -cents : cents;
}

export function fromCents(cents: number): string {
  const sign = cents < 0 ? "-" : "";
  const absolute = Math.abs(cents);
  const whole = Math.trunc(absolute / 100);
  const fraction = String(absolute % 100).padStart(2, "0");
  return `${sign}${String(whole)}.${fraction}`;
}

export function sanitizeText(value: string, maxLength: number): string {
  return replaceControlChars(value, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxLength);
}
