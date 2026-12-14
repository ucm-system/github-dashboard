"use client";

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import {
  GLOBAL_RULES,
  METRICS,
  METRIC_GROUP_LABELS,
  type MetricGroup,
} from "@/lib/metrics/registry";

const GROUPS: MetricGroup[] = ["activity", "review", "flow"];

/**
 * 统计口径说明。内容直接来自 src/lib/metrics/registry.ts，
 * 与后端聚合用的是同一份定义，避免文档和实现再次分叉。
 */
export function MethodologyPanel() {
  return (
    <Card>
      <CardHeader>
        <CardTitle>统计口径</CardTitle>
        <CardDescription>
          本页由代码中的指标注册表生成，与页面上的数字使用同一份定义
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-6 text-sm leading-relaxed">
        <section className="space-y-2">
          <h3 className="text-base font-semibold">通用规则</h3>
          <ul className="ml-4 list-disc space-y-1 text-muted-foreground">
            {GLOBAL_RULES.map((rule) => (
              <li key={rule}>{rule}</li>
            ))}
          </ul>
        </section>

        <section className="space-y-2">
          <h3 className="text-base font-semibold">数据来源</h3>
          <ul className="ml-4 list-disc space-y-1 text-muted-foreground">
            <li>
              PR、评审、PR 分支提交：GitHub GraphQL API，按 <code>updated_at</code> 降序增量拉取，
              每次同步额外刷新全部 open PR。
            </li>
            <li>
              默认分支提交、issue、issue 评论、行内评审评论：GitHub REST API，按 <code>since</code>{" "}
              增量拉取，并使用 ETag 条件请求。
            </li>
            <li>
              所有原始数据写入本地 SQLite（libsql），页面上的数字都从本地库实时聚合，不直接请求
              GitHub。
            </li>
          </ul>
        </section>

        {GROUPS.map((group) => (
          <section key={group} className="space-y-2">
            <h3 className="text-base font-semibold">{METRIC_GROUP_LABELS[group]}</h3>
            <div className="grid gap-2 md:grid-cols-2">
              {METRICS.filter((m) => m.group === group).map((metric) => (
                <div key={metric.id} className="rounded-md border p-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium">{metric.label}</span>
                    <Badge variant="outline" className="text-xs">
                      {metric.scope === "user" ? "个人" : "仓库"}
                    </Badge>
                    {metric.heuristic && (
                      <Badge variant="secondary" className="text-xs">
                        启发式
                      </Badge>
                    )}
                  </div>
                  <p className="mt-1 text-muted-foreground">{metric.formula}</p>
                  <p className="mt-1 text-xs text-muted-foreground">归属：{metric.attribution}</p>
                  {metric.excludes.length > 0 && (
                    <p className="mt-1 text-xs text-muted-foreground">
                      排除：{metric.excludes.join("；")}
                    </p>
                  )}
                </div>
              ))}
            </div>
          </section>
        ))}

        <section className="space-y-2">
          <h3 className="text-base font-semibold">数据更新</h3>
          <p className="text-muted-foreground">
            「同步」会在后台重新拉取 GitHub 数据（按游标增量，通常只需几十次请求）；切换仓库或时间
            范围只查本地库，很快。CSV 导出与页面使用同一套口径。
          </p>
        </section>
      </CardContent>
    </Card>
  );
}
