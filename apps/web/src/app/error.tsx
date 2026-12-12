"use client";

export default function RootError({ reset }: { error: Error; reset: () => void }) {
  return (
    <main className="mx-auto max-w-lg space-y-4 px-6 py-16">
      <h1 className="text-2xl font-semibold">Something went wrong</h1>
      <p className="text-sm text-muted-foreground">The page could not be loaded. Try again.</p>
      <button className="rounded-md border border-border px-3 py-2 text-sm" type="button" onClick={() => reset()}>
        Try again
      </button>
    </main>
  );
}
