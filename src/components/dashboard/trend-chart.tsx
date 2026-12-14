"use client";

import { useMemo, useState } from "react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import type { TrendPoint } from "@/types/dashboard";

const SERIES = [
  { key: "commits", label: "Commits", color: "var(--chart-1)" },
  { key: "prMerged", label: "PR 合入", color: "var(--chart-2)" },
  { key: "prOpened", label: "PR 提出", color: "var(--chart-3)" },
  { key: "reviews", label: "评审意见", color: "var(--chart-4)" },
] as const;

type SeriesKey = (typeof SERIES)[number]["key"];

interface TrendChartProps {
  trends: TrendPoint[];
  bucket: "day" | "week" | "month" | null;
}

export default function TrendChart({ trends, bucket }: TrendChartProps) {
  const [active, setActive] = useState<SeriesKey[]>(["commits", "prMerged", "reviews"]);

  const data = useMemo(
    () =>
      trends.map((point) => ({
        ...point,
        label: bucket === "month" ? point.date : point.date.slice(5),
      })),
    [trends, bucket]
  );

  const bucketLabel = bucket === "month" ? "按月" : bucket === "week" ? "按周" : "按日";

  return (
    <Card>
      <CardHeader className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <CardTitle>趋势</CardTitle>
          <CardDescription>{bucketLabel}聚合的活动量变化</CardDescription>
        </div>
        <ToggleGroup
          type="multiple"
          value={active}
          onValueChange={(value) => value.length > 0 && setActive(value as SeriesKey[])}
          className="flex-wrap justify-start"
          aria-label="选择要显示的指标"
        >
          {SERIES.map((s) => (
            <ToggleGroupItem key={s.key} value={s.key} size="sm" className="text-xs">
              {s.label}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      </CardHeader>
      <CardContent>
        {data.length === 0 ? (
          <p className="py-12 text-center text-sm text-muted-foreground">该区间没有活动数据</p>
        ) : (
          <div className="h-[280px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={data} margin={{ left: 0, right: 8, top: 8, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" className="stroke-border" vertical={false} />
                <XAxis
                  dataKey="label"
                  tick={{ fontSize: 11 }}
                  tickLine={false}
                  axisLine={false}
                  minTickGap={24}
                />
                <YAxis
                  allowDecimals={false}
                  tick={{ fontSize: 11 }}
                  tickLine={false}
                  axisLine={false}
                  width={36}
                />
                <Tooltip
                  contentStyle={{
                    fontSize: "12px",
                    borderRadius: "8px",
                    border: "1px solid var(--border)",
                    background: "var(--popover)",
                    color: "var(--popover-foreground)",
                  }}
                />
                <Legend wrapperStyle={{ fontSize: "12px" }} />
                {SERIES.filter((s) => active.includes(s.key)).map((s) => (
                  <Area
                    key={s.key}
                    type="monotone"
                    dataKey={s.key}
                    name={s.label}
                    stroke={s.color}
                    fill={s.color}
                    fillOpacity={0.15}
                    strokeWidth={2}
                  />
                ))}
              </AreaChart>
            </ResponsiveContainer>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
