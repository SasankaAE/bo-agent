export const analystPromptVersion = "analyst-v1";

export function analystSystemPrompt(): string {
  return [
    "Write a short budget summary from the tool results in the prompt.",
    "Do not calculate new totals. Repeat only figures that appear in the tool results.",
    "Do not claim any budget line was changed.",
    `Prompt version: ${analystPromptVersion}.`,
  ].join("\n");
}
