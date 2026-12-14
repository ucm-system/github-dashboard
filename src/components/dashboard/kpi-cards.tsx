"use client";

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import {
  GitCommit,
  GitPullRequest,
  MessageSquare,
  ShieldCheck,
  TrendingDown,
  TrendingUp,
  Minus,
} from "lucide-react";
import { delta, formatNumber } from "@/lib/format";
import { METRIC_BY_ID } from "@/lib/metrics/registry";
import type { FlowMetrics, Totals } from "@/types/dashboard";

interface KpiCardsProps {
  totals: Totals;
  previous: Totals | null;
  flow: FlowMetrics;
}

function DeltaBadge({ current, previous }: { current: number; previous: number | null | undefined }) {
  const d = delta(current, previous);
  if (!d) return null;
  const Icon = d.direction === "up" ? TrendingUp : d.direction === "down" ? TrendingDown : Minus;
  return (
    <span
      className={`inline-flex items-center gap-1 text-xs ${
        d.direction === "up"
          ? "text-positive"
          : d.direction === "down"
            ? "text-negative"
            : "text-muted-foreground"
      }`}
      title="与上一个等长区间相比"
    >
      <Icon className="h-3 w-3" aria-hidden="true" />
      {d.text}
    </span>
  );
}

export function KpiCards({ totals, previous, flow }: KpiCardsProps) {
  const coverage = flow.reviewCoverage === null ? null : Math.round(flow.reviewCoverage * 100);

  const cards = [
    {
      key: "commitCount",
      title: "Commits",
      value: formatNumber(totals.commits),
      prev: previous?.commits,
      current: totals.commits,
      icon: GitCommit,
    },
    {
      key: "prOpenedCount",
      title: "PR 提出",
      value: formatNumber(totals.prOpened),
      sub: `合入 ${totals.prMerged} · 关闭 ${totals.prClosed}`,
      prev: previous?.prOpened,
      current: totals.prOpened,
      icon: GitPullRequest,
    },
    {
      key: "reviewCount",
      title: "评审意见",
      value: formatNumber(totals.reviews),
      sub: `批准 ${totals.approvals} · 行内评论 ${totals.inlineComments}`,
      prev: previous?.reviews,
      current: totals.reviews,
      icon: MessageSquare,
    },
    {
      key: "reviewCoverage",
      title: "评审覆盖率",
      value: coverage === null ? "-" : `${coverage}%`,
      sub: `${flow.reviewedMergedCount}/${flow.mergedPrCount} 个合入 PR 有人工评审`,
      icon: ShieldCheck,
    },
  ];

  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
      {cards.map((card) => {
        const definition = METRIC_BY_ID[card.key];
        const Icon = card.icon;
        return (
          <Card key={card.key}>
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
              <CardTitle className="text-sm font-medium">
                {definition ? (
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <span className="cursor-help underline decoration-dotted underline-offset-4">
                        {card.title}
                      </span>
                    </TooltipTrigger>
                    <TooltipContent className="max-w-xs text-xs">
                      <p className="font-medium">{definition.formula}</p>
                      <p className="mt-1 text-muted-foreground">归属：{definition.attribution}</p>
                      {definition.excludes.length > 0 && (
                        <p className="mt-1 text-muted-foreground">
                          排除：{definition.excludes.join("；")}
                        </p>
                      )}
                    </TooltipContent>
                  </Tooltip>
                ) : (
                  card.title
                )}
              </CardTitle>
              <Icon className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
            </CardHeader>
            <CardContent>
              <div className="flex items-baseline gap-2">
                <span className="text-2xl font-bold">{card.value}</span>
                {card.prev !== undefined && (
                  <DeltaBadge current={card.current ?? 0} previous={card.prev} />
                )}
              </div>
              {card.sub && <p className="mt-1 text-xs text-muted-foreground">{card.sub}</p>}
            </CardContent>
          </Card>
        );
      })}

      <Card className="sm:col-span-2 lg:col-span-4">
        <CardContent className="flex flex-wrap items-center gap-x-6 gap-y-2 py-3 text-sm">
          <span className="font-medium">代码变更（区间内合入的 PR）</span>
          <span className="text-positive">+{formatNumber(totals.additions)}</span>
          <span className="text-negative">-{formatNumber(totals.deletions)}</span>
          <span className="text-muted-foreground">
            变更量含生成文件，仅供参考，不建议作为绩效主指标
          </span>
          <span className="ml-auto text-muted-foreground">{totals.users} 位贡献者</span>
        </CardContent>
      </Card>
    </div>
  );
}
