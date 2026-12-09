import Link from "next/link";
import { Button } from "@/components/ui/button";

export default function HomePage() {
  return (
    <main className="mx-auto flex min-h-screen max-w-3xl flex-col justify-center px-6 py-16">
      <p className="text-sm uppercase tracking-[0.2em] text-primary">Budget optimization</p>
      <h1 className="mt-4 text-4xl font-semibold tracking-tight">Workspaces for shared money decisions.</h1>
      <p className="mt-4 max-w-xl text-muted-foreground">
        Sign in, create a workspace, and invite the people who should see it. Each workspace is
        isolated by row-level security.
      </p>
      <div className="mt-8 flex gap-3">
        <Button asChild>
          <Link href="/signup">Create account</Link>
        </Button>
        <Button asChild variant="outline">
          <Link href="/login">Sign in</Link>
        </Button>
      </div>
    </main>
  );
}
