import { sanitizeUntrusted } from "../guard";

export const graphRoutes = ["build_budget", "analyze", "categorize", "edit_budget", "small_talk", "out_of_scope"] as const;
export type GraphRoute = (typeof graphRoutes)[number];

/** Keyword routes run before any model. Injection-shaped text never enters the planner. */
export function classifyRoute(text: string): GraphRoute {
  const clean = sanitizeUntrusted(text, 4_000);
  if (clean.suspicious) return "out_of_scope";
  const value = clean.text.toLowerCase();
  if (/\bcategor/.test(value)) return "categorize";
  if (/\b(edit|change|move)\b/.test(value) && /\bbudget\b/.test(value)) return "edit_budget";
  if (/\b(analy|forecast|spending|how much)\b/.test(value)) return "analyze";
  if (/\b(budget|plan|income|save|rent)\b/.test(value)) return "build_budget";
  if (/\b(hello|hi|thanks|thank you)\b/.test(value)) return "small_talk";
  return "out_of_scope";
}
