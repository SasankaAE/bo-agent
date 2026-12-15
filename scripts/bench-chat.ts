/**
 * Prints p50 and p95 for chat timings.
 * Pass samples as CHAT_BENCH_SAMPLES='[1200,900,1400]' (milliseconds).
 * This script does not call the model and does not invent timings.
 */
function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return Number.NaN;
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[index] ?? Number.NaN;
}

const raw = process.env.CHAT_BENCH_SAMPLES?.trim();
if (!raw) {
  console.error("Set CHAT_BENCH_SAMPLES to a JSON array of millisecond timings collected from chat_timing logs.");
  process.exit(1);
}

const parsed: unknown = JSON.parse(raw);
if (!Array.isArray(parsed) || parsed.some((value) => typeof value !== "number" || !Number.isFinite(value))) {
  console.error("CHAT_BENCH_SAMPLES must be a JSON array of finite numbers.");
  process.exit(1);
}

const samples = [...parsed].sort((a, b) => a - b);
console.log(
  JSON.stringify({
    n: samples.length,
    p50: percentile(samples, 50),
    p95: percentile(samples, 95),
  }),
);
