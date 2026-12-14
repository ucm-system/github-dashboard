"use client";

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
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

interface KpiCard {
  key: string;
  title: string;
  value: string;
  sub?: string;
  current?: number;
  prev?: number;
  icon: typeof GitCommit;
}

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
    <Badge
      variant="outline"
      className={`gap-1 px-1.5 py-0 text-xs ${
        d.direction === "up"
          ? "border-positive/40 text-positive"
          : d.direction === "down"
            ? "border-negative/40 text-negative"
            : "text-muted-foreground"
      }`}
      title="与上一个等长区间相比"
    >
      <Icon className="h-3 w-3" aria-hidden="true" />
      {d.text}
    </Badge>
  );
}

export function KpiCards({ totals, previous, flow }: KpiCardsProps) {
  const coverage = flow.reviewCoverage === null ? null : Math.round(flow.reviewCoverage * 100);

  const cards: KpiCard[] = [
    {
      key: "commitCount",
      title: "Commits",
      value: formatNumber(totals.commits),
      current: totals.commits,
      prev: previous?.commits,
      icon: GitCommit,
    },
    {
      key: "prOpenedCount",
      title: "PR 提出",
      value: formatNumber(totals.prOpened),
      sub: `合入 ${totals.prMerged} · 关闭 ${totals.prClosed}`,
      current: totals.prOpened,
      prev: previous?.prOpened,
      icon: GitPullRequest,
    },
    {
      key: "reviewCount",
      title: "评审意见",
      value: formatNumber(totals.reviews),
      sub: `批准 ${totals.approvals} · 行内评论 ${totals.inlineComments}`,
      current: totals.reviews,
      prev: previous?.reviews,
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
    </div>
  );
}
