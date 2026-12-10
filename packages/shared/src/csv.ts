import { csvRowInputSchema, type ImportError, type TransactionInput } from "./domain";
import { parseUserDate } from "./finance/dates";
import { dedupeHash, normalizeDescription } from "./finance/hash";
import { sanitizeText, toCents } from "./money";

export type CsvDateFormat = "iso" | "dmy" | "mdy";

export type CsvMapping = {
  date: string;
  description: string;
  amount?: string;
  debit?: string;
  credit?: string;
  category?: string;
  dateFormat: CsvDateFormat;
};

export type NormalizedImportRow = TransactionInput & { dedupeHash: string; row: number };

function cell(record: Record<string, string>, header: string | undefined): string {
  if (!header) return "";
  return record[header] ?? "";
}

function amountFromRow(
  record: Record<string, string>,
  mapping: CsvMapping,
): { cents: number } | { error: string } {
  const debit = mapping.debit ? cell(record, mapping.debit).trim() : "";
  const credit = mapping.credit ? cell(record, mapping.credit).trim() : "";
  if (debit || credit) {
    if (debit && credit) return { error: "A row cannot have both a debit and a credit" };
    const parsed = toCents(debit || credit);
    if (parsed === null) return { error: "Amount is not a number" };
    return { cents: debit ? -Math.abs(parsed) : Math.abs(parsed) };
  }
  const parsed = toCents(cell(record, mapping.amount));
  if (parsed === null) return { error: "Amount is not a number" };
  return { cents: parsed };
}

export function normalizeCsvRecords(
  records: readonly Record<string, string>[],
  mapping: CsvMapping,
): { rows: NormalizedImportRow[]; errors: ImportError[] } {
  const rows: NormalizedImportRow[] = [];
  const errors: ImportError[] = [];
  const seen = new Set<string>();

  records.forEach((record, index) => {
    const rowNumber = index + 2;
    const raw = csvRowInputSchema.safeParse({
      row: rowNumber,
      occurredOn: cell(record, mapping.date),
      description: cell(record, mapping.description),
      amount: mapping.amount ? cell(record, mapping.amount) : undefined,
      debit: mapping.debit ? cell(record, mapping.debit) : undefined,
      credit: mapping.credit ? cell(record, mapping.credit) : undefined,
      category: mapping.category ? cell(record, mapping.category) : undefined,
    });
    if (!raw.success) {
      errors.push({ row: rowNumber, field: "row", message: "Row is too long or incomplete" });
      return;
    }

    const occurredOn = parseUserDate(sanitizeText(raw.data.occurredOn, 40), mapping.dateFormat);
    if (!occurredOn) {
      errors.push({ row: rowNumber, field: "date", message: "Date does not match the selected format" });
      return;
    }

    const description = sanitizeText(raw.data.description, 200);
    if (!description) {
      errors.push({ row: rowNumber, field: "description", message: "Description is empty" });
      return;
    }

    const amount = amountFromRow(record, mapping);
    if ("error" in amount) {
      errors.push({ row: rowNumber, field: "amount", message: amount.error });
      return;
    }

    const categoryText = mapping.category ? sanitizeText(raw.data.category ?? "", 80) : "";
    const candidate: TransactionInput = {
      occurredOn,
      description,
      amountCents: amount.cents,
      currency: "USD",
      category: categoryText || null,
      categorySource: categoryText ? "import" : null,
    };
    const hash = dedupeHash({
      occurredOn: candidate.occurredOn,
      description: normalizeDescription(candidate.description),
      amountCents: candidate.amountCents,
      currency: candidate.currency,
    });
    if (seen.has(hash)) {
      errors.push({ row: rowNumber, field: "row", message: "Duplicate of an earlier row in this file" });
      return;
    }
    seen.add(hash);
    rows.push({ ...candidate, dedupeHash: hash, row: rowNumber });
  });

  return { rows, errors };
}

export function errorsToCsv(errors: readonly ImportError[]): string {
  const lines = ["row,field,message"];
  for (const error of errors) {
    lines.push([error.row, error.field, error.message].map(csvEscape).join(","));
  }
  return lines.join("\n");
}

function csvEscape(value: string | number): string {
  const text = String(value);
  if (/[",\n]/.test(text)) return `"${text.replace(/"/g, '""')}"`;
  return text;
}
