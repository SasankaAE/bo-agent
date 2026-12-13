"use client";

import type { ReactNode } from "react";
import { PANEL_LAYOUT_COOKIE } from "@/lib/panel/constants";
import { Drawer, DrawerContent } from "@/components/ui/drawer";
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from "@/components/ui/resizable";
import { Sheet, SheetContent } from "@/components/ui/sheet";
import { useIsMobile } from "@/hooks/use-mobile";
import { useMediaQuery } from "@/hooks/use-media-query";
import { useShell } from "./shell-context";
import { PanelChrome } from "@/components/panel/panel-chrome";

function readLayoutCookie(): number[] | undefined {
  if (typeof document === "undefined") return undefined;
  const match = document.cookie.match(new RegExp(`${PANEL_LAYOUT_COOKIE}=([^;]+)`));
  if (!match?.[1]) return undefined;
  try {
    const parsed = JSON.parse(decodeURIComponent(match[1])) as number[];
    return Array.isArray(parsed) && parsed.length === 2 ? parsed : undefined;
  } catch {
    return undefined;
  }
}

export function ChatLayout({ panel, children }: { panel: ReactNode; children: ReactNode }) {
  const shell = useShell();
  const isMobile = useIsMobile();
  const isLg = useMediaQuery("(min-width: 1024px)");
  const saved = readLayoutCookie();

  if (!shell.isChatRoute) {
    return <div className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto">{children}</div>;
  }

  const panelBody = <PanelChrome>{panel}</PanelChrome>;
  const chatMain = <div className="flex h-full min-h-0 flex-col overflow-hidden">{children}</div>;

  if (isLg) {
    return (
      <ResizablePanelGroup direction="horizontal" className="h-full min-h-0 flex-1 overflow-hidden">
        <ResizablePanel defaultSize={saved?.[0] ?? 62} minSize={40} className="min-h-0">
          {chatMain}
        </ResizablePanel>
        {shell.panelOpen ? (
          <>
            <ResizableHandle withHandle className="hidden lg:flex" />
            <ResizablePanel defaultSize={saved?.[1] ?? 38} minSize={24} maxSize={48} collapsible collapsedSize={0} className="min-h-0">
              <div className="flex h-full min-h-0 flex-col overflow-hidden border-l border-border bg-card">{panelBody}</div>
            </ResizablePanel>
          </>
        ) : null}
      </ResizablePanelGroup>
    );
  }

  return (
    <div className="relative h-full min-h-0 flex-1 overflow-hidden">
      {chatMain}
      {isMobile ? (
        <Drawer open={shell.panelOpen} onOpenChange={shell.setPanelOpen}>
          <DrawerContent className="max-h-[85dvh]">
            <div className="overflow-y-auto">{panelBody}</div>
          </DrawerContent>
        </Drawer>
      ) : (
        <Sheet open={shell.panelOpen} onOpenChange={shell.setPanelOpen}>
          <SheetContent side="right" className="w-full max-w-md p-0">
            {panelBody}
          </SheetContent>
        </Sheet>
      )}
    </div>
  );
}