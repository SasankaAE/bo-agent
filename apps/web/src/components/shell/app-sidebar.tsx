"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  CreditCard,
  FileStack,
  LayoutGrid,
  MessageSquarePlus,
  Receipt,
  Upload,
  Users,
} from "lucide-react";
import { signOut } from "@/actions/auth";
import { switchWorkspace } from "@/actions/tenant";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
} from "@/components/ui/sidebar";
import { useShell } from "./shell-context";
import { ThreadMenuItem } from "./thread-menu-item";
import { ThemeMenuItems } from "./theme-menu-items";

const workspaceLinks = [
  { href: "/app/budgets", label: "Budgets", icon: LayoutGrid },
  { href: "/app/transactions", label: "Transactions", icon: Receipt },
  { href: "/app/import", label: "Import", icon: Upload },
  { href: "/app/proposals", label: "Proposals", icon: FileStack },
  { href: "/app/settings/usage", label: "Usage", icon: Users },
  { href: "/app/settings/billing", label: "Billing", icon: CreditCard },
  { href: "/app/workspaces", label: "Workspaces", icon: Users },
] as const;

function ThreadGroups() {
  const { threads } = useShell();
  const groups = [
    { label: "Today", items: threads.today },
    { label: "Yesterday", items: threads.yesterday },
    { label: "Previous 7 days", items: threads.previousWeek },
    { label: "Older", items: threads.older },
  ];
  const hasAny = groups.some((group) => group.items.length > 0);

  if (!hasAny) {
    return (
      <p className="px-2 py-2 text-xs text-muted-foreground">No chats yet. Start one below.</p>
    );
  }

  return (
    <>
      {groups.map((group) =>
        group.items.length > 0 ? (
          <SidebarGroup key={group.label}>
            <SidebarGroupLabel>{group.label}</SidebarGroupLabel>
            <SidebarGroupContent>
              <SidebarMenu>
                {group.items.map((thread) => (
                  <ThreadMenuItem key={thread.id} id={thread.id} title={thread.title} />
                ))}
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
        ) : null,
      )}
    </>
  );
}

function WorkspaceSwitcher() {
  const shell = useShell();
  const router = useRouter();
  const active = shell.memberships.find((row) => row.tenantId === shell.activeTenantId);

  if (shell.memberships.length === 0) {
    return (
      <ButtonLink href="/app/workspaces" label="Create workspace" />
    );
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <SidebarMenuButton className="min-h-10 w-full data-[state=open]:bg-sidebar-accent">
          <div className="flex min-w-0 flex-1 flex-col items-start gap-0.5 text-left">
            <span className="truncate text-sm font-medium">{active?.name ?? "Workspace"}</span>
            <Badge variant="secondary" className="h-5 px-1.5 text-[10px] font-normal capitalize">
              {active?.role ?? shell.role}
            </Badge>
          </div>
        </SidebarMenuButton>
      </DropdownMenuTrigger>
      <DropdownMenuContent className="w-64" align="start" side="top">
        <DropdownMenuLabel>Workspaces</DropdownMenuLabel>
        <DropdownMenuRadioGroup
          value={shell.activeTenantId ?? undefined}
          onValueChange={(tenantId) => {
            const form = new FormData();
            form.set("tenantId", tenantId);
            void switchWorkspace(form).then(() => router.refresh());
          }}
        >
          {shell.memberships.map((membership) => (
            <DropdownMenuRadioItem key={membership.tenantId} value={membership.tenantId}>
              {membership.name}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild>
          <Link href="/app/workspaces">Create workspace</Link>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function ButtonLink({ href, label }: { href: string; label: string }) {
  return (
    <SidebarMenuButton asChild className="min-h-10">
      <Link href={href}>{label}</Link>
    </SidebarMenuButton>
  );
}

function UserMenu() {
  const shell = useShell();
  const initials = shell.email.slice(0, 2).toUpperCase();

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <SidebarMenuButton className="min-h-10">
          <Avatar className="size-7">
            <AvatarFallback className="text-xs">{initials}</AvatarFallback>
          </Avatar>
          <span className="truncate text-sm">{shell.email}</span>
        </SidebarMenuButton>
      </DropdownMenuTrigger>
      <DropdownMenuContent className="w-56" align="start" side="top">
        <DropdownMenuLabel className="truncate font-normal">{shell.email}</DropdownMenuLabel>
        <DropdownMenuSeparator />
        <ThemeMenuItems />
        <DropdownMenuSeparator />
        <DropdownMenuItem
          onSelect={() => {
            void signOut();
          }}
        >
          Sign out
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function AppSidebar() {
  const shell = useShell();

  return (
    <Sidebar collapsible="icon" className="border-r border-sidebar-border">
      <SidebarHeader className="gap-2 border-b border-sidebar-border p-2">
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton asChild className="min-h-10 text-base font-semibold">
              <Link href="/app">Bo</Link>
            </SidebarMenuButton>
          </SidebarMenuItem>
          <SidebarMenuItem>
            <SidebarMenuButton asChild className="min-h-10 bg-primary text-primary-foreground hover:bg-primary/90 hover:text-primary-foreground">
              <Link href="/app">
                <MessageSquarePlus />
                <span>New chat</span>
              </Link>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarHeader>
      <SidebarContent>
        <ScrollArea className="h-full px-1">
          <ThreadGroups />
        </ScrollArea>
        <SidebarGroup className="mt-auto border-t border-sidebar-border pt-2">
          <SidebarGroupLabel>Workspace</SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu>
              {workspaceLinks.map((link) => (
                <SidebarMenuItem key={link.href}>
                  <SidebarMenuButton asChild className="min-h-10" tooltip={link.label}>
                    <Link href={link.href}>
                      <link.icon />
                      <span>{link.label}</span>
                      {link.href === "/app/proposals" && shell.pendingProposals > 0 ? (
                        <Badge className="ml-auto">{shell.pendingProposals}</Badge>
                      ) : null}
                    </Link>
                  </SidebarMenuButton>
                </SidebarMenuItem>
              ))}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>
      <SidebarFooter className="gap-2 border-t border-sidebar-border p-2 pb-10">
        <SidebarMenu>
          <SidebarMenuItem>
            <WorkspaceSwitcher />
          </SidebarMenuItem>
          <SidebarMenuItem>
            <UserMenu />
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarFooter>
    </Sidebar>
  );
}