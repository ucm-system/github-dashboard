"use client";

import { useEffect, useState } from "react";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { ExternalLink } from "lucide-react";
import { formatDate } from "@/lib/format";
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

export function UserDrawer({ user, repositoryId, rangeQuery, onOpenChange }: UserDrawerProps) {
  const [state, setState] = useState<{ key: string | null; activity: UserActivity | null }>({
    key: null,
    activity: null,
  });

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

  return (
    <Sheet open={!!user} onOpenChange={onOpenChange}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-xl">
        <SheetHeader>
          <SheetTitle>{user?.userName}</SheetTitle>
          <SheetDescription>
            {user?.userRealName ? `${user.userRealName} · ` : ""}
            区间内活动明细（每类最多 50 条）
          </SheetDescription>
        </SheetHeader>

        {loading && (
          <div className="mt-6 space-y-2">
            {Array.from({ length: 5 }).map((_, i) => (
              <Skeleton key={i} className="h-12 w-full" />
            ))}
          </div>
        )}

        {!loading && activity && (
          <div className="mt-6 space-y-6 text-sm">
            <section>
              <h3 className="mb-2 font-semibold">PR（{activity.pullRequests.length}）</h3>
              {activity.pullRequests.length === 0 ? (
                <p className="text-muted-foreground">无</p>
              ) : (
                <ul className="space-y-2">
                  {activity.pullRequests.map((pr) => (
                    <li key={pr.number} className="rounded-md border p-2">
                      <a
                        href={pr.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex items-start gap-1 font-medium hover:underline"
                      >
                        <span className="truncate">
                          #{pr.number} {pr.title}
                        </span>
                        <ExternalLink className="mt-0.5 h-3 w-3 shrink-0" />
                      </a>
                      <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                        <Badge variant="outline">{STATE_LABEL[pr.state] ?? pr.state}</Badge>
                        <span>提出 {formatDate(pr.createdAt)}</span>
                        {pr.mergedAt && <span>合入 {formatDate(pr.mergedAt)}</span>}
                        <span className="text-positive">+{pr.additions}</span>
                        <span className="text-negative">-{pr.deletions}</span>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section>
              <h3 className="mb-2 font-semibold">评审（{activity.reviews.length}）</h3>
              {activity.reviews.length === 0 ? (
                <p className="text-muted-foreground">无</p>
              ) : (
                <ul className="space-y-2">
                  {activity.reviews.map((review, i) => (
                    <li key={`${review.prNumber}-${i}`} className="rounded-md border p-2">
                      <a
                        href={review.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex items-start gap-1 font-medium hover:underline"
                      >
                        <span className="truncate">
                          #{review.prNumber} {review.prTitle}
                        </span>
                        <ExternalLink className="mt-0.5 h-3 w-3 shrink-0" />
                      </a>
                      <div className="mt-1 flex items-center gap-2 text-xs text-muted-foreground">
                        <Badge variant="outline">{STATE_LABEL[review.state] ?? review.state}</Badge>
                        <span>{formatDate(review.submittedAt)}</span>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section>
              <h3 className="mb-2 font-semibold">执行合入（{activity.merges.length}）</h3>
              {activity.merges.length === 0 ? (
                <p className="text-muted-foreground">无</p>
              ) : (
                <ul className="space-y-2">
                  {activity.merges.map((merge) => (
                    <li key={merge.number} className="rounded-md border p-2">
                      <a
                        href={merge.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex items-start gap-1 font-medium hover:underline"
                      >
                        <span className="truncate">
                          #{merge.number} {merge.title}
                        </span>
                        <ExternalLink className="mt-0.5 h-3 w-3 shrink-0" />
                      </a>
                      <div className="text-xs text-muted-foreground">
                        合入 {formatDate(merge.mergedAt)}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section>
              <h3 className="mb-2 font-semibold">Commits（{activity.commits.length}）</h3>
              {activity.commits.length === 0 ? (
                <p className="text-muted-foreground">无</p>
              ) : (
                <ul className="space-y-2">
                  {activity.commits.map((commit) => (
                    <li key={commit.sha} className="rounded-md border p-2">
                      <a
                        href={commit.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex items-start gap-1 font-medium hover:underline"
                      >
                        <span className="truncate">{commit.message}</span>
                        <ExternalLink className="mt-0.5 h-3 w-3 shrink-0" />
                      </a>
                      <div className="text-xs text-muted-foreground">
                        {commit.sha.slice(0, 7)} · {formatDate(commit.commitDate)}
                        {commit.prNumber ? ` · #${commit.prNumber}` : ""}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        )}
      </SheetContent>
    </Sheet>
  );
}
