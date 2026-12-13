import type { UIMessage } from "ai";
import { guardTenantPage } from "@/actions/tenant";
import { ChatWorkspace } from "@/components/chat/chat-workspace";

export default async function ChatHomePage() {
  await guardTenantPage();
  const threadId = crypto.randomUUID();
  const initialMessages: UIMessage[] = [];
  return <ChatWorkspace threadId={threadId} initialMessages={initialMessages} promoteThread />;
}