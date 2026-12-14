import { syncRepository, type SyncMode, type SyncResult } from "./sync-service";

/**
 * 进程内同步任务表。
 *
 * 全量回填可能跑几十分钟，放在前端请求里必然超时，所以同步改成异步任务：
 * POST 立即返回 jobId，页面轮询 GET /api/sync/status 拿阶段与计数。
 *
 * 状态放在 globalThis 上，避免开发模式 HMR 之后任务表被重置。
 */

export interface SyncJobResult {
  repositoryId: string;
  repository?: string;
  success: boolean;
  error?: string;
  result?: SyncResult;
}

export interface SyncJob {
  id: string;
  status: "running" | "success" | "error";
  mode: SyncMode;
  repositoryIds: string[];
  startedAt: number;
  finishedAt: number | null;
  phase: string;
  results: SyncJobResult[];
  error: string | null;
}

interface JobStore {
  jobs: Map<string, SyncJob>;
  runningRepos: Set<string>;
}

const globalForJobs = globalThis as unknown as { __syncJobs?: JobStore };
const store: JobStore =
  globalForJobs.__syncJobs ?? (globalForJobs.__syncJobs = { jobs: new Map(), runningRepos: new Set() });

const MAX_JOBS = 20;

function prune() {
  if (store.jobs.size <= MAX_JOBS) return;
  const finished = [...store.jobs.values()]
    .filter((job) => job.finishedAt !== null)
    .sort((a, b) => (a.finishedAt ?? 0) - (b.finishedAt ?? 0));
  while (store.jobs.size > MAX_JOBS && finished.length > 0) {
    const job = finished.shift();
    if (job) store.jobs.delete(job.id);
  }
}

export function isRepositorySyncing(repositoryId: string): boolean {
  return store.runningRepos.has(repositoryId);
}

export function getJob(jobId: string): SyncJob | null {
  return store.jobs.get(jobId) ?? null;
}

export function listJobs(): SyncJob[] {
  return [...store.jobs.values()].sort((a, b) => b.startedAt - a.startedAt);
}

export function startSyncJob(options: {
  repositoryIds: string[];
  mode: SyncMode;
}): { job: SyncJob; skipped: string[]; done: Promise<void> } {
  const skipped = options.repositoryIds.filter((id) => store.runningRepos.has(id));
  const runnable = options.repositoryIds.filter((id) => !store.runningRepos.has(id));

  const job: SyncJob = {
    id: `job_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`,
    status: "running",
    mode: options.mode,
    repositoryIds: runnable,
    startedAt: Date.now(),
    finishedAt: null,
    phase: "queued",
    results: [],
    error: null,
  };

  store.jobs.set(job.id, job);
  prune();

  if (runnable.length === 0) {
    job.status = "success";
    job.finishedAt = Date.now();
    job.phase = "skipped";
    return { job, skipped, done: Promise.resolve() };
  }

  // 调用方用 next/server 的 after() 托管这个 promise，避免响应返回后任务被回收。
  return { job, skipped, done: runJob(job) };
}

async function runJob(job: SyncJob): Promise<void> {
  for (const repositoryId of job.repositoryIds) {
    if (store.runningRepos.has(repositoryId)) {
      job.results.push({ repositoryId, success: false, error: "该仓库已有同步任务在运行" });
      continue;
    }

    store.runningRepos.add(repositoryId);
    try {
      const result = await syncRepository(repositoryId, {
        mode: job.mode,
        onProgress: (phase, detail) => {
          job.phase = detail ? `${phase} · ${detail}` : phase;
        },
      });
      job.results.push({
        repositoryId,
        repository: result.repository,
        success: true,
        result,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      job.results.push({ repositoryId, success: false, error: message });
      job.error = message;
    } finally {
      store.runningRepos.delete(repositoryId);
    }
  }

  job.status = job.error ? "error" : "success";
  job.finishedAt = Date.now();
  job.phase = job.error ? "failed" : "done";
}
