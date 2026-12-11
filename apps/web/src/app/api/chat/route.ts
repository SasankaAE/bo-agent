import type { UIMessage } from "ai";
import { z } from "zod";
import { completeObject, recordUsage, streamChat, supabaseAgentStore } from "@bo/agents";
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
      return Response.json({ error: "That chat message is too large." }, { status: 400 });
    }
    const messages = parsed.data.messages.filter(isUiMessage);
    if (messages.length === 0 || messages.some((message) => textOf(message).length > 4_000)) {
      return Response.json({ error: "Send a shorter message." }, { status: 400 });
    }

    const supabase = await createClient();
    const db = supabaseAgentStore(supabase, context.tenantId, context.user.id);
    const result = await streamChat(
      {
        tenantId: context.tenantId,
        userId: context.user.id,
        role: context.role,
        today: new Date().toISOString().slice(0, 10),
        db,
        completeObject,
      },
      messages,
      request.signal,
    );

    return result.toUIMessageStreamResponse({
      originalMessages: messages,
      onError: (error) => {
        console.error("chat_error", error instanceof Error ? error.name : "error");
        return "The analyst could not finish that reply. Try again.";
      },
      onFinish: async ({ messages: finished, isAborted }) => {
        if (isAborted) return;
        const usage = await result.totalUsage;
        recordUsage(
          { tenantId: context.tenantId, userId: context.user.id, role: context.role, today: "", db },
          { name: "chat", inputTokens: usage.inputTokens ?? 0, outputTokens: usage.outputTokens ?? 0 },
        );
        const lastUser = [...finished].reverse().find((message) => message.role === "user");
        const lastAssistant = [...finished].reverse().find((message) => message.role === "assistant");
        const run = await db.insertRun({
          kind: "chat",
          summary: textOf(lastUser ?? { id: "", role: "user", parts: [] }).slice(0, 160),
          inputTokens: usage.inputTokens ?? 0,
          outputTokens: usage.outputTokens ?? 0,
        });
        if (lastUser) await db.insertMessage(run.id, "user", textOf(lastUser));
        if (lastAssistant) await db.insertMessage(run.id, "assistant", textOf(lastAssistant));
      },
    });
  } catch (error) {
    if (error instanceof TenantAccessError) {
      const status = error.code === "UNAUTHENTICATED" ? 401 : 403;
      return Response.json({ error: status === 401 ? "Sign in required." : "Choose a workspace first." }, { status });
    }
    console.error("chat_error", error instanceof Error ? error.name : "error");
    return Response.json({ error: "The analyst could not finish that reply. Try again." }, { status: 500 });
  }
}
