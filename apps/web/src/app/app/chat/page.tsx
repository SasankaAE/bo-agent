import { redirect } from "next/navigation";

export default async function LegacyChatPage({ searchParams }: { searchParams: Promise<{ id?: string }> }) {
  const params = await searchParams;
  if (params.id) redirect(`/app/chat/${params.id}`);
  redirect("/app");
}