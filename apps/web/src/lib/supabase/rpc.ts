type RpcErrorLike = { message?: string; details?: string; hint?: string; code?: string };

export function supabaseRpcMessage(error: RpcErrorLike | null | undefined): string {
  if (!error) return "";
  return [error.message, error.details, error.hint, error.code].filter(Boolean).join(" ");
}