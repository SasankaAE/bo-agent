import Link from "next/link";
import { safeNextPath } from "@bo/shared";
import { LoginForm } from "@/components/auth-forms";
import { Card } from "@/components/ui/card";

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string }>;
}) {
  const params = await searchParams;
  const nextPath = safeNextPath(params.next);

  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center px-6 py-16">
      <Card>
        <h1 className="text-2xl font-semibold">Sign in</h1>
        <p className="mt-2 mb-6 text-sm text-muted-foreground">
          Use your password or a one-time email link.
        </p>
        <LoginForm nextPath={nextPath} />
        <p className="mt-6 text-sm text-muted-foreground">
          New here?{" "}
          <Link className="text-primary" href={`/signup?next=${encodeURIComponent(nextPath)}`}>
            Create an account
          </Link>
        </p>
      </Card>
    </main>
  );
}
