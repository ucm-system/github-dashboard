"use client";

import { useMemo } from "react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { TrendPoint } from "@/types/dashboard";

interface ContributionHeatmapProps {
  trends: TrendPoint[];
  metric: "commits" | "prMerged" | "reviews";
}

const LEVEL_CLASSES = [
  "bg-muted",
  "bg-chart-1/25",
  "bg-chart-1/45",
  "bg-chart-1/70",
  "bg-chart-1",
];

/**
 * GitHub 风格的日历热力图：按日聚合，只在按日分桶时有意义。
 */
export function ContributionHeatmap({ trends, metric }: ContributionHeatmapProps) {
  const { cells, max, weeks } = useMemo(() => {
    const byDate = new Map(trends.map((t) => [t.date, t[metric]]));
    const dates = [...byDate.keys()].sort();
    if (dates.length === 0) return { cells: [], max: 0, weeks: 0 };

    const start = new Date(`${dates[0]}T00:00:00`);
    const end = new Date(`${dates[dates.length - 1]}T00:00:00`);
    const maxValue = Math.max(1, ...byDate.values());

    const list: Array<{ date: string; value: number; level: number }> = [];
    for (let d = new Date(start); d <= end; d.setDate(d.getDate() + 1)) {
      const key = d.toISOString().slice(0, 10);
      const value = byDate.get(key) ?? 0;
      const level = value === 0 ? 0 : Math.min(4, 1 + Math.floor((value / maxValue) * 3.99));
      list.push({ date: key, value, level });
    }

    return { cells: list, max: maxValue, weeks: Math.ceil(list.length / 7) };
  }, [trends, metric]);

  return (
    <Card>
      <CardHeader>
        <CardTitle>贡献热力图</CardTitle>
        <CardDescription>按日聚合，{weeks} 周</CardDescription>
      </CardHeader>
      <CardContent>
        {cells.length === 0 ? (
          <p className="py-8 text-center text-sm text-muted-foreground">该区间没有活动数据</p>
        ) : (
          <div className="overflow-x-auto">
            <div className="grid grid-flow-col grid-rows-7 gap-1" style={{ width: "max-content" }}>
              {cells.map((cell) => (
                <div
                  key={cell.date}
                  className={`h-3 w-3 rounded-[2px] ${LEVEL_CLASSES[cell.level]}`}
                  title={`${cell.date}：${cell.value}`}
                />
              ))}
            </div>
            <div className="mt-3 flex items-center gap-2 text-xs text-muted-foreground">
              <span>少</span>
              {LEVEL_CLASSES.map((cls, i) => (
                <span key={i} className={`h-3 w-3 rounded-[2px] ${cls}`} />
              ))}
              <span>多（单日最高 {max}）</span>
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
