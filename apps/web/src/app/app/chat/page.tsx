import type { UIMessage } from "ai";
import { canInvite } from "@bo/shared";
import { guardTenantPage } from "@/actions/tenant";
import { ChatScreen } from "@/components/chat-screen";
import { createClient } from "@/lib/supabase/server";

function partsOf(content: string, parts: unknown): UIMessage["parts"] {
  if (Array.isArray(parts) && parts.length > 0) return parts as UIMessage["parts"];
  return [{ type: "text", text: content }];
}

export default async function ChatPage({ searchParams }: { searchParams: Promise<{ id?: string }> }) {
  const context = await guardTenantPage();
  const params = await searchParams;
  const supabase = await createClient();
  const { data: threads } = await supabase
    .from("chat_threads")
    .select("id, title")
    .eq("tenant_id", context.tenantId)
    .order("updated_at", { ascending: false })
    .limit(20);
  const selected = threads?.find((thread) => thread.id === params.id);
  let initialMessages: UIMessage[] = [];
  if (selected) {
    const { data: messages } = await supabase
      .from("agent_messages")
      .select("id, role, content, parts")
      .eq("tenant_id", context.tenantId)
      .eq("thread_id", selected.id)
      .order("created_at", { ascending: true });
    initialMessages = (messages ?? []).flatMap((message) =>
      message.role === "user" || message.role === "assistant"
        ? [{ id: message.id, role: message.role, parts: partsOf(message.content, message.parts) }]
        : [],
    );
  }

  return (
    <ChatScreen
      conversationId={selected?.id ?? crypto.randomUUID()}
      initialMessages={initialMessages}
      history={(threads ?? []).map((thread) => ({ id: thread.id, summary: thread.title }))}
      canApprove={canInvite(context.role)}
    />
  );
}
