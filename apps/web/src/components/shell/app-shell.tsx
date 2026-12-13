"use client";

import type { ReactNode } from "react";
import { usePathname } from "next/navigation";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { SidebarInset, SidebarProvider } from "@/components/ui/sidebar";
import type { GroupedThreads } from "@/lib/chat/threads";
import { AppHeader } from "./app-header";
import { AppSidebar } from "./app-sidebar";
import { ChatLayout } from "./chat-layout";
import { ShellProvider } from "./shell-context";
import type { ShellMembership } from "./types";

function chatRoute(pathname: string): boolean {
  return pathname === "/app" || pathname.startsWith("/app/chat/");
}

export function AppShell({
  email,
  activeTenantId,
  memberships,
  role,
  canApprove,
  planName,
  pendingProposals,
  billingWarning,
  threads,
  panel,
  children,
}: {
  email: string;
  activeTenantId: string | null;
  memberships: ShellMembership[];
  role: string;
  canApprove: boolean;
  planName: "free" | "pro";
  pendingProposals: number;
  billingWarning: string | null;
  threads: GroupedThreads;
  panel: ReactNode;
  children: ReactNode;
}) {
  const pathname = usePathname();
  const isChatRoute = chatRoute(pathname);

  return (
    <ShellProvider
      value={{
        email,
        activeTenantId,
        memberships,
        role,
        canApprove,
        planName,
        pendingProposals,
        billingWarning,
        threads,
        isChatRoute,
      }}
    >
      <SidebarProvider defaultOpen className="flex h-dvh max-h-dvh overflow-hidden">
        <AppSidebar />
        <SidebarInset className="flex h-full min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
          {billingWarning ? (
            <Alert variant="destructive" className="rounded-none border-x-0 border-t-0">
              <AlertDescription>{billingWarning}</AlertDescription>
            </Alert>
          ) : null}
          <AppHeader />
          <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
            <ChatLayout panel={panel}>{children}</ChatLayout>
          </div>
        </SidebarInset>
      </SidebarProvider>
    </ShellProvider>
  );
}