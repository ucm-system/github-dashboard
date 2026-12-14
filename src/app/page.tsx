"use client";

import { Suspense, useMemo, useState } from "react";
import dynamic from "next/dynamic";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Download, GitBranch } from "lucide-react";

import { AppHeader } from "@/components/dashboard/app-header";
import { TimeRangePicker } from "@/components/dashboard/time-range-picker";
import { KpiCards } from "@/components/dashboard/kpi-cards";
import { ContributionHeatmap } from "@/components/dashboard/contribution-heatmap";
import { FlowMetricsPanel } from "@/components/dashboard/flow-metrics-panel";
import { UserTable } from "@/components/dashboard/user-table";
import { UserDrawer } from "@/components/dashboard/user-drawer";
import { RepositoryGrid } from "@/components/dashboard/repository-grid";
import { MethodologyPanel } from "@/components/dashboard/methodology-panel";
import { UserManagerDialog } from "@/components/dashboard/user-manager-dialog";

import { useDashboardParams } from "@/hooks/use-dashboard-params";
import { useRepositories } from "@/hooks/use-repositories";
import { useStatistics } from "@/hooks/use-statistics";
import { useSync } from "@/hooks/use-sync";
import {
  rangeQuery,
  resolveRangeParams,
  type RangePreset,
} from "@/lib/time-range-client";
import type { StatisticsResponse, UserStatistics } from "@/types/dashboard";

const TrendChart = dynamic(() => import("@/components/dashboard/trend-chart"), {
  ssr: false,
  loading: () => <Skeleton className="h-[360px] w-full" />,
});

function Dashboard() {
  const { params, update } = useDashboardParams();
  const {
    repositories,
    loading: reposLoading,
    reload: reloadRepos,
    add,
    update: updateRepo,
    remove,
  } = useRepositories();

  const [drawerUser, setDrawerUser] = useState<UserStatistics | null>(null);
  const [userManagerOpen, setUserManagerOpen] = useState(false);

  const selectedRepoId = params.repo || repositories[0]?.id || "";
  const preset = (params.range || "30") as RangePreset;
  const rangeParams = resolveRangeParams(preset, params.from, params.to);
  const query = rangeParams ? rangeQuery(rangeParams) : null;

  const statsUrl = useMemo(() => {
    if (!selectedRepoId || !query) return null;
    const flags = `includeBots=${params.bots ? 1 : 0}&includeSelfReviews=${params.self ? 1 : 0}`;
    return `/api/statistics?repositoryId=${selectedRepoId}&${query}&${flags}`;
  }, [selectedRepoId, query, params.bots, params.self]);

  const { data, loading, error, reload } = useStatistics<StatisticsResponse>(statsUrl);
  const sync = useSync(() => {
    reload();
    void reloadRepos();
  });

  const users = useMemo(() => data?.users ?? [], [data]);
  const filteredUsers = useMemo(() => {
    const q = params.q.trim().toLowerCase();
    if (!q) return users;
    return users.filter(
      (u) =>
        u.userName.toLowerCase().includes(q) || (u.userRealName ?? "").toLowerCase().includes(q)
    );
  }, [users, params.q]);

  const emptyReason: "none" | "no-sync" | "no-activity" | "filtered" = !data
    ? "none"
    : users.length === 0
      ? data.meta.lastSyncedAt
        ? "no-activity"
        : "no-sync"
      : filteredUsers.length === 0
        ? "filtered"
        : "none";

  const handleSort = (key: string) => {
    if (params.sort === key) {
      update({ dir: params.dir === "asc" ? "desc" : "asc" });
    } else {
      update({ sort: key, dir: "desc" });
    }
  };

  const exportCsv = () => {
    if (!selectedRepoId || !query) return;
    const flags = `includeBots=${params.bots ? 1 : 0}&includeSelfReviews=${params.self ? 1 : 0}`;
    window.location.href = `/api/export?repositoryId=${selectedRepoId}&${query}&${flags}`;
  };

  if (!reposLoading && repositories.length === 0) {
    return (
      <div className="min-h-screen bg-background">
        <AppHeader
          repositories={repositories}
          selectedRepoId={selectedRepoId}
          onSelectRepo={(id) => update({ repo: id })}
          onAddRepository={add}
          onOpenUserManager={() => setUserManagerOpen(true)}
        />
        <main className="container mx-auto px-4 py-6">
          <Card>
            <CardContent className="flex flex-col items-center justify-center py-16">
              <GitBranch className="mb-4 h-16 w-16 text-muted-foreground" aria-hidden="true" />
              <h2 className="mb-2 text-lg font-semibold">还没有仓库</h2>
              <p className="mb-4 text-center text-muted-foreground">
                点击右上角的「添加仓库」，填入仓库地址和 GitHub Token 即可开始统计
              </p>
            </CardContent>
          </Card>
        </main>
        <UserManagerDialog
          open={userManagerOpen}
          onOpenChange={setUserManagerOpen}
          onSaved={reload}
        />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background">
      <AppHeader
        repositories={repositories}
        selectedRepoId={selectedRepoId}
        onSelectRepo={(id) => update({ repo: id })}
        onAddRepository={add}
        onOpenUserManager={() => setUserManagerOpen(true)}
      />

      <main className="container mx-auto space-y-4 px-4 py-6">
        <Tabs
          value={params.tab}
          onValueChange={(tab) => update({ tab })}
          className="space-y-4"
        >
          <div className="flex flex-wrap items-center gap-3">
            <TabsList>
              <TabsTrigger value="dashboard">看板</TabsTrigger>
              <TabsTrigger value="repositories">仓库</TabsTrigger>
              <TabsTrigger value="methodology">统计口径</TabsTrigger>
            </TabsList>

            <div className="ml-auto flex flex-wrap items-center gap-2">
              <TimeRangePicker
                preset={preset}
                from={params.from}
                to={params.to}
                onChange={(next) =>
                  update({
                    range: next.preset ?? preset,
                    ...(next.from !== undefined ? { from: next.from } : {}),
                    ...(next.to !== undefined ? { to: next.to } : {}),
                  })
                }
              />
              <Button variant="outline" onClick={exportCsv} disabled={!data || users.length === 0}>
                <Download className="mr-2 h-4 w-4" />
                导出 CSV
              </Button>
            </div>
          </div>

          <TabsContent value="dashboard" className="space-y-4">
            {error && (
              <Card>
                <CardContent className="py-4 text-sm text-destructive">{error}</CardContent>
              </Card>
            )}

            {data && <KpiCards totals={data.totals} previous={data.previousTotals} flow={data.flow} />}

            {data?.trends && data.trends.length > 0 && (
              <TrendChart trends={data.trends} bucket={data.meta.bucket} />
            )}

            {data?.trends && data.meta.bucket === "day" && (
              <ContributionHeatmap trends={data.trends} metric="commits" />
            )}

            {data && <FlowMetricsPanel flow={data.flow} />}

            {data && (
              <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                <span>数据质量：</span>
                {!params.bots && data.quality.botsHidden > 0 && (
                  <Badge variant="outline">已隐藏 {data.quality.botsHidden} 个 bot 账号</Badge>
                )}
                {!params.self && data.quality.selfReviewsHidden > 0 && (
                  <Badge variant="outline">已隐藏 {data.quality.selfReviewsHidden} 条自评</Badge>
                )}
                {data.quality.unlinkedCommits > 0 && (
                  <Badge variant="outline">
                    {data.quality.unlinkedCommits} 个未关联作者的 commit
                  </Badge>
                )}
                {data.quality.missingMergedBy > 0 && (
                  <Badge variant="outline">{data.quality.missingMergedBy} 个 PR 缺少合入人</Badge>
                )}
                {data.quality.botsHidden === 0 &&
                  data.quality.selfReviewsHidden === 0 &&
                  data.quality.unlinkedCommits === 0 &&
                  data.quality.missingMergedBy === 0 && <span>无异常</span>}
              </div>
            )}

            <UserTable
              users={filteredUsers}
              totals={data?.totals ?? {
                commits: 0,
                prOpened: 0,
                prMerged: 0,
                prClosed: 0,
                prStillOpen: 0,
                reviews: 0,
                selfReviews: 0,
                validReviews: 0,
                approvals: 0,
                inlineComments: 0,
                issueComments: 0,
                merges: 0,
                issues: 0,
                additions: 0,
                deletions: 0,
                users: 0,
              }}
              loading={loading}
              sort={params.sort}
              dir={params.dir}
              onSortChange={handleSort}
              search={params.q}
              onSearchChange={(q) => update({ q })}
              includeBots={params.bots}
              includeSelfReviews={params.self}
              onToggleBots={(value) => update({ bots: value })}
              onToggleSelfReviews={(value) => update({ self: value })}
              onSelectUser={setDrawerUser}
              emptyReason={emptyReason}
            />
          </TabsContent>

          <TabsContent value="repositories">
            <RepositoryGrid
              repositories={repositories}
              onUpdate={updateRepo}
              onRemove={async (id) => {
                const ok = await remove(id);
                if (ok && id === selectedRepoId) update({ repo: "" });
                return ok;
              }}
              onSync={(repositoryId, mode) => sync.start({ repositoryId, mode })}
              syncing={sync.syncing}
              job={sync.job}
            />
          </TabsContent>

          <TabsContent value="methodology">
            <MethodologyPanel />
          </TabsContent>
        </Tabs>
      </main>

      <UserDrawer
        user={drawerUser}
        repositoryId={selectedRepoId}
        rangeQuery={query ?? "days=30"}
        onOpenChange={(open) => !open && setDrawerUser(null)}
      />

      <UserManagerDialog
        open={userManagerOpen}
        onOpenChange={setUserManagerOpen}
        onSaved={reload}
      />
    </div>
  );
}

export default function Page() {
  return (
    <Suspense
      fallback={
        <div className="container mx-auto space-y-4 px-4 py-6">
          <Skeleton className="h-16 w-full" />
          <Skeleton className="h-32 w-full" />
          <Skeleton className="h-96 w-full" />
        </div>
      }
    >
      <Dashboard />
    </Suspense>
  );
}
