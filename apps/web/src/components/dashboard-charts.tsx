"use client";

import { Cell, Line, LineChart, Pie, PieChart, Bar, BarChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { fromCents, type CategoryVariance, type TrendPoint } from "@bo/shared";

const colors: Record<CategoryVariance["status"], string> = {
  under: "#7dcea0",
  near: "#d6f25c",
  over: "#ff6b5a",
};

export function DashboardCharts({
  variances,
  trend,
  spend,
}: {
  variances: CategoryVariance[];
  trend: TrendPoint[];
  spend: { category: string; amountCents: number }[];
}) {
  const bars = variances.map((row) => ({
    category: row.category,
    budgeted: row.budgeted / 100,
    actual: row.actual / 100,
    status: row.status,
  }));
  const lines = trend.map((point) => ({
    month: point.month,
    spend: point.spend / 100,
    income: point.income / 100,
  }));
  const slices = spend.filter((row) => row.amountCents > 0);

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <figure className="rounded-lg border border-border p-4">
        <figcaption className="mb-3 text-sm font-medium">Budget versus actual</figcaption>
        <p className="sr-only">
          {variances.map((row) => `${row.category} budgeted ${fromCents(row.budgeted)}, actual ${fromCents(row.actual)}, ${row.status}.`).join(" ")}
        </p>
        <div className="h-64">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={bars}>
              <XAxis dataKey="category" tick={{ fill: "#9aafa3", fontSize: 12 }} />
              <YAxis tick={{ fill: "#9aafa3", fontSize: 12 }} />
              <Tooltip />
              <Bar dataKey="budgeted" fill="#314039" />
              <Bar dataKey="actual">
                {bars.map((row) => (
                  <Cell key={row.category} fill={colors[row.status]} />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
      </figure>
      <figure className="rounded-lg border border-border p-4">
        <figcaption className="mb-3 text-sm font-medium">Monthly trend</figcaption>
        <p className="sr-only">
          {trend.map((point) => `${point.month} spend ${fromCents(point.spend)}, income ${fromCents(point.income)}.`).join(" ")}
        </p>
        <div className="h-64">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={lines}>
              <XAxis dataKey="month" tick={{ fill: "#9aafa3", fontSize: 12 }} />
              <YAxis tick={{ fill: "#9aafa3", fontSize: 12 }} />
              <Tooltip />
              <Line dataKey="spend" stroke="#d6f25c" dot={false} />
              <Line dataKey="income" stroke="#7dcea0" dot={false} />
            </LineChart>
          </ResponsiveContainer>
        </div>
      </figure>
      <figure className="rounded-lg border border-border p-4 lg:col-span-2">
        <figcaption className="mb-3 text-sm font-medium">Spend by category</figcaption>
        <p className="sr-only">
          {slices.map((row) => `${row.category} ${fromCents(row.amountCents)}.`).join(" ")}
        </p>
        {slices.length === 0 ? (
          <p className="text-sm text-muted-foreground">No categorized spending in this period yet.</p>
        ) : (
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie data={slices} dataKey="amountCents" nameKey="category" innerRadius={60} outerRadius={90}>
                  {slices.map((row, index) => (
                    <Cell key={row.category} fill={index % 2 === 0 ? "#d6f25c" : "#7dcea0"} />
                  ))}
                </Pie>
                <Tooltip />
              </PieChart>
            </ResponsiveContainer>
          </div>
        )}
      </figure>
    </div>
  );
}
