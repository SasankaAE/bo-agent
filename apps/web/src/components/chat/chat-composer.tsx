"use client";

import { Loader2, Send, Square } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Textarea } from "@/components/ui/textarea";

export function ChatComposer({
  draft,
  busy,
  readOnly,
  awaitingTool,
  onDraftChange,
  onSend,
  onStop,
}: {
  draft: string;
  busy: boolean;
  readOnly: boolean;
  awaitingTool?: boolean;
  onDraftChange: (value: string) => void;
  onSend: () => void;
  onStop: () => void;
}) {
  return (
    <div className="z-10 shrink-0 border-t border-border bg-background px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3">
      <Card className="mx-auto max-w-3xl gap-0 p-2 shadow-sm">
        <form
          className="flex items-end gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            onSend();
          }}
        >
          <label className="sr-only" htmlFor="chat-message">
            Message
          </label>
          <Textarea
            id="chat-message"
            value={draft}
            disabled={readOnly || awaitingTool}
            rows={1}
            onChange={(event) => onDraftChange(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.shiftKey) {
                event.preventDefault();
                onSend();
              }
            }}
            placeholder={
              readOnly
                ? "Viewers can read this workspace only."
                : awaitingTool
                  ? "Answer the questions above to continue…"
                  : "Ask about your budget…"
            }
            className="max-h-40 min-h-11 flex-1 resize-none border-0 bg-transparent shadow-none focus-visible:ring-0"
          />
          {busy ? (
            <Button type="button" variant="outline" size="icon" className="size-10 shrink-0" onClick={onStop} aria-label="Stop generating">
              <Square className="size-4" />
            </Button>
          ) : (
            <Button
              type="submit"
              size="icon"
              className="size-10 shrink-0"
              disabled={readOnly || awaitingTool || !draft.trim()}
              aria-label="Send message"
            >
              {busy ? <Loader2 className="size-4 animate-spin" /> : <Send className="size-4" />}
            </Button>
          )}
        </form>
      </Card>
      <p className="mx-auto mt-2 max-w-3xl text-center text-xs text-muted-foreground">Changes need your approval before they apply to your budget.</p>
    </div>
  );
}