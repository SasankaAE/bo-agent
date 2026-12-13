import { createClient } from "@/lib/supabase/server";

export type ThreadSummary = {
  id: string;
  title: string;
  updatedAt: string;
};

export type GroupedThreads = {
  today: ThreadSummary[];
  yesterday: ThreadSummary[];
  previousWeek: ThreadSummary[];
  older: ThreadSummary[];
};

function dayKey(iso: string): string {
  return iso.slice(0, 10);
}

export function groupThreads(threads: ThreadSummary[], today: string): GroupedThreads {
  const yesterdayDate = new Date(`${today}T00:00:00Z`);
  yesterdayDate.setUTCDate(yesterdayDate.getUTCDate() - 1);
  const yesterday = yesterdayDate.toISOString().slice(0, 10);
  const weekStartDate = new Date(`${today}T00:00:00Z`);
  weekStartDate.setUTCDate(weekStartDate.getUTCDate() - 7);
  const weekStart = weekStartDate.toISOString().slice(0, 10);
  const groups: GroupedThreads = { today: [], yesterday: [], previousWeek: [], older: [] };
  for (const thread of threads) {
    const key = dayKey(thread.updatedAt);
    if (key === today) groups.today.push(thread);
    else if (key === yesterday) groups.yesterday.push(thread);
    else if (key >= weekStart) groups.previousWeek.push(thread);
    else groups.older.push(thread);
  }
  return groups;
}

export async function listChatThreads(tenantId: string, userId: string): Promise<ThreadSummary[]> {
  const supabase = await createClient();
  const result = await supabase
    .from("chat_threads")
    .select("id, title, updated_at")
    .eq("tenant_id", tenantId)
    .eq("user_id", userId)
    .order("updated_at", { ascending: false })
    .limit(40);
  if (result.error) return [];
  return (result.data ?? []).map((row) => ({
    id: row.id,
    title: row.title || "Chat",
    updatedAt: row.updated_at,
  }));
}

export async function loadThreadMessages(tenantId: string, threadId: string) {
  const supabase = await createClient();
  const { data: messages } = await supabase
    .from("agent_messages")
    .select("id, role, content, parts")
    .eq("tenant_id", tenantId)
    .eq("thread_id", threadId)
    .order("created_at", { ascending: true });
  return messages ?? [];
}