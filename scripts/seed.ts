import { readFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";
import type { Database } from "../packages/db/src/types";
import { importTransactions, type ImportCandidate } from "../packages/db/src/import-transactions";

function loadLocalEnv() {
  try {
    const text = readFileSync("apps/web/.env.local", "utf8");
    for (const line of text.split("\n")) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const eq = trimmed.indexOf("=");
      if (eq <= 0) continue;
      const key = trimmed.slice(0, eq);
      if (process.env[key] === undefined) process.env[key] = trimmed.slice(eq + 1);
    }
  } catch {
    // CI and local shells can export the variables directly.
  }
}

loadLocalEnv();

if (process.env.SEED_ENV === "production" || process.env.VERCEL_ENV === "production") {
  console.error("Refusing to seed a production environment.");
  process.exit(1);
}
if (process.env.ALLOW_DEMO_SEED !== "true") {
  console.error("Set ALLOW_DEMO_SEED=true to create the demo workspace.");
  process.exit(1);
}

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
const email = process.env.DEMO_EMAIL ?? "demo.budget.boagent@gmail.com";
const password = process.env.DEMO_PASSWORD;
if (!url || !anonKey || !serviceKey || !password) {
  console.error("Seed needs the Supabase URL, anon key, service role key, and DEMO_PASSWORD.");
  process.exit(1);
}

const budgetName = "August-November 2026";
const lines = [
  ["Housing", 480000],
  ["Food", 40000],
  ["Transport", 30000],
  ["Utilities", 20000],
  ["Health", 15000],
  ["Entertainment", 12000],
  ["Shopping", 25000],
  ["Savings", 50000],
] as const;

function dateFor(index: number): string {
  const month = 8 + (index % 4);
  const day = (index % 27) + 1;
  return `2026-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function candidates(): ImportCandidate[] {
  const rows: ImportCandidate[] = [];
  for (let index = 0; index < 395; index += 1) {
    const category = lines[index % lines.length]?.[0] ?? "Other";
    const base = category === "Food" || category === "Entertainment" ? 4500 : 1800;
    rows.push({
      row: index + 2,
      occurredOn: dateFor(index),
      description: `${category} purchase ${index + 1}`,
      amountCents: -(base + (index % 17) * 25),
      currency: "USD",
      category,
      categorySource: "import",
    });
  }
  for (let copy = 0; copy < 5; copy += 1) {
    const source = rows[copy];
    if (!source) continue;
    rows.push({ ...source, row: 397 + copy });
  }
  return rows;
}

async function main() {
  const admin = createClient<Database>(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const user = createClient<Database>(url, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  let signedIn = await user.auth.signInWithPassword({ email, password });
  if (signedIn.error) {
    const created = await admin.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: { display_name: "Demo" },
    });
    if (created.error) throw new Error(created.error.message);
    signedIn = await user.auth.signInWithPassword({ email, password });
  }
  if (signedIn.error || !signedIn.data.user) throw new Error(signedIn.error?.message ?? "Sign-in failed");

  const memberships = await user.from("memberships").select("tenant_id");
  if (memberships.error) throw new Error(memberships.error.message);
  const tenantIds = (memberships.data ?? []).map((row) => row.tenant_id);
  let tenantId = "";
  if (tenantIds.length > 0) {
    const tenants = await user.from("tenants").select("id, name").in("id", tenantIds);
    if (tenants.error) throw new Error(tenants.error.message);
    tenantId = tenants.data?.find((tenant) => tenant.name === "Demo household")?.id ?? "";
  }
  if (!tenantId) {
    const created = await user.rpc("create_tenant", { tenant_name: "Demo household" });
    if (created.error || !created.data) throw new Error(created.error?.message ?? "Could not create the demo workspace");
    tenantId = created.data;
  }

  const budgets = await user.from("budgets").select("id").eq("tenant_id", tenantId).eq("name", budgetName);
  if (budgets.error) throw new Error(budgets.error.message);
  if (!budgets.data?.length) {
    const budget = await user
      .from("budgets")
      .insert({
        tenant_id: tenantId,
        name: budgetName,
        period_start: "2026-08-01",
        period_end: "2026-11-30",
        currency: "USD",
        created_by: signedIn.data.user.id,
      })
      .select("id")
      .single();
    if (budget.error || !budget.data) throw new Error(budget.error?.message ?? "Could not create the demo budget");
    const insertedLines = await user.from("budget_lines").insert(
      lines.map(([category, amountCents]) => ({
        tenant_id: tenantId,
        budget_id: budget.data.id,
        category,
        amount_cents: amountCents,
        locked: category === "Housing",
      })),
    );
    if (insertedLines.error) throw new Error(insertedLines.error.message);
  }

  const result = await importTransactions(user, tenantId, signedIn.data.user.id, candidates(), "USD");
  console.log(
    `Demo seed finished. Inserted ${result.inserted}, duplicates ${result.duplicates}, errors ${result.errors.length}.`,
  );
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : "Seed failed";
  console.error(message);
  process.exit(1);
});
