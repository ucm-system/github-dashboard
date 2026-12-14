"use client";

import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { formatDuration } from "@/lib/format";
import { METRIC_BY_ID } from "@/lib/metrics/registry";
import type { FlowMetrics } from "@/types/dashboard";

interface FlowMetricsPanelProps {
  flow: FlowMetrics;
}

export function FlowMetricsPanel({ flow }: FlowMetricsPanelProps) {
  const sizeData = [
    { name: "S (≤100)", value: flow.prSizeBuckets.S },
    { name: "M (≤400)", value: flow.prSizeBuckets.M },
    { name: "L (≤1000)", value: flow.prSizeBuckets.L },
    { name: "XL (>1000)", value: flow.prSizeBuckets.XL },
  ];

  const items = [
    {
      key: "cycleTimeP50",
      label: "Cycle time p50",
      value: formatDuration(flow.cycleTimeP50),
      sub: `p90 ${formatDuration(flow.cycleTimeP90)}`,
    },
    {
      key: "timeToFirstReviewP50",
      label: "首次人工评审 p50",
      value: formatDuration(flow.timeToFirstReviewP50),
      sub: `p90 ${formatDuration(flow.timeToFirstReviewP90)}`,
    },
    {
      key: "reviewCoverage",
      label: "评审覆盖率",
      value: flow.reviewCoverage === null ? "-" : `${Math.round(flow.reviewCoverage * 100)}%`,
      sub: `${flow.reviewedMergedCount}/${flow.mergedPrCount} 个合入 PR`,
    },
    {
      key: "stalePrCount",
      label: "滞留 PR",
      value: String(flow.stalePrCount),
      sub: "当前仍 open 且 14 天无更新",
    },
  ];

  return (
    <div className="grid gap-4 lg:grid-cols-3">
      <Card className="lg:col-span-2">
        <CardHeader>
          <CardTitle>流程指标</CardTitle>
          <CardDescription>团队流程视角，比个人计数更有决策价值</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2">
          {items.map((item) => {
            const definition = METRIC_BY_ID[item.key];
            return (
              <div key={item.key} className="rounded-md border p-3">
                <div className="text-sm text-muted-foreground" title={definition?.formula}>
                  {item.label}
                </div>
                <div className="mt-1 text-xl font-bold">{item.value}</div>
                <div className="mt-1 text-xs text-muted-foreground">{item.sub}</div>
              </div>
            );
          })}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>PR 大小分布</CardTitle>
          <CardDescription>区间内合入的 PR（增删行之和）</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="h-[200px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={sizeData} margin={{ left: 0, right: 8 }}>
                <CartesianGrid strokeDasharray="3 3" className="stroke-border" vertical={false} />
                <XAxis dataKey="name" tick={{ fontSize: 11 }} tickLine={false} axisLine={false} />
                <YAxis allowDecimals={false} tick={{ fontSize: 11 }} width={28} />
                <Tooltip
                  contentStyle={{
                    fontSize: "12px",
                    borderRadius: "8px",
                    border: "1px solid var(--border)",
                    background: "var(--popover)",
                    color: "var(--popover-foreground)",
                  }}
                />
                <Bar dataKey="value" name="PR 数" fill="var(--chart-2)" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
