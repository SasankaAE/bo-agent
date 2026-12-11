import type { UIMessage } from "ai";
import { guardTenantPage } from "@/actions/tenant";
import { ChatScreen } from "@/components/chat-screen";
import { createClient } from "@/lib/supabase/server";

export default async function ChatPage({ searchParams }: { searchParams: Promise<{ id?: string }> }) {
  const context = await guardTenantPage();
  const params = await searchParams;
  const supabase = await createClient();
  const { data: runs } = await supabase
    .from("agent_runs")
    .select("id, summary")
    .eq("tenant_id", context.tenantId)
    .eq("kind", "chat")
    .order("created_at", { ascending: false })
    .limit(20);
  const selected = runs?.find((run) => run.id === params.id);
  let initialMessages: UIMessage[] = [];
  if (selected) {
    const { data: messages } = await supabase
      .from("agent_messages")
      .select("id, role, content")
      .eq("tenant_id", context.tenantId)
      .eq("run_id", selected.id)
      .order("created_at", { ascending: true });
    initialMessages = (messages ?? []).flatMap((message) =>
      message.role === "user" || message.role === "assistant"
        ? [{ id: message.id, role: message.role, parts: [{ type: "text" as const, text: message.content }] }]
        : [],
    );
  }

  return (
    <ChatScreen
      conversationId={selected?.id ?? crypto.randomUUID()}
      initialMessages={initialMessages}
      history={(runs ?? []).map((run) => ({ id: run.id, summary: run.summary }))}
    />
  );
}
