import Link from "next/link";

export default function AppNotFound() {
  return (
    <div className="space-y-3">
      <h1 className="text-2xl font-semibold">That page is not in this workspace</h1>
      <Link className="text-primary" href="/app">Dashboard</Link>
    </div>
  );
}
