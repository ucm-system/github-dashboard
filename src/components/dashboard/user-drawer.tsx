"use client";

import { useEffect, useState } from "react";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { ExternalLink, GitCommit, GitMerge, GitPullRequest, MessageSquare } from "lucide-react";
import { formatDate, formatNumber } from "@/lib/format";
import type { UserActivity, UserStatistics } from "@/types/dashboard";

interface UserDrawerProps {
  user: UserStatistics | null;
  repositoryId: string;
  rangeQuery: string;
  onOpenChange: (open: boolean) => void;
}

const STATE_LABEL: Record<string, string> = {
  merged: "已合入",
  open: "仍 open",
  closed: "已关闭",
  APPROVED: "批准",
  COMMENTED: "意见",
  CHANGES_REQUESTED: "要求修改",
  DISMISSED: "已撤销",
};

function stateClass(state: string): string {
  switch (state) {
    case "merged":
    case "APPROVED":
      return "border-positive/40 text-positive";
    case "open":
      return "border-primary/40 text-primary";
    case "CHANGES_REQUESTED":
      return "border-amber-500/40 text-amber-600 dark:text-amber-400";
    default:
      return "text-muted-foreground";
  }
}

function ItemLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="group flex items-start gap-1.5 font-medium leading-snug hover:underline"
    >
      <span className="line-clamp-2">{children}</span>
      <ExternalLink className="mt-0.5 h-3 w-3 shrink-0 opacity-0 transition-opacity group-hover:opacity-70" />
    </a>
  );
}

function EmptyState({ text }: { text: string }) {
  return (
    <Empty className="border-0 py-10">
      <EmptyHeader>
        <EmptyTitle className="text-sm font-normal text-muted-foreground">{text}</EmptyTitle>
        <EmptyDescription className="sr-only">该分类在当前区间没有记录</EmptyDescription>
      </EmptyHeader>
    </Empty>
  );
}

export function UserDrawer({ user, repositoryId, rangeQuery, onOpenChange }: UserDrawerProps) {
  const [state, setState] = useState<{ key: string | null; activity: UserActivity | null }>({
    key: null,
    activity: null,
  });
  const [tab, setTab] = useState("prs");

  const key = user ? `${user.userId}:${repositoryId}:${rangeQuery}` : null;

  useEffect(() => {
    if (!user || !key) return;
    const controller = new AbortController();

    fetch(`/api/users/${user.userId}/activity?repositoryId=${repositoryId}&${rangeQuery}`, {
      signal: controller.signal,
    })
      .then((res) => res.json())
      .then((json) => {
        if (json.success) setState({ key, activity: json.data });
      })
      .catch(() => {
        /* 取消或失败时保持空态 */
      });

    return () => controller.abort();
  }, [user, repositoryId, rangeQuery, key]);

  const activity = state.key === key ? state.activity : null;
  const loading = !!key && state.key !== key;

  const stats = user
    ? [
        { label: "Commits", value: user.commitCount, icon: GitCommit },
        { label: "PR 提出", value: user.prOpenedCount, icon: GitPullRequest },
        { label: "评审意见", value: user.reviewCount, icon: MessageSquare },
        { label: "执行合入", value: user.mergeCount, icon: GitMerge },
      ]
    : [];

  return (
    <Sheet open={!!user} onOpenChange={onOpenChange}>
      <SheetContent className="flex w-full flex-col gap-0 overflow-hidden p-0 sm:max-w-xl">
        <SheetHeader className="space-y-3 border-b p-5">
          <div className="flex items-center gap-3">
            <Avatar className="h-11 w-11">
              <AvatarImage src={user?.userAvatar ?? undefined} alt="" />
              <AvatarFallback>{user?.userName.charAt(0).toUpperCase()}</AvatarFallback>
            </Avatar>
            <div className="min-w-0">
              <SheetTitle className="flex items-center gap-2 truncate">
                {user?.userName}
                {user?.isBot && <Badge variant="secondary">bot</Badge>}
              </SheetTitle>
              <SheetDescription className="truncate">
                {user?.userRealName ? `${user.userRealName} · ` : ""}
                当前区间的活动明细（每类最多 50 条）
              </SheetDescription>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {stats.map((stat) => {
              const Icon = stat.icon;
              return (
                <Card key={stat.label} className="gap-0 py-2 shadow-none">
                  <CardContent className="px-3">
                    <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                      <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                      {stat.label}
                    </div>
                    <div className="mt-0.5 text-lg font-semibold tabular-nums">
                      {formatNumber(stat.value)}
                    </div>
                  </CardContent>
                </Card>
              );
            })}
          </div>
        </SheetHeader>

        {loading ? (
          <div className="space-y-3 p-5">
            {Array.from({ length: 6 }).map((_, i) => (
              <Skeleton key={i} className="h-16 w-full" />
            ))}
          </div>
        ) : activity ? (
          <Tabs value={tab} onValueChange={setTab} className="flex min-h-0 flex-1 flex-col">
            <TabsList className="mx-5 mt-4 grid w-auto grid-cols-4">
              <TabsTrigger value="prs">PR {activity.pullRequests.length}</TabsTrigger>
              <TabsTrigger value="reviews">评审 {activity.reviews.length}</TabsTrigger>
              <TabsTrigger value="merges">合入 {activity.merges.length}</TabsTrigger>
              <TabsTrigger value="commits">提交 {activity.commits.length}</TabsTrigger>
            </TabsList>

            <ScrollArea className="min-h-0 flex-1">
              <TabsContent value="prs" className="mt-0 divide-y px-5 pb-6">
                {activity.pullRequests.length === 0 ? (
                  <EmptyState text="该区间没有 PR" />
                ) : (
                  activity.pullRequests.map((pr) => (
                    <div key={pr.number} className="py-3">
                      <ItemLink href={pr.url}>
                        #{pr.number} {pr.title}
                      </ItemLink>
                      <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                        <Badge variant="outline" className={stateClass(pr.state)}>
                          {STATE_LABEL[pr.state] ?? pr.state}
                        </Badge>
                        <span>提出 {formatDate(pr.createdAt)}</span>
                        {pr.mergedAt && <span>合入 {formatDate(pr.mergedAt)}</span>}
                        <span className="text-positive">+{formatNumber(pr.additions)}</span>
                        <span className="text-negative">-{formatNumber(pr.deletions)}</span>
                      </div>
                    </div>
                  ))
                )}
              </TabsContent>

              <TabsContent value="reviews" className="mt-0 divide-y px-5 pb-6">
                {activity.reviews.length === 0 ? (
                  <EmptyState text="该区间没有评审" />
                ) : (
                  activity.reviews.map((review, i) => (
                    <div key={`${review.prNumber}-${i}`} className="py-3">
                      <ItemLink href={review.url}>
                        #{review.prNumber} {review.prTitle}
                      </ItemLink>
                      <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                        <Badge variant="outline" className={stateClass(review.state)}>
                          {STATE_LABEL[review.state] ?? review.state}
                        </Badge>
                        <span>{formatDate(review.submittedAt)}</span>
                      </div>
                    </div>
                  ))
                )}
              </TabsContent>

              <TabsContent value="merges" className="mt-0 divide-y px-5 pb-6">
                {activity.merges.length === 0 ? (
                  <EmptyState text="该区间没有执行合入" />
                ) : (
                  activity.merges.map((merge) => (
                    <div key={merge.number} className="py-3">
                      <ItemLink href={merge.url}>
                        #{merge.number} {merge.title}
                      </ItemLink>
                      <div className="mt-1 text-xs text-muted-foreground">
                        合入 {formatDate(merge.mergedAt)}
                      </div>
                    </div>
                  ))
                )}
              </TabsContent>

              <TabsContent value="commits" className="mt-0 divide-y px-5 pb-6">
                {activity.commits.length === 0 ? (
                  <EmptyState text="该区间没有提交" />
                ) : (
                  activity.commits.map((commit) => (
                    <div key={commit.sha} className="py-3">
                      <ItemLink href={commit.url}>{commit.message}</ItemLink>
                      <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                        <code className="rounded bg-muted px-1 py-0.5">{commit.sha.slice(0, 7)}</code>
                        <span>{formatDate(commit.commitDate)}</span>
                        {commit.prNumber && <span>#{commit.prNumber}</span>}
                      </div>
                    </div>
                  ))
                )}
              </TabsContent>
            </ScrollArea>
          </Tabs>
        ) : (
          <EmptyState text="没有取到明细数据" />
        )}
      </SheetContent>
    </Sheet>
  );
}
