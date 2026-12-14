"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import type { SyncJob } from "@/types/dashboard";

/**
 * 同步任务：触发后轮询进度，完成后回调 onFinished（用来刷新统计数据）。
 */
export function useSync(onFinished?: () => void) {
  const [job, setJob] = useState<SyncJob | null>(null);
  const [starting, setStarting] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const finishedRef = useRef(onFinished);
  finishedRef.current = onFinished;

  const stopPolling = useCallback(() => {
    if (timer.current) {
      clearTimeout(timer.current);
      timer.current = null;
    }
  }, []);

  const poll = useCallback(
    async (jobId: string) => {
      try {
        const res = await fetch(`/api/sync/status?jobId=${jobId}`);
        const json = await res.json();
        if (!json.success) throw new Error(json.error || "查询同步状态失败");

        const next = json.data as SyncJob;
        setJob(next);

        if (next.status === "running") {
          timer.current = setTimeout(() => void poll(jobId), 2000);
          return;
        }

        const failed = next.results.filter((r) => !r.success);
        if (failed.length > 0) {
          toast.error(`同步失败：${failed[0].error ?? "未知错误"}`);
        } else {
          const counts = next.results[0]?.result?.counts;
          toast.success(
            counts
              ? `同步完成：${counts.commits ?? 0} commits · ${counts.pullRequests ?? 0} PR · ${counts.reviews ?? 0} reviews`
              : "同步完成"
          );
        }
        finishedRef.current?.();
      } catch (error) {
        toast.error(error instanceof Error ? error.message : "查询同步状态失败");
      }
    },
    []
  );

  const start = useCallback(
    async (options: { repositoryId?: string; mode?: "incremental" | "full" }) => {
      try {
        setStarting(true);
        const res = await fetch("/api/sync", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(options),
        });
        const json = await res.json();
        if (!json.success) throw new Error(json.error || "触发同步失败");
        if (!json.jobId) {
          toast.info(json.message || "没有可同步的仓库");
          return;
        }
        setJob({
          id: json.jobId,
          status: "running",
          mode: json.mode,
          phase: "queued",
          startedAt: Date.now(),
          finishedAt: null,
          error: null,
          results: [],
        });
        void poll(json.jobId);
      } catch (error) {
        toast.error(error instanceof Error ? error.message : "触发同步失败");
      } finally {
        setStarting(false);
      }
    },
    [poll]
  );

  useEffect(() => stopPolling, [stopPolling]);

  return {
    job,
    starting,
    syncing: starting || job?.status === "running",
    start,
    clear: () => setJob(null),
  };
}
