import { Ratelimit } from "@upstash/ratelimit";
import { Redis } from "@upstash/redis";
import { LimitError, effectivePlan, evaluateQuota, isPlanName, plans, type PlanName } from "@bo/shared";
import { readSubscription, sumUsage } from "@/inngest/admin-db";
import { AppError, reportError } from "@/lib/errors";
import { createClient } from "@/lib/supabase/server";

export function monthWindow(now: Date) {
  const from = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const to = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));
  return { from: from.toISOString(), to: to.toISOString(), resetAt: to.toISOString() };
}

function redis(): Redis | null {
  if (!process.env.UPSTASH_REDIS_REST_URL || !process.env.UPSTASH_REDIS_REST_TOKEN) return null;
  return Redis.fromEnv();
}

async function requestSubscription(tenantId: string) {
  const supabase = await createClient();
  const subscription = await supabase
    .from("subscriptions")
    .select("plan, status, current_period_end, grace_until")
    .eq("tenant_id", tenantId)
    .maybeSingle();
  if (subscription.error || !subscription.data) throw new Error("plan lookup failed");
  return subscription.data;
}

async function requestPlanAndUsage(tenantId: string, from: string, to: string) {
  const supabase = await createClient();
  const subscription = await requestSubscription(tenantId);
  const usage = await supabase.rpc("tenant_usage", { _tenant: tenantId, _from: from, _to: to });
  if (usage.error) throw new Error("quota lookup failed");
  return { subscription, rows: usage.data ?? [] };
}

export async function loadPlan(tenantId: string, now = new Date(), source: "request" | "job" = "job"): Promise<PlanName> {
  const row = source === "job" ? await readSubscription(tenantId) : await requestSubscription(tenantId);
  if (!row || !isPlanName(row.plan)) return "free";
  return effectivePlan(
    {
      plan: row.plan,
      status: row.status,
      currentPeriodEnd: row.current_period_end,
      graceUntil: row.grace_until,
    },
    now,
  );
}

export async function checkQuota(tenantId: string, now = new Date(), source: "request" | "job" = "request") {
  const window = monthWindow(now);
  try {
    const cache = redis();
    const key = `quota:${tenantId}:${window.from}`;
    let usage = null as { tokens: number; runs: number } | null;
    if (cache) {
      try {
        const cached = await cache.get<{ tokens: number; runs: number }>(key);
        if (cached && typeof cached.tokens === "number" && typeof cached.runs === "number") usage = cached;
      } catch (error) {
        reportError(error, { tenantId, step: "quota_cache" });
      }
    }
    const plan = source === "job"
      ? await loadPlan(tenantId, now, "job")
      : effectivePlan(
          await (async () => {
            const loaded = await requestPlanAndUsage(tenantId, window.from, window.to);
            if (!usage) {
              usage = loaded.rows.reduce(
                (sum, row) => ({
                  tokens: sum.tokens + Number(row.input_tokens) + Number(row.output_tokens),
                  runs: sum.runs + Number(row.runs),
                }),
                { tokens: 0, runs: 0 },
              );
            }
            return {
              plan: loaded.subscription.plan,
              status: loaded.subscription.status,
              currentPeriodEnd: loaded.subscription.current_period_end,
              graceUntil: loaded.subscription.grace_until,
            };
          })(),
          now,
        );
    if (!isPlanName(plan)) throw new Error("quota lookup failed");
    if (source === "job" && !usage) usage = await sumUsage(tenantId, window.from, window.to);
    if (!usage) throw new Error("quota lookup failed");
    if (cache) {
      try {
        await cache.set(key, usage, { ex: 60 });
      } catch (error) {
        reportError(error, { tenantId, step: "quota_cache_write" });
      }
    }
    return { ...evaluateQuota(plan, usage), resetAt: window.resetAt, plan };
  } catch (error) {
    reportError(error, { tenantId, step: "quota_lookup" });
    return { allowed: false, remaining: 0, reason: "Quota could not be checked.", resetAt: window.resetAt, plan: "free" as const };
  }
}

export async function requirePlan(tenantId: string, needed: "pro") {
  const plan = await loadPlan(tenantId, new Date(), "request");
  if (plan !== needed) {
    throw new AppError("FORBIDDEN", "Upgrade to Pro to use this.");
  }
}

export async function enforceModelLimit(tenantId: string, userId: string, source: "request" | "job" = "request") {
  const quota = await checkQuota(tenantId, new Date(), source);
  if (!quota.allowed) {
    throw new LimitError("QUOTA_EXCEEDED", quota.reason, quota.resetAt);
  }
  const rate = await rateLimit(tenantId, userId, quota.plan);
  if (!rate.allowed) {
    throw new LimitError("RATE_LIMITED", "Too many requests. Wait a moment and try again.", rate.resetAt);
  }
}

export async function rateLimit(tenantId: string, userId: string, plan: PlanName) {
  const resetAt = new Date(Date.now() + 60_000).toISOString();
  const client = redis();
  if (!client) {
    reportError(new Error("rate limit cache missing"), { tenantId, step: "rate_limit" });
    return { allowed: true, resetAt };
  }
  try {
    const limit = plans[plan].chatRpm;
    const limiter = new Ratelimit({ redis: client, limiter: Ratelimit.slidingWindow(limit, "60 s"), prefix: "bo" });
    const tenant = await limiter.limit(`tenant:${tenantId}`);
    const user = await limiter.limit(`user:${tenantId}:${userId || "job"}`);
    const allowed = tenant.success && user.success;
    const reset = Math.max(tenant.reset, user.reset);
    return { allowed, resetAt: new Date(reset).toISOString() };
  } catch (error) {
    reportError(error, { tenantId, step: "rate_limit" });
    return { allowed: true, resetAt };
  }
}
