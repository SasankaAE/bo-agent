import type { UIMessage } from "ai";
import { z } from "zod";
import { anthropicModelId, completeObject, guardOutput, sanitizeUntrusted, streamChat, supabaseAgentStore } from "@bo/agents";
import { LimitError } from "@bo/shared";
import { insertUsageEvent } from "@/inngest/admin-db";
import { AppError, errorResponse, reportError } from "@/lib/errors";
import { enforceModelLimit } from "@/lib/quota";
import { createClient } from "@/lib/supabase/server";
import { getTenantContext, TenantAccessError } from "@/lib/tenant";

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
  try {
    const context = await getTenantContext();
    const json: unknown = await request.json();
    const parsed = bodySchema.safeParse(json);
    if (!parsed.success || JSON.stringify(parsed.data.messages).length > 80_000) {
      return errorResponse(new AppError("VALIDATION", "That chat message is too large."));
    }
    const messages = parsed.data.messages.filter(isUiMessage);
    if (messages.length === 0 || messages.some((message) => sanitizeUntrusted(textOf(message), 4_001).text.length > 4_000)) {
      return errorResponse(new AppError("VALIDATION", "Send a shorter message."));
    }

    await enforceModelLimit(context.tenantId, context.user.id, "request");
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
          model: anthropicModelId(),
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
              model: anthropicModelId(),
              inputTokens: usage.inputTokens,
              outputTokens: usage.outputTokens,
            }),
        }),
    };
    const summary = textOf([...messages].reverse().find((message) => message.role === "user") ?? messages[0]!).slice(0, 160) || "Budget chat";
    const thread = await supabase.from("chat_threads").upsert(
      {
        id: parsed.data.id,
        tenant_id: context.tenantId,
        user_id: context.user.id,
        title: summary.slice(0, 80),
      },
      { onConflict: "id" },
    );
    if (thread.error) return errorResponse(new AppError("VALIDATION", "That conversation could not be opened."));
    const run = await db.insertRun({
      kind: "chat",
      summary,
      inputTokens: 0,
      outputTokens: 0,
      threadId: parsed.data.id,
      status: "running",
    });
    agent.runId = run.id;
    const result = await streamChat(agent, messages, request.signal);

    return result.toUIMessageStreamResponse({
      originalMessages: messages,
      onError: (error) => {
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
