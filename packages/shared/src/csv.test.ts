import { describe, expect, it } from "vitest";
import { errorsToCsv, normalizeCsvRecords } from "./csv";

describe("csv import", () => {
  it("parses dates, debit and credit columns, and duplicate rows", () => {
    const { rows, errors } = normalizeCsvRecords(
      [
        { Date: "01/03/2026", Memo: "Cafe", Debit: "4.50", Credit: "" },
        { Date: "03/01/2026", Memo: "Pay", Debit: "", Credit: "(10.00)" },
        { Date: "01/03/2026", Memo: "Cafe", Debit: "4.50", Credit: "" },
        { Date: "not-a-date", Memo: "Bad", Debit: "1.00", Credit: "" },
        { Date: "02/03/2026", Memo: "Both", Debit: "1.00", Credit: "2.00" },
      ],
      { date: "Date", description: "Memo", debit: "Debit", credit: "Credit", dateFormat: "dmy" },
    );

    expect(rows[0]).toMatchObject({ occurredOn: "2026-03-01", amountCents: -450, description: "Cafe" });
    expect(rows[1]).toMatchObject({ occurredOn: "2026-01-03", amountCents: 1000 });
    expect(errors.map((error) => error.field)).toEqual(["row", "date", "amount"]);
    expect(errorsToCsv(errors)).toContain("row,field,message");
  });

  it("accepts ISO and US dates and a single amount column", () => {
    const iso = normalizeCsvRecords(
      [{ When: "2026-04-05", What: "Rent", Amount: "-1,200.00", Category: "Housing" }],
      { date: "When", description: "What", amount: "Amount", category: "Category", dateFormat: "iso" },
    );
    expect(iso.rows[0]).toMatchObject({
      occurredOn: "2026-04-05",
      amountCents: -120000,
      category: "Housing",
      categorySource: "import",
    });

    const us = normalizeCsvRecords([{ When: "04/05/2026", What: "Snack", Amount: "3.5" }], {
      date: "When",
      description: "What",
      amount: "Amount",
      dateFormat: "mdy",
    });
    expect(us.rows[0]?.occurredOn).toBe("2026-04-05");
    expect(us.rows[0]?.amountCents).toBe(350);
  });
});
