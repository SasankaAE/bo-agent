import type { UIMessage } from "ai";

const finishedStates = new Set(["output-available", "output-error", "output-denied"]);

export function hasUnresolvedToolCalls(messages: UIMessage[]): boolean {
  const last = messages.at(-1);
  if (!last || last.role !== "assistant") return false;
  return last.parts.some(
    (part) =>
      part.type.startsWith("tool-") &&
      "state" in part &&
      typeof part.state === "string" &&
      !finishedStates.has(part.state),
  );
}