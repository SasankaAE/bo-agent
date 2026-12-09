import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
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
      if (process.env[key] === undefined) {
        process.env[key] = trimmed.slice(eq + 1);
      }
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
  if (!value) {
    throw new Error(`RLS tests need ${name}. Add it to apps/web/.env.local or the CI secret.`);
  }
  return value;
}

const tenantTables = [
  "tenants",
  "memberships",
  "categories",
  "audit_log",
  "usage_events",
  "subscriptions",
  "invites",
] as const;

describe("row level security", () => {
  const password = `Rls-${randomUUID()}`;
  const stamp = randomUUID().slice(0, 8);
  const emails = {
    a: `bo.rls.a.${stamp}@gmail.com`,
    b: `bo.rls.b.${stamp}@gmail.com`,
    viewer: `bo.rls.v.${stamp}@gmail.com`,
  };
  const userIds: string[] = [];
  const tenantIds: string[] = [];
  let admin: Client;
  let userA: Client;
  let userB: Client;
  let viewer: Client;
  let tenantA = "";
  let tenantB = "";
  let categoryId = "";
  let usageId = 0;

  beforeAll(async () => {
    admin = createClient<Database>(requireEnv("NEXT_PUBLIC_SUPABASE_URL", url), requireEnv("SUPABASE_SERVICE_ROLE_KEY", serviceKey), {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    async function createUser(email: string, displayName: string): Promise<Client> {
      const created = await admin.auth.admin.createUser({
        email,
        password,
        email_confirm: true,
        user_metadata: { display_name: displayName },
      });
      if (created.error || !created.data.user) {
        throw new Error(created.error?.message ?? "createUser failed");
      }
      userIds.push(created.data.user.id);
      const client = createClient<Database>(requireEnv("NEXT_PUBLIC_SUPABASE_URL", url), requireEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", anonKey), {
        auth: { persistSession: false, autoRefreshToken: false },
      });
      const signedIn = await client.auth.signInWithPassword({ email, password });
      if (signedIn.error) {
        throw new Error(signedIn.error.message);
      }
      return client;
    }

    userA = await createUser(emails.a, "User A");
    userB = await createUser(emails.b, "User B");
    viewer = await createUser(emails.viewer, "Viewer");

    const createdA = await userA.rpc("create_tenant", { tenant_name: `Alpha ${stamp}` });
    const createdB = await userB.rpc("create_tenant", { tenant_name: `Beta ${stamp}` });
    if (createdA.error || !createdA.data || createdB.error || !createdB.data) {
      throw new Error(createdA.error?.message ?? createdB.error?.message ?? "create_tenant failed");
    }
    tenantA = createdA.data;
    tenantB = createdB.data;
    tenantIds.push(tenantA, tenantB);

    const category = await userA
      .from("categories")
      .insert({ tenant_id: tenantA, name: "Rent", kind: "expense" })
      .select("id")
      .single();
    if (category.error || !category.data) {
      throw new Error(category.error?.message ?? "category insert failed");
    }
    categoryId = category.data.id;

    const usage = await admin
      .from("usage_events")
      .insert({ tenant_id: tenantA, name: "agent.run", quantity: 1 })
      .select("id")
      .single();
    if (usage.error || !usage.data) {
      throw new Error(usage.error?.message ?? "usage insert failed");
    }
    usageId = usage.data.id;

    const invite = await userA
      .from("invites")
      .insert({
        tenant_id: tenantA,
        email: emails.viewer,
        role: "viewer",
        invited_by: userIds[0],
      })
      .select("id")
      .single();
    if (invite.error || !invite.data) {
      throw new Error(invite.error?.message ?? "invite insert failed");
    }
    const accepted = await viewer.rpc("accept_invite", { invite_id: invite.data.id });
    if (accepted.error) {
      throw new Error(accepted.error.message);
    }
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

  it("hides every tenant-scoped table from the other tenant", async () => {
    const filters: Record<(typeof tenantTables)[number], { column: string; value: string | number }> = {
      tenants: { column: "id", value: tenantA },
      memberships: { column: "tenant_id", value: tenantA },
      categories: { column: "id", value: categoryId },
      audit_log: { column: "tenant_id", value: tenantA },
      usage_events: { column: "id", value: usageId },
      subscriptions: { column: "tenant_id", value: tenantA },
      invites: { column: "tenant_id", value: tenantA },
    };

    for (const table of tenantTables) {
      const filter = filters[table];
      const { data, error } = await userB.from(table).select("*").eq(filter.column, filter.value);
      expect(error, table).toBeNull();
      expect(data ?? [], table).toEqual([]);
    }
  });

  it("rejects cross-tenant inserts, updates, and deletes", async () => {
    const categoryBefore = await userA.from("categories").select("name").eq("id", categoryId).single();
    const inserted = await userB
      .from("categories")
      .insert({ tenant_id: tenantA, name: "Stolen", kind: "expense" });
    expect(inserted.error).toBeTruthy();

    await userB.from("categories").update({ name: "Hacked" }).eq("id", categoryId);
    const categoryAfter = await userA.from("categories").select("name").eq("id", categoryId).single();
    expect(categoryAfter.data?.name).toBe(categoryBefore.data?.name);

    await userB.from("categories").delete().eq("id", categoryId);
    const stillThere = await userA.from("categories").select("id").eq("id", categoryId).maybeSingle();
    expect(stillThere.data?.id).toBe(categoryId);

    const membershipInsert = await userB
      .from("memberships")
      .insert({ tenant_id: tenantA, user_id: userIds[1] ?? "", role: "member" });
    expect(membershipInsert.error).toBeTruthy();

    await userB.from("tenants").update({ name: "Taken" }).eq("id", tenantA);
    const tenantName = await userA.from("tenants").select("name").eq("id", tenantA).single();
    expect(tenantName.data?.name).toContain("Alpha");

    const auditUpdate = await userB.from("audit_log").update({ action: "tamper" }).eq("tenant_id", tenantA);
    expect(auditUpdate.error).toBeTruthy();
    const usageUpdate = await userB.from("usage_events").update({ name: "tamper" }).eq("id", usageId);
    expect(usageUpdate.error).toBeTruthy();
    const subscriptionUpdate = await userB
      .from("subscriptions")
      .update({ plan: "pro" })
      .eq("tenant_id", tenantA);
    expect(subscriptionUpdate.error).toBeTruthy();
  });

  it("lets a viewer read and blocks writes", async () => {
    const read = await viewer.from("categories").select("id").eq("id", categoryId);
    expect(read.error).toBeNull();
    expect(read.data?.map((row) => row.id)).toContain(categoryId);

    const inserted = await viewer
      .from("categories")
      .insert({ tenant_id: tenantA, name: "Viewer write", kind: "expense" });
    expect(inserted.error).toBeTruthy();

    await viewer.from("categories").update({ name: "Viewer edit" }).eq("id", categoryId);
    const unchanged = await userA.from("categories").select("name").eq("id", categoryId).single();
    expect(unchanged.data?.name).toBe("Rent");

    await viewer.from("categories").delete().eq("id", categoryId);
    const stillThere = await userA.from("categories").select("id").eq("id", categoryId).maybeSingle();
    expect(stillThere.data?.id).toBe(categoryId);
  });

  it("blocks updates and deletes of audit_log for the owner", async () => {
    const row = await userA.from("audit_log").select("id, action").eq("tenant_id", tenantA).limit(1).maybeSingle();
    expect(row.data?.id).toBeTruthy();
    const id = row.data?.id;
    const updated = await userA.from("audit_log").update({ action: "tamper" }).eq("id", id ?? -1);
    expect(updated.error).toBeTruthy();
    const removed = await userA.from("audit_log").delete().eq("id", id ?? -1);
    expect(removed.error).toBeTruthy();
    const still = await userA.from("audit_log").select("action").eq("id", id ?? -1).maybeSingle();
    expect(still.data?.action).toBe(row.data?.action);
  });

  it("blocks authenticated writes to usage_events and subscriptions", async () => {
    const usageInsert = await userA.from("usage_events").insert({ tenant_id: tenantA, name: "nope" });
    expect(usageInsert.error).toBeTruthy();
    const usageUpdate = await userA.from("usage_events").update({ name: "tamper" }).eq("id", usageId);
    expect(usageUpdate.error).toBeTruthy();
    const usageDelete = await userA.from("usage_events").delete().eq("id", usageId);
    expect(usageDelete.error).toBeTruthy();

    const planUpdate = await userA.from("subscriptions").update({ plan: "pro" }).eq("tenant_id", tenantA);
    expect(planUpdate.error).toBeTruthy();
    const planInsert = await userA.from("subscriptions").insert({ tenant_id: tenantB, plan: "pro" });
    expect(planInsert.error).toBeTruthy();
    const plan = await admin.from("subscriptions").select("plan").eq("tenant_id", tenantA).single();
    expect(plan.data?.plan).toBe("free");
  });

  it("gives the anon key nothing", async () => {
    const anon = createClient<Database>(requireEnv("NEXT_PUBLIC_SUPABASE_URL", url), requireEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", anonKey), {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    for (const table of tenantTables) {
      const read = await anon.from(table).select("*").limit(1);
      expect(read.error, table).toBeTruthy();
      expect(read.data ?? [], table).toEqual([]);
    }

    const write = await anon.from("categories").insert({ tenant_id: tenantA, name: "Anon", kind: "expense" });
    expect(write.error).toBeTruthy();
  });
});
