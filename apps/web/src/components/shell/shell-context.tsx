"use client";

import { createContext, useContext, useMemo, useState, type ReactNode } from "react";
import type { GroupedThreads } from "@/lib/chat/threads";
import type { ShellMembership } from "./types";

type ShellContextValue = {
  email: string;
  memberships: ShellMembership[];
  activeTenantId: string | null;
  role: string;
  canApprove: boolean;
  planName: "free" | "pro";
  pendingProposals: number;
  billingWarning: string | null;
  threads: GroupedThreads;
  isChatRoute: boolean;
  panelOpen: boolean;
  setPanelOpen: (open: boolean) => void;
};

const ShellContext = createContext<ShellContextValue | null>(null);

export function ShellProvider({
  value,
  children,
}: {
  value: Omit<ShellContextValue, "panelOpen" | "setPanelOpen">;
  children: ReactNode;
}) {
  const [panelOpen, setPanelOpen] = useState(true);
  const context = useMemo(() => ({ ...value, panelOpen, setPanelOpen }), [value, panelOpen]);
  return <ShellContext.Provider value={context}>{children}</ShellContext.Provider>;
}

export function useShell() {
  const value = useContext(ShellContext);
  if (!value) throw new Error("ShellProvider is missing.");
  return value;
}