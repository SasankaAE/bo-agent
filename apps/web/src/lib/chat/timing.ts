export function chatTiming(phase: string, fields: Record<string, string | number | boolean | null>) {
  console.info(JSON.stringify({ event: "chat_timing", phase, ...fields }));
}