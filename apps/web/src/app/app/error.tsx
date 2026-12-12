"use client";

export default function AppErrorPage({ reset }: { error: Error; reset: () => void }) {
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold">This page could not be loaded</h1>
      <button className="rounded-md border border-border px-3 py-2 text-sm" type="button" onClick={() => reset()}>
        Try again
      </button>
    </div>
  );
}
