import type { UIMessage } from "ai";
import { z } from "zod";
import { activeChatModelId, agentEngine, anthropicModelId, completeObject, guardOutput, sanitizeUntrusted, streamChat, supabaseAgentStore } from "@bo/agents";
import { LimitError } from "@bo/shared";
import { insertUsageEvent } from "@/inngest/admin-db";
import { AppError, errorResponse, reportError } from "@/lib/errors";

function supabaseFailureMessage(error: { message?: string; code?: string; details?: string }): string {
  const parts = [error.message, error.details, error.code].filter(Boolean).join(" ");
  if (parts.includes("chat_threads") || error.code === "42P01" || error.code === "PGRST205") {
    return "Chat needs database migration 0011_conversational_budget on this Supabase project (chat_threads is missing).";
  }
  return "That conversation could not be opened.";
}
import { enforceModelLimit } from "@/lib/quota";
import { isChatStreamAbort } from "@/lib/chat/abort";
import { chatTiming } from "@/lib/chat/timing";
import { createClient } from "@/lib/supabase/server";
import { getTenantContext, TenantAccessError } from "@/lib/tenant";

export const runtime = "nodejs";
export const maxDuration = 60;
export const preferredRegion = "bom1";

const bodySchema = z.object({
  id: z.string().uuid(),
  messages: z.array(z.unknown()).min(1).max(40),
});

function isUiMessage(value: unknown): value is UIMessage {
  if (!value || typeof value !== "object") return false;
  const message = value as { role?: unknown; parts?: unknown };
  return (message.role === "user" || message.role === "assistant" || message.role === "system") && Array.isArray(message.parts);
}

function textOf(message: UIMessage): string {
  return message.parts
    .flatMap((part) => (part.type === "text" ? [part.text] : []))
    .join("\n")
    .slice(0, 8000);
}

export async function POST(request: Request) {
  const started = Date.now();
  try {
    const context = await getTenantContext();
    chatTiming("auth", { ms: Date.now() - started, tenantId: context.tenantId });
    const json: unknown = await request.json();
    const parsed = bodySchema.safeParse(json);
    if (!parsed.success || JSON.stringify(parsed.data.messages).length > 80_000) {
      return errorResponse(new AppError("VALIDATION", "That chat message is too large."));
    }
    const messages = parsed.data.messages.filter(isUiMessage);
    if (messages.length === 0 || messages.some((message) => sanitizeUntrusted(textOf(message), 4_001).text.length > 4_000)) {
      return errorResponse(new AppError("VALIDATION", "Send a shorter message."));
    }

    const quotaStarted = Date.now();
    await enforceModelLimit(context.tenantId, context.user.id, "request");
    chatTiming("quota", { ms: Date.now() - quotaStarted, tenantId: context.tenantId });
    const supabase = await createClient();
    const db = supabaseAgentStore(supabase, context.tenantId, context.user.id);
    const agent = {
      tenantId: context.tenantId,
      userId: context.user.id,
      role: context.role,
      today: new Date().toISOString().slice(0, 10),
      threadId: parsed.data.id,
      runId: "",
      db,
      run: { startedAt: Date.now(), calls: {}, proposals: 0 },
      beforeModel: () => enforceModelLimit(context.tenantId, context.user.id, "request"),
      persistUsage: (usage: { name: string; inputTokens: number; outputTokens: number }) =>
        insertUsageEvent(context.tenantId, {
          userId: context.user.id,
          kind: usage.name,
          model: activeChatModelId(),
          inputTokens: usage.inputTokens,
          outputTokens: usage.outputTokens,
        }),
      completeObject: (request: Parameters<typeof completeObject>[0]) =>
        completeObject({
          ...request,
          beforeModel: () => enforceModelLimit(context.tenantId, context.user.id, "request"),
          onUsage: (usage) =>
            insertUsageEvent(context.tenantId, {
              userId: context.user.id,
              kind: request.name,
              model: request.modelId ?? anthropicModelId(),
              inputTokens: usage.inputTokens,
              outputTokens: usage.outputTokens,
            }),
        }),
    };
    const anchor = [...messages].reverse().find((message) => message.role === "user") ?? messages[0];
    const summary = (anchor ? textOf(anchor) : "").slice(0, 160) || "Budget chat";
    const thread = await supabase.from("chat_threads").upsert(
      {
        id: parsed.data.id,
        tenant_id: context.tenantId,
        user_id: context.user.id,
        title: summary.slice(0, 80),
      },
      { onConflict: "id" },
    );
    if (thread.error) {
      reportError(thread.error, { route: "chat", stage: "thread_upsert" });
      return errorResponse(new AppError("PROVIDER_ERROR", supabaseFailureMessage(thread.error)));
    }
    const run = await db.insertRun({
      kind: "chat",
      summary,
      inputTokens: 0,
      outputTokens: 0,
      threadId: parsed.data.id,
      status: "running",
    });
    agent.runId = run.id;
    if (agentEngine() === "langgraph") {
      const { assertThreadAccess } = await import("@bo/agents/graph");
      const { graphChatResponse } = await import("@/lib/chat/graph-stream");
      const owned = await supabase.from("chat_threads").select("tenant_id, user_id").eq("id", parsed.data.id).maybeSingle();
      const access = assertThreadAccess({
        row: owned.data,
        tenantId: context.tenantId,
        userId: context.user.id,
        role: context.role,
      });
      if (!access.ok) return errorResponse(new AppError("NOT_FOUND", "That conversation was not found."));
      return graphChatResponse({
        messages,
        tenantId: context.tenantId,
        userId: context.user.id,
        role: context.role,
        threadId: parsed.data.id,
        runId: run.id,
        store: db,
        supabase,
        started,
        signal: request.signal,
      });
    }
    const streamStarted = Date.now();
    const result = await streamChat(agent, messages, request.signal);
    chatTiming("stream_open", { ms: Date.now() - streamStarted, tenantId: context.tenantId, runId: run.id });

    return result.toUIMessageStreamResponse({
      originalMessages: messages,
      onError: (error) => {
        if (isChatStreamAbort(error)) return "";
        reportError(error, { route: "chat" });
        return "The analyst could not finish that reply. Try again.";
      },
      onFinish: async ({ messages: finished, isAborted }) => {
        const usage = await result.totalUsage;
        const proposals = agent.run?.proposals ?? 0;
        await db.updateRun(run.id, {
          status: isAborted ? "aborted" : "completed",
          inputTokens: usage.inputTokens ?? 0,
          outputTokens: usage.outputTokens ?? 0,
        });
        chatTiming("finish", {
          ms: Date.now() - started,
          tenantId: context.tenantId,
          runId: run.id,
          aborted: Boolean(isAborted),
          inputTokens: usage.inputTokens ?? 0,
          outputTokens: usage.outputTokens ?? 0,
          cachedTokens: usage.cachedInputTokens ?? 0,
        });
        if (isAborted) return;
        const lastUser = [...finished].reverse().find((message) => message.role === "user");
        const lastAssistant = [...finished].reverse().find((message) => message.role === "assistant");
        if (lastUser) {
          await db.insertMessage(run.id, "user", guardOutput(textOf(lastUser), 0), { threadId: parsed.data.id });
        }
        if (lastAssistant) {
          const text = guardOutput(textOf(lastAssistant), proposals);
          const parts = JSON.stringify(lastAssistant.parts);
          await db.insertMessage(run.id, "assistant", text || "Working on the budget.", {
            threadId: parsed.data.id,
            parts: parts.length <= 12_000 ? lastAssistant.parts : undefined,
          });
        }
      },
    });
  } catch (error) {
    if (isChatStreamAbort(error)) {
      return new Response(null, { status: 499 });
    }
    if (error instanceof TenantAccessError) {
      return errorResponse(new AppError(error.code === "UNAUTHENTICATED" ? "UNAUTHENTICATED" : "FORBIDDEN"));
    }
    if (error instanceof LimitError) {
      return errorResponse(new AppError(error.code, error.message, error.resetAt));
    }
    reportError(error, { route: "chat" });
    return errorResponse(new AppError("PROVIDER_ERROR"));
  }
}
