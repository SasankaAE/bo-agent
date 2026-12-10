"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";

export function ConfirmDialog({
  title,
  description,
  confirmLabel,
  action,
  hidden,
}: {
  title: string;
  description: string;
  confirmLabel: string;
  action: (formData: FormData) => void | Promise<unknown>;
  hidden: Record<string, string>;
}) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  return (
    <>
      <Button type="button" variant="destructive" size="sm" onClick={() => setOpen(true)}>
        Delete
      </Button>
      {open ? (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/60 p-4">
          <div role="dialog" aria-modal="true" aria-labelledby="confirm-title" className="w-full max-w-md rounded-lg border border-border bg-card p-5">
            <h2 id="confirm-title" className="text-lg font-medium">
              {title}
            </h2>
            <p className="mt-2 text-sm text-muted-foreground">{description}</p>
            <form
              action={async (formData) => {
                await action(formData);
                setOpen(false);
              }}
              className="mt-5 flex justify-end gap-2"
            >
              {Object.entries(hidden).map(([name, value]) => (
                <input key={name} type="hidden" name={name} value={value} />
              ))}
              <Button type="button" autoFocus variant="outline" onClick={() => setOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" variant="destructive">
                {confirmLabel}
              </Button>
            </form>
          </div>
        </div>
      ) : null}
    </>
  );
}
