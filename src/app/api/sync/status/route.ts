import { NextRequest, NextResponse } from "next/server";
import { getClient } from "@/storage/database/db";
import { getJob, listJobs, isRepositorySyncing } from "@/lib/sync/job-runner";

/**
 * 同步状态。
 *
 *   ?jobId=xxx  返回该任务的阶段、计数、错误、限流余量
 *   （不带参数） 返回最近的任务列表 + 每个仓库的同步状态（last_synced_at 等）
 */
export async function GET(request: NextRequest) {
  try {
    const jobId = request.nextUrl.searchParams.get("jobId");

    if (jobId) {
      const job = getJob(jobId);
      if (!job) {
        return NextResponse.json({ error: "任务不存在或已过期", success: false }, { status: 404 });
      }
      return NextResponse.json({ data: job, success: true });
    }

    const client = await getClient();
    const rs = await client.execute(
      `SELECT id, owner, name, last_synced_at, last_sync_status, last_sync_error, pr_cursor, default_branch
       FROM repositories ORDER BY created_at`
    );

    const repositories = rs.rows.map((row) => ({
      id: String(row.id),
      repository: `${row.owner}/${row.name}`,
      lastSyncedAt: row.last_synced_at ? new Date(Number(row.last_synced_at) * 1000).toISOString() : null,
      lastSyncStatus: (row.last_sync_status as string | null) ?? null,
      lastSyncError: (row.last_sync_error as string | null) ?? null,
      defaultBranch: (row.default_branch as string | null) ?? null,
      syncing: isRepositorySyncing(String(row.id)),
    }));

    const runsRs = await client.execute(
      `SELECT id, repository_id, mode, status, started_at, finished_at, phase, counts, error, rate_limit
       FROM sync_runs ORDER BY started_at DESC LIMIT 20`
    );
    const runs = runsRs.rows.map((row) => ({
      id: String(row.id),
      repositoryId: String(row.repository_id),
      mode: String(row.mode),
      status: String(row.status),
      startedAt: new Date(Number(row.started_at) * 1000).toISOString(),
      finishedAt: row.finished_at ? new Date(Number(row.finished_at) * 1000).toISOString() : null,
      phase: (row.phase as string | null) ?? null,
      counts: row.counts ? JSON.parse(String(row.counts)) : null,
      error: (row.error as string | null) ?? null,
      rateLimit: row.rate_limit ? JSON.parse(String(row.rate_limit)) : null,
    }));

    return NextResponse.json({
      data: { jobs: listJobs(), repositories, runs },
      success: true,
    });
  } catch (error) {
    console.error("[sync/status] 查询失败:", error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "查询失败", success: false },
      { status: 500 }
    );
  }
}
