export const appErrorCodes = [
  "UNAUTHENTICATED",
  "FORBIDDEN",
  "NOT_FOUND",
  "VALIDATION",
  "QUOTA_EXCEEDED",
  "RATE_LIMITED",
  "PROVIDER_ERROR",
  "INTERNAL",
] as const;

export type AppErrorCode = (typeof appErrorCodes)[number];

const statusFor: Record<AppErrorCode, number> = {
  UNAUTHENTICATED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  VALIDATION: 400,
  QUOTA_EXCEEDED: 429,
  RATE_LIMITED: 429,
  PROVIDER_ERROR: 502,
  INTERNAL: 500,
};

const messageFor: Record<AppErrorCode, string> = {
  UNAUTHENTICATED: "Sign in required.",
  FORBIDDEN: "You cannot do that in this workspace.",
  NOT_FOUND: "That record was not found.",
  VALIDATION: "Check the form and try again.",
  QUOTA_EXCEEDED: "This workspace has used its plan allowance.",
  RATE_LIMITED: "Too many requests. Wait a moment and try again.",
  PROVIDER_ERROR: "The analyst could not finish that reply. Try again.",
  INTERNAL: "Something went wrong. Try again.",
};

export class AppError extends Error {
  readonly code: AppErrorCode;
  readonly resetAt?: string;

  constructor(code: AppErrorCode, message = messageFor[code], resetAt?: string) {
    super(message);
    this.name = "AppError";
    this.code = code;
    this.resetAt = resetAt;
  }
}

function errorMessage(err: unknown): string {
  if (err instanceof Error) return err.message;
  if (typeof err === "object" && err !== null && "message" in err && typeof err.message === "string") {
    return err.message;
  }
  return String(err);
}

export function reportError(err: unknown, context: Record<string, string | number>) {
  const name = err instanceof Error ? err.name : "Error";
  const code = err instanceof AppError ? err.code : "INTERNAL";
  const message = errorMessage(err).slice(0, 500);
  console.error(JSON.stringify({ event: "app_error", name, code, message, ...context }));
}

export function errorResponse(err: unknown): Response {
  const error = err instanceof AppError ? err : new AppError("INTERNAL");
  if (!(err instanceof AppError)) reportError(err, {});
  return Response.json(
    {
      code: error.code,
      message: error.message,
      resetAt: error.resetAt ?? null,
      upgradeUrl: error.code === "QUOTA_EXCEEDED" ? "/app/settings/billing" : null,
    },
    { status: statusFor[error.code] },
  );
}
