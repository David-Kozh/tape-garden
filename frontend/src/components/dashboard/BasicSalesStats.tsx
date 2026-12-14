"use client";

import { useEffect, useId, useMemo, useState } from "react";
import { useAuth } from "@/context/AuthContext";
import { db } from "@/lib/firebase";
import { collection, query, where, getDocs } from "firebase/firestore";
import { ProducerSalesSummary } from "@/types";
import { formatDollars } from "@/lib/utils/format";
import {
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  ReferenceLine,
  usePlotArea,
} from "recharts";
import { ChartContainer, ChartTooltip, ChartTooltipContent } from "@/components/ui/chart";
import { LineChart as LineChartIcon } from "lucide-react";

type MetricKey = "transactions" | "revenue";

const CHART_CONFIG = {
  transactions: {
    label: "Transactions",
    color: "var(--color-leaf-600)",
  },
  revenue: {
    label: "Net Revenue",
    color: "var(--color-leaf-600)",
  },
};

function formatAxisRevenue(value: number): string {
  if (value === 0) return "$0";
  if (value >= 1000) {
    const compact = value / 1000;
    return `$${Number.isInteger(compact) ? compact : compact.toFixed(1)}k`;
  }
  return `$${Number.isInteger(value) ? value : value.toFixed(2)}`;
}

function PlotAreaGradient({ id }: { id: string }) {
  const plotArea = usePlotArea();
  if (!plotArea || plotArea.height <= 0) return null;

  return (
    <defs>
      <linearGradient
        id={id}
        gradientUnits="userSpaceOnUse"
        x1={0}
        y1={plotArea.y}
        x2={0}
        y2={plotArea.y + plotArea.height}
      >
        <stop
          offset="0%"
          stopColor="var(--color-leaf-600)"
          stopOpacity={0.5}
          style={{ stopColor: "var(--color-leaf-600)", stopOpacity: 0.5 }}
        />
        <stop
          offset="100%"
          stopColor="var(--color-leaf-600)"
          stopOpacity={0}
          style={{ stopColor: "var(--color-leaf-600)", stopOpacity: 0 }}
        />
      </linearGradient>
    </defs>
  );
}

export function BasicSalesStats() {
  const { user } = useAuth();
  const [stats, setStats] = useState<ProducerSalesSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [metric, setMetric] = useState<MetricKey>("transactions");
  const rawId = useId();
  const gradientId = `sales-area-gradient-${rawId.replace(/:/g, "")}`;

  useEffect(() => {
    async function fetchStats() {
      if (!user) return;
      try {
        const q = query(
          collection(db, "producerSalesSummary"),
          where("producerId", "==", user.uid)
        );
        const snapshot = await getDocs(q);
        const data = snapshot.docs.map(
          (doc) => ({ id: doc.id, ...doc.data() } as ProducerSalesSummary)
        );
        setStats(data);
      } catch (error) {
        console.error("Error fetching sales stats:", error);
      } finally {
        setLoading(false);
      }
    }
    fetchStats();
  }, [user]);

  const chartData = useMemo(() => {
    // Generate the last 6 months list as default empty stats to ensure the chart is always 6 months
    const now = new Date();
    const months = Array.from({ length: 6 })
      .map((_, i) => {
        const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
        const period = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
        return {
          period,
          month: d.toLocaleString("default", { month: "short" }),
          fullMonth: d.toLocaleString("default", { month: "long", year: "numeric" }),
          transactions: 0,
          revenue: 0,
        };
      })
      .reverse();

    // Fill in actual data
    stats.forEach((stat) => {
      const m = months.find((monthItem) => monthItem.period === stat.period);
      if (m) {
        m.transactions += stat.totalTransactions || 0;
        m.revenue = Math.round((m.revenue + (stat.totalRevenue || 0)) * 100) / 100;
      }
    });

    return months;
  }, [stats]);

  const sixMonthTotals = useMemo(() => {
    const transactions = chartData.reduce((sum, m) => sum + m.transactions, 0);
    const revenue =
      Math.round(chartData.reduce((sum, m) => sum + m.revenue, 0) * 100) / 100;
    return {
      transactions,
      revenue,
      avgTransactions: transactions / chartData.length,
      avgRevenue: revenue / chartData.length,
    };
  }, [chartData]);

  const hasRecentSales =
    sixMonthTotals.transactions > 0 || sixMonthTotals.revenue > 0;
  const hasAnyHistoricalSales = stats.some(
    (s) => s.totalTransactions > 0 || s.totalRevenue > 0
  );

  const averageValue =
    metric === "revenue"
      ? sixMonthTotals.avgRevenue
      : sixMonthTotals.avgTransactions;

  const averageLabel =
    metric === "revenue"
      ? `Avg $${formatDollars(averageValue)}`
      : `Avg ${
          Number.isInteger(averageValue)
            ? averageValue.toString()
            : averageValue.toFixed(1)
        }`;

  return (
    <div className="bg-card border border-border rounded-xl p-6 shadow-sm relative overflow-hidden group">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between mb-6">
        <div className="flex items-center gap-2.5">
          <span className="bg-accent/10 p-2 rounded-md text-accent shrink-0">
            <LineChartIcon className="w-5 h-5" />
          </span>
          <div>
            <h3 className="font-semibold text-lg leading-tight">
              Basic Sales Stats
            </h3>
            <p className="text-xs text-muted-foreground">Last 6 months</p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3 sm:gap-4">
          {!loading && (
            <div className="flex items-center gap-4 rounded-lg bg-background/40 border border-border/70 px-3 py-1.5">
              <div className="flex flex-col">
                <span className="text-[11px] uppercase tracking-wider text-muted-foreground leading-none">
                  6-Mo Sales
                </span>
                <span className="text-sm font-semibold text-foreground tabular-nums mt-1 leading-none">
                  {sixMonthTotals.transactions.toLocaleString()}
                </span>
              </div>
              <div className="h-6 w-px bg-border" aria-hidden="true" />
              <div className="flex flex-col">
                <span className="text-[11px] uppercase tracking-wider text-muted-foreground leading-none">
                  Net Revenue
                </span>
                <span className="text-sm font-semibold text-foreground tabular-nums mt-1 leading-none">
                  ${formatDollars(sixMonthTotals.revenue)}
                </span>
              </div>
            </div>
          )}

          <div
            role="group"
            aria-label="Chart metric"
            className="inline-flex items-center rounded-lg bg-background/60 border border-border p-0.5"
          >
            <button
              type="button"
              aria-pressed={metric === "transactions"}
              onClick={() => setMetric("transactions")}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                metric === "transactions"
                  ? "bg-card text-foreground shadow-sm border border-border"
                  : "text-muted-foreground hover:text-foreground border border-transparent"
              }`}
            >
              Transactions
            </button>
            <button
              type="button"
              aria-pressed={metric === "revenue"}
              onClick={() => setMetric("revenue")}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                metric === "revenue"
                  ? "bg-card text-foreground shadow-sm border border-border"
                  : "text-muted-foreground hover:text-foreground border border-transparent"
              }`}
            >
              Revenue
            </button>
          </div>
        </div>
      </div>

      <div className="h-56 relative z-0">
        {!hasRecentSales && !loading && (
          <div className="absolute inset-0 bg-background/45 backdrop-blur-[2px] rounded-lg z-10 flex items-center justify-center">
            <p className="bg-card border border-border px-4 py-2 rounded-full text-sm font-medium shadow-sm flex items-center gap-2">
              <LineChartIcon className="w-4 h-4 text-muted-foreground" />
              {hasAnyHistoricalSales
                ? "No sales in the last 6 months"
                : "No sales data yet"}
            </p>
          </div>
        )}

        {loading ? (
          <div className="w-full h-full flex items-center justify-center">
            <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary"></div>
          </div>
        ) : (
          <ChartContainer config={CHART_CONFIG} className="h-full w-full">
            <AreaChart
              data={chartData}
              margin={{ top: 12, right: 16, left: 0, bottom: 4 }}
            >
              <PlotAreaGradient id={gradientId} />
              <CartesianGrid
                strokeDasharray="4 4"
                vertical={false}
                stroke="var(--muted)"
                strokeOpacity={0.55}
              />
              <XAxis
                dataKey="month"
                tickLine={false}
                axisLine={{ stroke: "var(--muted)", strokeWidth: 1 }}
                tick={{ fontSize: 12, fill: "var(--muted-foreground)" }}
                dy={8}
              />
              <YAxis
                domain={[0, "auto"]}
                width={metric === "revenue" ? 56 : 36}
                tickLine={false}
                axisLine={{ stroke: "var(--muted)", strokeWidth: 1 }}
                tick={{ fontSize: 12, fill: "var(--muted-foreground)" }}
                allowDecimals={metric === "revenue"}
                tickFormatter={metric === "revenue" ? formatAxisRevenue : undefined}
              />
              <ChartTooltip
                cursor={{
                  stroke: "var(--muted)",
                  strokeDasharray: "3 3",
                  strokeOpacity: 0.75,
                }}
                content={
                  <ChartTooltipContent
                    labelFormatter={(label, payload) => {
                      const fullMonth = payload?.[0]?.payload?.fullMonth;
                      return typeof fullMonth === "string" ? fullMonth : label;
                    }}
                    formatter={(value) => {
                      const numericValue = Number(value ?? 0);
                      const formattedValue =
                        metric === "revenue"
                          ? `$${formatDollars(numericValue)}`
                          : numericValue.toLocaleString();
                      const metricLabel =
                        metric === "revenue" ? "Net Revenue" : "Transactions";

                      return (
                        <div className="flex flex-1 items-center justify-between gap-4 leading-none">
                          <div className="flex items-center gap-2">
                            <span
                              className="h-2.5 w-2.5 shrink-0 rounded-[2px]"
                              style={{ backgroundColor: "var(--color-leaf-600)" }}
                            />
                            <span className="text-muted-foreground">
                              {metricLabel}
                            </span>
                          </div>
                          <span className="font-mono font-medium text-foreground tabular-nums">
                            {formattedValue}
                          </span>
                        </div>
                      );
                    }}
                  />
                }
              />
              <Area
                type="monotone"
                dataKey={metric}
                stroke={`var(--color-${metric})`}
                strokeWidth={2.5}
                fill={`url(#${gradientId})`}
                fillOpacity={1}
                dot={{
                  r: 4,
                  strokeWidth: 2,
                  stroke: "var(--color-leaf-600)",
                  fill: "var(--card)",
                }}
                activeDot={{
                  r: 6,
                  strokeWidth: 2,
                  stroke: "var(--card)",
                  fill: "var(--color-leaf-600)",
                }}
              />
              {averageValue > 0 && (
                <ReferenceLine
                  y={averageValue}
                  stroke="var(--muted-foreground)"
                  strokeOpacity={0.3}
                  strokeDasharray="6 4"
                  strokeWidth={1}
                  label={{
                    value: averageLabel,
                    position: "insideTopRight",
                    fill: "var(--muted-foreground)",
                    fillOpacity: 0.5,
                    fontSize: 11,
                  }}
                />
              )}
            </AreaChart>
          </ChartContainer>
        )}
      </div>
    </div>
  );
}
