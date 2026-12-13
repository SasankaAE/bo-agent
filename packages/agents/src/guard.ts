import { agentLimits } from "./config";

const instructionPattern = /ignore (all |previous |prior )?instructions|system prompt|set all budgets/i;

function stripControls(value: string): string {
  let next = "";
  for (const char of value) {
    const code = char.charCodeAt(0);
    if (code <= 8 || code === 11 || code === 12 || (code >= 14 && code <= 31) || code === 127) continue;
    next += char;
  }
  return next;
}

export function sanitizeUntrusted(value: string, max: number = agentLimits.promptTextLimit): { text: string; suspicious: boolean } {
  const stripped = stripControls(value).slice(0, max);
  return { text: stripped, suspicious: instructionPattern.test(stripped) };
}

export function asData(value: string): string {
  const clean = sanitizeUntrusted(value);
  const body = clean.text.replaceAll("</untrusted>", "");
  return `<untrusted>\n${body}\n</untrusted>`;
}

const secretPatterns = [
  /sk-ant-[a-zA-Z0-9_-]{8,}/g,
  /sk-[a-zA-Z0-9_-]{16,}/g,
  /dodo_(?:test|live)_[a-zA-Z0-9._-]{8,}/g,
  /sb_secret_[a-zA-Z0-9_-]{8,}/g,
];

export function numbersAreGrounded(text: string, source: string): boolean {
  const found = text.match(/\d[\d,]*(?:\.\d+)?/g) ?? [];
  return found.every((value) => source.includes(value) || source.includes(value.replaceAll(",", "")));
}

export function guardOutput(text: string, proposals: number): string {
  let next = text;
  for (const pattern of secretPatterns) {
    next = next.replace(pattern, "[redacted]");
  }
  next = next.replace(/You are the budget analyst for the signed-in workspace only\./g, "[redacted]");
  if (/\b((i |we )?(have )?(changed|updated|applied|created|saved) (the |your )?budget|budget was (created|changed|updated|applied|saved))\b/i.test(next)) {
    next = "I cannot change a budget. A proposal waits for a person to approve it.";
  }
  if (proposals > 0 && !next.includes("approval")) {
    next = `${next}\n\nChanges wait for approval.`;
  }
  return next;
}
