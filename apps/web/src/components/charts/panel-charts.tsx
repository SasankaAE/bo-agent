"use client";

import { Bar, BarChart, CartesianGrid, Cell, Line, LineChart, Pie, PieChart, XAxis, YAxis } from "recharts";
import { fromCents, type CategoryVariance, type TrendPoint } from "@bo/shared";
import { ChartContainer, ChartLegend, ChartLegendContent, ChartTooltip, ChartTooltipContent, type ChartConfig } from "@/components/ui/chart";
import { useMediaQuery } from "@/hooks/use-media-query";

const varianceConfig = {
  budgeted: { label: "Budgeted", color: "var(--chart-5)" },
  actual: { label: "Actual", color: "var(--chart-1)" },
} satisfies ChartConfig;

const trendConfig = {
  spend: { label: "Spend", color: "var(--chart-1)" },
  income: { label: "Income", color: "var(--chart-2)" },
} satisfies ChartConfig;

const spendConfig = (categories: string[]): ChartConfig =>
  Object.fromEntries(
    categories.map((category, index) => [
      category,
      { label: category, color: `var(--chart-${(index % 5) + 1})` },
    ]),
  );

function statusColor(status: CategoryVariance["status"]): string {
  if (status === "over") return "var(--chart-4)";
  if (status === "near") return "var(--chart-1)";
  return "var(--chart-2)";
}

function shortLabel(value: string) {
  return value.length > 10 ? `${value.slice(0, 9)}…` : value;
}

export function PanelCharts({
  variances,
  trend,
  spend,
}: {
  variances: CategoryVariance[];
  trend: TrendPoint[];
  spend: { category: string; amountCents: number }[];
}) {
  const narrow = !useMediaQuery("(min-width: 1280px)");
  const horizontal = narrow;

  const bars = variances.map((row) => ({
    category: shortLabel(row.category),
    fullCategory: row.category,
    budgeted: row.budgeted / 100,
    actual: row.actual / 100,
    status: row.status,
  }));

  const lines = trend.map((point) => ({
    month: point.month,
    spend: point.spend / 100,
    income: point.income / 100,
  }));

  const slices = spend
    .filter((row) => row.amountCents > 0)
    .map((row, index) => ({
      category: row.category,
      amount: row.amountCents / 100,
      fill: `var(--chart-${(index % 5) + 1})`,
    }));

  const sliceCategories = slices.map((row) => row.category);
  const pieConfig = spendConfig(sliceCategories);

  const varianceSummary = variances
    .map((row) => `${row.category} budgeted ${fromCents(row.budgeted)}, actual ${fromCents(row.actual)}, ${row.status}.`)
    .join(" ");

  return (
    <div className="space-y-6">
      <section>
        <h3 className="mb-2 text-sm font-medium">Budget versus actual</h3>
        <p className="sr-only">{varianceSummary || "No budget lines yet."}</p>
        {bars.length === 0 ? (
          <p className="text-sm text-muted-foreground">No budget lines yet.</p>
        ) : (
          <ChartContainer config={varianceConfig} className="min-h-[220px] w-full">
            <BarChart
              data={bars}
              layout={horizontal ? "vertical" : "horizontal"}
              margin={{ left: horizontal ? 8 : 0, right: 8, top: 8, bottom: horizontal ? 8 : 24 }}
            >
              <CartesianGrid vertical={false} />
              {horizontal ? (
                <>
                  <YAxis dataKey="category" type="category" width={72} tick={{ fontSize: 11 }} />
                  <XAxis type="number" tick={{ fontSize: 11 }} />
                </>
              ) : (
                <>
                  <XAxis dataKey="category" tick={{ fontSize: 11 }} angle={-25} textAnchor="end" height={56} interval={0} />
                  <YAxis tick={{ fontSize: 11 }} width={40} />
                </>
              )}
              <ChartTooltip
                content={
                  <ChartTooltipContent
                    formatter={(value, name) => (
                      <span className="tabular-nums">
                        {name}: ${Number(value).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      </span>
                    )}
                  />
                }
              />
              <Bar dataKey="budgeted" fill="var(--color-budgeted)" radius={4} />
              <Bar dataKey="actual" radius={4}>
                {bars.map((row) => (
                  <Cell key={row.fullCategory} fill={statusColor(row.status)} />
                ))}
              </Bar>
              <ChartLegend content={<ChartLegendContent />} />
            </BarChart>
          </ChartContainer>
        )}
      </section>

      <section>
        <h3 className="mb-2 text-sm font-medium">Monthly trend</h3>
        {lines.length === 0 ? (
          <p className="text-sm text-muted-foreground">Trend appears after you import transactions.</p>
        ) : (
          <ChartContainer config={trendConfig} className="min-h-[200px] w-full">
            <LineChart data={lines} margin={{ left: 0, right: 8, top: 8, bottom: 0 }}>
              <CartesianGrid vertical={false} />
              <XAxis dataKey="month" tick={{ fontSize: 11 }} />
              <YAxis tick={{ fontSize: 11 }} width={36} />
              <ChartTooltip content={<ChartTooltipContent />} />
              <Line dataKey="spend" stroke="var(--color-spend)" dot={false} strokeWidth={2} />
              <Line dataKey="income" stroke="var(--color-income)" dot={false} strokeWidth={2} />
              <ChartLegend content={<ChartLegendContent />} />
            </LineChart>
          </ChartContainer>
        )}
      </section>

      <section>
        <h3 className="mb-2 text-sm font-medium">Spend by category</h3>
        {slices.length === 0 ? (
          <p className="text-sm text-muted-foreground">No categorized spending in this period yet.</p>
        ) : (
          <div className="space-y-3">
            <ChartContainer config={pieConfig} className="mx-auto min-h-[200px] max-w-[240px]">
              <PieChart>
                <ChartTooltip
                  content={
                    <ChartTooltipContent
                      formatter={(value) => (
                        <span className="tabular-nums">
                          ${Number(value).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                        </span>
                      )}
                    />
                  }
                />
                <Pie data={slices} dataKey="amount" nameKey="category" innerRadius={50} outerRadius={78} paddingAngle={2}>
                  {slices.map((row, index) => (
                    <Cell key={row.category} fill={`var(--chart-${(index % 5) + 1})`} />
                  ))}
                </Pie>
              </PieChart>
            </ChartContainer>
            <ul className="space-y-1 text-xs text-muted-foreground">
              {slices.map((row, index) => (
                <li key={row.category} className="flex justify-between gap-2">
                  <span className="truncate">
                    <span className="mr-2 inline-block size-2 rounded-full" style={{ background: `var(--chart-${(index % 5) + 1})` }} />
                    {row.category}
                  </span>
                  <span className="tabular-nums text-foreground">{fromCents(Math.round(row.amount * 100))}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>
    </div>
  );
}