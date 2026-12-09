import Link from "next/link";
import { safeNextPath } from "@bo/shared";
import { SignupForm } from "@/components/auth-forms";
import { Card } from "@/components/ui/card";

export default async function SignupPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string }>;
}) {
  const params = await searchParams;
  const nextPath = safeNextPath(params.next);

  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center px-6 py-16">
      <Card>
        <h1 className="text-2xl font-semibold">Create account</h1>
        <p className="mt-2 mb-6 text-sm text-muted-foreground">
          After signup you will create a workspace before seeing any data.
        </p>
        <SignupForm nextPath={nextPath} />
        <p className="mt-6 text-sm text-muted-foreground">
          Already have an account?{" "}
          <Link className="text-primary" href={`/login?next=${encodeURIComponent(nextPath)}`}>
            Sign in
          </Link>
        </p>
      </Card>
    </main>
  );
}
