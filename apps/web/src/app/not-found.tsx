import Link from "next/link";

export default function NotFound() {
  return (
    <main className="mx-auto max-w-lg space-y-4 px-6 py-16">
      <h1 className="text-2xl font-semibold">Page not found</h1>
      <Link className="text-primary" href="/app">Back to the workspace</Link>
    </main>
  );
}
