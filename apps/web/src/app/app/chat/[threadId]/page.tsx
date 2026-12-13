import type { UIMessage } from "ai";
import { notFound } from "next/navigation";
import { z } from "zod";
import { guardTenantPage } from "@/actions/tenant";
import { ChatWorkspace } from "@/components/chat/chat-workspace";
import { loadThreadMessages } from "@/lib/chat/threads";

function partsOf(content: string, parts: unknown): UIMessage["parts"] {
  if (Array.isArray(parts) && parts.length > 0) return parts as UIMessage["parts"];
  return [{ type: "text", text: content }];
}

export default async function ThreadPage({ params }: { params: Promise<{ threadId: string }> }) {
  const context = await guardTenantPage();
  const { threadId } = await params;
  if (!z.string().uuid().safeParse(threadId).success) notFound();
  const rows = await loadThreadMessages(context.tenantId, threadId);
  const initialMessages: UIMessage[] = rows.flatMap((message) =>
    message.role === "user" || message.role === "assistant"
      ? [{ id: message.id, role: message.role, parts: partsOf(message.content, message.parts) }]
      : [],
  );

  return <ChatWorkspace threadId={threadId} initialMessages={initialMessages} />;
}