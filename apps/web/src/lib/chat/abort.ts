export function isChatStreamAbort(error: unknown): boolean {
  if (!error) return false;
  if (typeof error === "object" && error !== null && "name" in error && error.name === "AbortError") {
    return true;
  }
  const message = error instanceof Error ? error.message : String(error);
  const lower = message.toLowerCase();
  return lower === "aborted" || lower.includes("abort") || lower.includes("cancel");
}