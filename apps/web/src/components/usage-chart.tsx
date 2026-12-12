"use client";

import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from "recharts";

export function UsageChart({ points }: { points: { day: string; tokens: number }[] }) {
  if (points.length === 0) return <p className="text-sm text-muted-foreground">No model usage in this period.</p>;
  return (
    <BarChart width={640} height={240} data={points}>
      <CartesianGrid strokeDasharray="3 3" />
      <XAxis dataKey="day" />
      <YAxis />
      <Bar dataKey="tokens" fill="currentColor" />
    </BarChart>
  );
}
