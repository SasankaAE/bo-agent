"use client";

import { useEffect, useState } from "react";

type Toast = { id: number; message: string; tone: "ok" | "error" };

export function notify(message: string, tone: "ok" | "error") {
  window.dispatchEvent(new CustomEvent("bo-toast", { detail: { message, tone } }));
}

export function Toaster() {
  const [toasts, setToasts] = useState<Toast[]>([]);

  useEffect(() => {
    let nextId = 1;
    function onToast(event: Event) {
      const detail = (event as CustomEvent<{ message: string; tone: "ok" | "error" }>).detail;
      const id = nextId;
      nextId += 1;
      setToasts((current) => [...current, { id, message: detail.message, tone: detail.tone }]);
      window.setTimeout(() => {
        setToasts((current) => current.filter((toast) => toast.id !== id));
      }, 4000);
    }
    window.addEventListener("bo-toast", onToast);
    return () => window.removeEventListener("bo-toast", onToast);
  }, []);

  return (
    <div className="fixed right-4 bottom-4 z-50 flex w-80 flex-col gap-2" aria-live="polite">
      {toasts.map((toast) => (
        <p
          key={toast.id}
          className={
            toast.tone === "error"
              ? "rounded-md border border-destructive bg-card px-3 py-2 text-sm text-destructive"
              : "rounded-md border border-primary bg-card px-3 py-2 text-sm"
          }
        >
          {toast.message}
        </p>
      ))}
    </div>
  );
}
