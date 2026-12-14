import { after, NextRequest, NextResponse } from "next/server";
import { getClient } from "@/storage/database/db";
import { startSyncJob } from "@/lib/sync/job-runner";

/**
 * 触发同步（异步任务）。
 *
 * body:
 *   repositoryId  可选；不传则同步所有启用的仓库
 *   mode          incremental（默认）| full
 *   fullSync      true 等价于 mode=full（兼容旧调用）
 *   days          已忽略：增量同步按 updated_at 游标推进，不再需要时间窗口
 *
 * 立即返回 jobId，进度通过 GET /api/sync/status 查询。
 */
export async function POST(request: NextRequest) {
  try {
    const body = await request.json().catch(() => ({}) as Record<string, unknown>);
    const mode = body.mode === "full" || body.fullSync === true ? "full" : "incremental";
    const repositoryId = typeof body.repositoryId === "string" ? body.repositoryId : null;

    let repositoryIds: string[] = [];
    if (repositoryId) {
      repositoryIds = [repositoryId];
    } else {
      const client = await getClient();
      const rs = await client.execute(
        `SELECT id FROM repositories
         WHERE is_active = 1 AND github_token IS NOT NULL AND github_token <> ''`
      );
      repositoryIds = rs.rows.map((row) => String(row.id));
    }

    if (repositoryIds.length === 0) {
      return NextResponse.json({
        message: "没有可同步的仓库（需要启用且配置 token）",
        jobId: null,
        success: true,
      });
    }

    const { job, skipped, done } = startSyncJob({ repositoryIds, mode });
    after(async () => {
      await done;
    });

    return NextResponse.json({
      jobId: job.id,
      status: job.status,
      mode: job.mode,
      repositories: job.repositoryIds,
      skipped,
      success: true,
    });
  } catch (error) {
    console.error("[sync] 触发同步失败:", error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "同步失败", success: false },
      { status: 500 }
    );
  }
}
