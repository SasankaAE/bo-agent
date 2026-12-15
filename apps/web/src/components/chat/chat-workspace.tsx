"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport, lastAssistantMessageIsCompleteWithToolCalls, type UIMessage } from "ai";
import { hasUnresolvedToolCalls } from "@/lib/chat/pending-tools";
import { ArrowDown, Sparkles } from "lucide-react";
import { applyProposal, decideProposal } from "@/actions/proposals";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { useShell } from "@/components/shell/shell-context";
import { toast } from "sonner";
import { ChatComposer } from "./chat-composer";
import { ChatMessages } from "./chat-messages";
import { starterPrompts } from "./tool-labels";

export function ChatWorkspace({
  threadId,
  initialMessages,
  promoteThread,
}: {
  threadId: string;
  initialMessages: UIMessage[];
  promoteThread?: boolean;
}) {
  const router = useRouter();
  const shell = useShell();
  const readOnly = shell.role === "viewer";
  const [draft, setDraft] = useState("");
  const [decisions, setDecisions] = useState<Record<string, string>>({});
  const [decisionErrors, setDecisionErrors] = useState<Record<string, string>>({});
  const [atBottom, setAtBottom] = useState(true);
  const bottomRef = useRef<HTMLDivElement>(null);
  const viewportRef = useRef<HTMLDivElement>(null);

  const { messages, sendMessage, setMessages, addToolOutput, status, stop, error, regenerate, clearError } = useChat({
    id: threadId,
    messages: initialMessages,
    transport: new DefaultChatTransport({ api: "/api/chat" }),
    experimental_throttle: 50,
    sendAutomaticallyWhen: lastAssistantMessageIsCompleteWithToolCalls,
  });
  const busy = status === "submitted" || status === "streaming";
  const awaitingTool = !busy && hasUnresolvedToolCalls(messages);

  useEffect(() => {
    if (!promoteThread) return;
    if (!messages.some((message) => message.role === "user")) return;
    const url = `/app/chat/${threadId}`;
    if (typeof window !== "undefined" && window.location.pathname !== url) {
      window.history.replaceState(window.history.state, "", url);
    }
  }, [messages, promoteThread, threadId]);

  useEffect(() => {
    if (!promoteThread || busy) return;
    if (!messages.some((message) => message.role === "user")) return;
    router.refresh();
  }, [busy, messages, promoteThread, router]);

  useEffect(() => {
    if (atBottom) bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, atBottom, busy]);

  const onScroll = useCallback(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    const distance = viewport.scrollHeight - viewport.scrollTop - viewport.clientHeight;
    setAtBottom(distance < 80);
  }, []);

  async function decide(id: string, decision: "approve" | "reject") {
    const result = decision === "approve" ? await applyProposal(id) : await decideProposal(id, "reject");
    if (!result.ok) {
      setDecisionErrors((current) => ({ ...current, [id]: result.error.message }));
      toast.error(result.error.message);
      return;
    }
    setDecisionErrors((current) => {
      const next = { ...current };
      delete next[id];
      return next;
    });
    setDecisions((current) => ({ ...current, [id]: result.data.status }));
    if (result.data.message || result.data.parts) {
      const parts = result.data.parts ?? [{ type: "text" as const, text: result.data.message ?? "" }];
      setMessages((current) => [...current, { id: crypto.randomUUID(), role: "assistant", parts }]);
    }
    toast.success(decision === "approve" ? "Budget plan approved" : "Proposal rejected");
    router.refresh();
  }

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col overflow-hidden">
      <div className="relative mx-auto flex h-full min-h-0 w-full max-w-3xl flex-1 flex-col overflow-hidden px-3">
        <div
          ref={viewportRef}
          className="scrollbar-none min-h-0 flex-1 overflow-x-hidden overflow-y-auto overscroll-contain"
          onScroll={onScroll}
        >
          {messages.length === 0 ? (
            <div className="flex min-h-full flex-col items-center justify-center gap-8 py-8 text-center">
              <div className="space-y-2">
                <div className="mx-auto flex size-12 items-center justify-center rounded-lg bg-primary/15 text-primary">
                  <Sparkles className="size-6" />
                </div>
                <h1 className="text-2xl font-semibold tracking-tight">Build your budget in conversation</h1>
                <p className="mx-auto max-w-md text-sm text-muted-foreground">
                  I ask a few structured questions, draft a plan with real math, and wait for your approval before anything is saved.
                </p>
              </div>
              <div className="grid w-full max-w-lg grid-cols-1 gap-2 sm:grid-cols-2">
                {starterPrompts.map((prompt) => (
                  <Card
                    key={prompt}
                    className="cursor-pointer shadow-none transition-colors hover:border-primary/40 hover:bg-muted/40"
                    onClick={() => {
                      if (readOnly) return;
                      void sendMessage({ text: prompt });
                    }}
                  >
                    <CardHeader className="p-4 text-left">
                      <CardTitle className="text-sm font-medium leading-snug">{prompt}</CardTitle>
                      <CardDescription className="text-xs">Tap to send</CardDescription>
                    </CardHeader>
                  </Card>
                ))}
              </div>
            </div>
          ) : (
            <ChatMessages
              messages={messages}
              canApprove={shell.canApprove}
              readOnly={readOnly}
              decisions={decisions}
              decisionErrors={decisionErrors}
              busy={busy}
              onDecide={decide}
              onAnswer={async (toolCallId, output) => {
                await addToolOutput({ tool: "ask_user", toolCallId, output });
              }}
            />
          )}
          {error ? (
            <Alert variant="destructive" className="mb-4">
              <AlertTitle>Something went wrong</AlertTitle>
              <AlertDescription className="space-y-2">
                <p>{error.message}</p>
                {error.message.toLowerCase().includes("allowance") || error.message.toLowerCase().includes("quota") ? (
                  <Button asChild variant="outline" size="sm">
                    <Link href="/app/settings/billing">Upgrade</Link>
                  </Button>
                ) : (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      clearError();
                      void regenerate();
                    }}
                  >
                    Retry
                  </Button>
                )}
              </AlertDescription>
            </Alert>
          ) : null}
          <div ref={bottomRef} />
        </div>
        {!atBottom && messages.length > 0 ? (
          <Button
            type="button"
            size="sm"
            variant="secondary"
            className="pointer-events-auto absolute bottom-3 left-1/2 z-10 -translate-x-1/2 shadow-md"
            onClick={() => {
              setAtBottom(true);
              bottomRef.current?.scrollIntoView({ behavior: "smooth" });
            }}
          >
            <ArrowDown className="size-4" />
            Jump to latest
          </Button>
        ) : null}
      </div>
      <ChatComposer
        draft={draft}
        busy={busy}
        readOnly={readOnly}
        awaitingTool={awaitingTool}
        onDraftChange={setDraft}
        onStop={() => stop()}
        onSend={() => {
          const text = draft.trim();
          if (!text || busy || readOnly || awaitingTool) return;
          setDraft("");
          setAtBottom(true);
          void sendMessage({ text });
        }}
      />
    </div>
  );
}