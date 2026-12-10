export type IsoDate = string;

export function parseIsoDate(value: string): { year: number; month: number; day: number } | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (!Number.isInteger(year) || month < 1 || month > 12 || day < 1 || day > 31) return null;
  const utc = Date.UTC(year, month - 1, day);
  const check = new Date(utc);
  if (check.getUTCFullYear() !== year || check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day) {
    return null;
  }
  return { year, month, day };
}

export function dayNumber(value: string): number | null {
  const parts = parseIsoDate(value);
  if (!parts) return null;
  return Math.floor(Date.UTC(parts.year, parts.month - 1, parts.day) / 86_400_000);
}

export function formatDayNumber(day: number): string {
  const date = new Date(day * 86_400_000);
  const year = String(date.getUTCFullYear()).padStart(4, "0");
  const month = String(date.getUTCMonth() + 1).padStart(2, "0");
  const dayOfMonth = String(date.getUTCDate()).padStart(2, "0");
  return `${year}-${month}-${dayOfMonth}`;
}

export function inclusiveDays(start: string, end: string): number | null {
  const startDay = dayNumber(start);
  const endDay = dayNumber(end);
  if (startDay === null || endDay === null || endDay < startDay) return null;
  return endDay - startDay + 1;
}

export function monthKey(value: string): string | null {
  const parts = parseIsoDate(value);
  if (!parts) return null;
  return `${String(parts.year).padStart(4, "0")}-${String(parts.month).padStart(2, "0")}`;
}

export function shiftMonth(month: string, offset: number): string | null {
  const match = /^(\d{4})-(\d{2})$/.exec(month);
  if (!match) return null;
  const year = Number(match[1]);
  const monthIndex = Number(match[2]);
  if (!Number.isInteger(year) || monthIndex < 1 || monthIndex > 12) return null;
  const absolute = year * 12 + (monthIndex - 1) + offset;
  const nextYear = Math.floor(absolute / 12);
  const nextMonth = (absolute % 12) + 1;
  return `${String(nextYear).padStart(4, "0")}-${String(nextMonth).padStart(2, "0")}`;
}

export function parseUserDate(value: string, format: "iso" | "dmy" | "mdy"): string | null {
  const trimmed = value.trim();
  if (format === "iso") {
    const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
    if (!iso) return null;
    return parseIsoDate(trimmed) ? trimmed : null;
  }
  const match = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/.exec(trimmed);
  if (!match) return null;
  const first = Number(match[1]);
  const second = Number(match[2]);
  const year = Number(match[3]);
  const day = format === "dmy" ? first : second;
  const month = format === "dmy" ? second : first;
  const iso = `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  return parseIsoDate(iso) ? iso : null;
}
