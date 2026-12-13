"use client";

import { useMemo, useState } from "react";
import { usePathname } from "next/navigation";
import { PanelRightOpen, Wallet } from "lucide-react";
import { renameChatThread } from "@/actions/threads";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SidebarTrigger } from "@/components/ui/sidebar";
import { toast } from "sonner";
import { useShell } from "./shell-context";

function threadIdFromPath(pathname: string): string | null {
  const match = pathname.match(/^\/app\/chat\/([^/]+)$/);
  return match?.[1] ?? null;
}

export function AppHeader() {
  const shell = useShell();
  const pathname = usePathname();
  const threadId = threadIdFromPath(pathname);
  const [editing, setEditing] = useState(false);
  const [titleDraft, setTitleDraft] = useState("");

  const title = useMemo(() => {
    if (!threadId) return "New chat";
    const all = [...shell.threads.today, ...shell.threads.yesterday, ...shell.threads.previousWeek, ...shell.threads.older];
    return all.find((row) => row.id === threadId)?.title || "Chat";
  }, [shell.threads, threadId]);

  if (!shell.isChatRoute) return null;

  return (
    <header className="z-20 flex h-14 shrink-0 items-center gap-2 border-b border-border bg-background px-3">
      <SidebarTrigger className="size-10" />
      <div className="min-w-0 flex-1">
        {editing && threadId ? (
          <Input
            className="h-9 max-w-md"
            value={titleDraft}
            onChange={(event) => setTitleDraft(event.target.value)}
            onBlur={() => {
              setEditing(false);
              if (!threadId || titleDraft.trim() === title) return;
              void renameChatThread(threadId, titleDraft).then((result) => {
                if (!result.ok) toast.error(result.error.message);
              });
            }}
            onKeyDown={(event) => {
              if (event.key === "Enter") event.currentTarget.blur();
              if (event.key === "Escape") setEditing(false);
            }}
            autoFocus
            aria-label="Thread title"
          />
        ) : (
          <button
            type="button"
            className="block max-w-full truncate text-left text-sm font-medium hover:underline"
            onClick={() => {
              if (!threadId) return;
              setTitleDraft(title);
              setEditing(true);
            }}
          >
            {title}
          </button>
        )}
      </div>
      <Badge variant="secondary" className="hidden capitalize sm:inline-flex">
        {shell.planName}
      </Badge>
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="min-h-10 lg:hidden"
        onClick={() => shell.setPanelOpen(!shell.panelOpen)}
        aria-expanded={shell.panelOpen}
        aria-label="Toggle budget panel"
      >
        <Wallet className="size-4" />
        <span className="sr-only sm:not-sr-only sm:ml-2">Budget</span>
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="hidden size-10 lg:inline-flex"
        onClick={() => shell.setPanelOpen(!shell.panelOpen)}
        aria-label={shell.panelOpen ? "Hide budget panel" : "Show budget panel"}
      >
        <PanelRightOpen />
      </Button>
    </header>
  );
}