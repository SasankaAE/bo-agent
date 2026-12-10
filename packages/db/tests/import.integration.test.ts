import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { importTransactions } from "../src/import-transactions";
import type { Database } from "../src/types";

type Client = SupabaseClient<Database>;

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
    // CI provides the variables directly.
  }
}

loadLocalEnv();

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

function requireEnv(name: string, value: string | undefined): string {
  if (!value) throw new Error(`Import tests need ${name}.`);
  return value;
}

describe("transaction import isolation", () => {
  const password = `Import-${randomUUID()}`;
  const stamp = randomUUID().slice(0, 8);
  const userIds: string[] = [];
  const tenantIds: string[] = [];
  let admin: Client;
  let userA: Client;
  let userB: Client;
  let tenantA = "";
  let userAId = "";

  const rows = [
    {
      row: 2,
      occurredOn: "2026-12-01",
      description: `Rent ${stamp}`,
      amountCents: -10000,
      currency: "USD" as const,
      category: "Housing",
      categorySource: "import" as const,
    },
    {
      row: 3,
      occurredOn: "2026-12-01",
      description: `Zero ${stamp}`,
      amountCents: 0,
      currency: "USD" as const,
      category: null,
      categorySource: null,
    },
    {
      row: 4,
      occurredOn: "2026-12-02",
      description: `Groceries ${stamp}`,
      amountCents: -2500,
      currency: "USD" as const,
      category: "Food",
      categorySource: "import" as const,
    },
  ];

  beforeAll(async () => {
    admin = createClient<Database>(requireEnv("NEXT_PUBLIC_SUPABASE_URL", url), requireEnv("SUPABASE_SERVICE_ROLE_KEY", serviceKey), {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    async function createUser(email: string): Promise<{ client: Client; id: string }> {
      const created = await admin.auth.admin.createUser({
        email,
        password,
        email_confirm: true,
        user_metadata: { display_name: email },
      });
      if (created.error || !created.data.user) throw new Error(created.error?.message ?? "createUser failed");
      userIds.push(created.data.user.id);
      const client = createClient<Database>(requireEnv("NEXT_PUBLIC_SUPABASE_URL", url), requireEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", anonKey), {
        auth: { persistSession: false, autoRefreshToken: false },
      });
      const signedIn = await client.auth.signInWithPassword({ email, password });
      if (signedIn.error) throw new Error(signedIn.error.message);
      return { client, id: created.data.user.id };
    }

    const first = await createUser(`bo.import.a.${stamp}@gmail.com`);
    const second = await createUser(`bo.import.b.${stamp}@gmail.com`);
    userA = first.client;
    userAId = first.id;
    userB = second.client;

    const createdA = await userA.rpc("create_tenant", { tenant_name: `Import A ${stamp}` });
    const createdB = await userB.rpc("create_tenant", { tenant_name: `Import B ${stamp}` });
    if (createdA.error || !createdA.data || createdB.error || !createdB.data) {
      throw new Error(createdA.error?.message ?? createdB.error?.message ?? "create_tenant failed");
    }
    tenantA = createdA.data;
    tenantIds.push(createdA.data, createdB.data);
  });

  afterAll(async () => {
    if (!admin) return;
    for (const tenantId of tenantIds) {
      await admin.from("tenants").delete().eq("id", tenantId);
    }
    for (const userId of userIds) {
      await admin.auth.admin.deleteUser(userId);
    }
  });

  it("inserts valid rows, reports bad rows, and skips duplicates", async () => {
    const first = await importTransactions(userA, tenantA, userAId, rows, "USD");
    expect(first.inserted).toBe(2);
    expect(first.duplicates).toBe(0);
    expect(first.errors).toHaveLength(1);
    expect(first.errors[0]?.field).toBe("amountCents");

    const second = await importTransactions(userA, tenantA, userAId, rows, "USD");
    expect(second.inserted).toBe(0);
    expect(second.duplicates).toBe(2);
    expect(second.errors).toHaveLength(1);

    const stored = await userA.from("transactions").select("id", { count: "exact", head: true }).eq("tenant_id", tenantA);
    expect(stored.count).toBe(2);
  });

  it("hides imported rows from another tenant", async () => {
    const visible = await userB.from("transactions").select("id").eq("tenant_id", tenantA);
    expect(visible.data ?? []).toEqual([]);
    await expect(importTransactions(userB, tenantA, userIds[1] ?? "", rows.slice(0, 1), "USD")).rejects.toThrow();
  });
});
