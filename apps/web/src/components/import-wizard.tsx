"use client";

import { useMemo, useState } from "react";
import Papa from "papaparse";
import { errorsToCsv, normalizeCsvRecords, type CsvDateFormat } from "@bo/shared";
import { importCsvTransactions } from "@/actions/finance";
import { notify } from "@/components/toast";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";

const maxBytes = 5 * 1024 * 1024;
const maxRows = 20_000;

export function ImportWizard() {
  const [headers, setHeaders] = useState<string[]>([]);
  const [records, setRecords] = useState<Record<string, string>[]>([]);
  const [date, setDate] = useState("");
  const [description, setDescription] = useState("");
  const [amount, setAmount] = useState("");
  const [debit, setDebit] = useState("");
  const [credit, setCredit] = useState("");
  const [category, setCategory] = useState("");
  const [dateFormat, setDateFormat] = useState<CsvDateFormat>("iso");
  const [currency, setCurrency] = useState("USD");
  const [message, setMessage] = useState("");
  const [pending, setPending] = useState(false);

  const preview = useMemo(() => {
    if (!date || !description || (!amount && !debit && !credit)) return null;
    return normalizeCsvRecords(records, {
      date,
      description,
      amount: amount || undefined,
      debit: debit || undefined,
      credit: credit || undefined,
      category: category || undefined,
      dateFormat,
    });
  }, [amount, category, credit, date, dateFormat, debit, description, records]);

  function onFile(file: File | undefined) {
    if (!file) return;
    if (file.size > maxBytes) {
      setMessage("Files must be 5 MB or smaller.");
      return;
    }
    Papa.parse<Record<string, string>>(file, {
      header: true,
      skipEmptyLines: true,
      preview: maxRows + 1,
      complete(result) {
        if (result.data.length > maxRows) {
          setMessage("Imports are limited to 20,000 rows.");
          return;
        }
        const nextHeaders = result.meta.fields?.filter((field): field is string => Boolean(field)) ?? [];
        setHeaders(nextHeaders);
        setRecords(result.data);
        setDate(nextHeaders[0] ?? "");
        setDescription(nextHeaders[1] ?? "");
        setAmount(nextHeaders[2] ?? "");
        setMessage(`${result.data.length} rows read. Map the columns, then import.`);
      },
    });
  }

  async function onImport() {
    if (!preview) return;
    setPending(true);
    const result = await importCsvTransactions({
      currency,
      rows: preview.rows.map((row) => ({
        row: row.row,
        occurredOn: row.occurredOn,
        description: row.description,
        amountCents: row.amountCents,
        category: row.category,
        categorySource: row.categorySource === "user" ? null : row.categorySource,
      })),
    });
    setPending(false);
    if (!result.ok) {
      setMessage(result.error.message);
      notify(result.error.message, "error");
      return;
    }
    const summary = `Inserted ${result.data.inserted}, duplicates ${result.data.duplicates}, errors ${result.data.errors.length}.`;
    setMessage(summary);
    notify(summary, "ok");
    const merged = [...preview.errors, ...result.data.errors];
    if (merged.length > 0) {
      const blob = new Blob([errorsToCsv(merged)], { type: "text/csv" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = "import-errors.csv";
      link.click();
      URL.revokeObjectURL(url);
    }
  }

  return (
    <div className="space-y-6">
      <label
        className="block rounded-lg border border-dashed border-border p-8 text-center text-sm"
        onDragOver={(event) => event.preventDefault()}
        onDrop={(event) => {
          event.preventDefault();
          onFile(event.dataTransfer.files[0]);
        }}
      >
        Drop a CSV here or choose a file
        <input
          className="mt-3 block w-full text-sm"
          type="file"
          accept=".csv,text/csv"
          aria-label="CSV file"
          onChange={(event) => onFile(event.target.files?.[0])}
        />
      </label>

      {headers.length > 0 ? (
        <fieldset className="grid gap-4 sm:grid-cols-2">
          <legend className="mb-2 text-sm font-medium">Column mapping</legend>
          <Field label="Date" value={date} options={headers} onChange={setDate} />
          <Field label="Description" value={description} options={headers} onChange={setDescription} />
          <Field label="Amount" value={amount} options={["", ...headers]} onChange={setAmount} />
          <Field label="Debit" value={debit} options={["", ...headers]} onChange={setDebit} />
          <Field label="Credit" value={credit} options={["", ...headers]} onChange={setCredit} />
          <Field label="Category" value={category} options={["", ...headers]} onChange={setCategory} />
          <label className="space-y-2 text-sm">
            <Label>Date format</Label>
            <select className="h-10 w-full rounded-md border border-input bg-background px-3" value={dateFormat} onChange={(event) => setDateFormat(event.target.value as CsvDateFormat)}>
              <option value="iso">ISO (YYYY-MM-DD)</option>
              <option value="dmy">DD/MM/YYYY</option>
              <option value="mdy">MM/DD/YYYY</option>
            </select>
          </label>
          <label className="space-y-2 text-sm">
            <Label htmlFor="currency">Currency</Label>
            <input id="currency" className="h-10 w-full rounded-md border border-input bg-background px-3" value={currency} maxLength={3} onChange={(event) => setCurrency(event.target.value.toUpperCase())} />
          </label>
        </fieldset>
      ) : null}

      {preview ? (
        <>
          <p className="text-sm text-muted-foreground">
            Ready {preview.rows.length}. File errors {preview.errors.length}. Showing the first 20 parsed rows.
          </p>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <caption className="sr-only">Import preview</caption>
              <thead>
                <tr className="border-b border-border text-muted-foreground">
                  <th className="py-2">Date</th>
                  <th>Description</th>
                  <th>Cents</th>
                  <th>Category</th>
                </tr>
              </thead>
              <tbody>
                {preview.rows.slice(0, 20).map((row) => (
                  <tr key={row.dedupeHash} className="border-b border-border">
                    <td className="py-2">{row.occurredOn}</td>
                    <td>{row.description}</td>
                    <td>{row.amountCents}</td>
                    <td>{row.category ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Button type="button" disabled={pending} onClick={() => void onImport()}>
            {pending ? "Importing" : "Import rows"}
          </Button>
        </>
      ) : null}
      {message ? <p className="text-sm">{message}</p> : null}
    </div>
  );
}

function Field({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: string;
  options: string[];
  onChange: (value: string) => void;
}) {
  const id = `map-${label.toLowerCase()}`;
  return (
    <label className="space-y-2 text-sm" htmlFor={id}>
      <Label htmlFor={id}>{label}</Label>
      <select id={id} className="h-10 w-full rounded-md border border-input bg-background px-3" value={value} onChange={(event) => onChange(event.target.value)}>
        {options.map((option) => (
          <option key={option || "none"} value={option}>
            {option || "Not mapped"}
          </option>
        ))}
      </select>
    </label>
  );
}
