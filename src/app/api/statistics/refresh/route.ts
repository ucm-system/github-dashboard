import { after, NextRequest, NextResponse } from "next/server";
import { getClient } from "@/storage/database/db";
import { startSyncJob } from "@/lib/sync/job-runner";

/**
 * 单仓库同步（兼容旧接口）。
 *
 * 逻辑已经合并到 src/lib/sync/sync-service.ts，这里只做参数适配：
 * 立即返回 jobId，进度用 GET /api/sync/status 查询。
 */
export async function POST(request: NextRequest) {
  try {
    const body = await request.json().catch(() => ({}) as Record<string, unknown>);
    const repositoryId = typeof body.repositoryId === "string" ? body.repositoryId : null;

    if (!repositoryId) {
      return NextResponse.json(
        { error: "repositoryId 不能为空", success: false },
        { status: 400 }
      );
    }

    const client = await getClient();
    const rs = await client.execute({
      sql: "SELECT id, github_token FROM repositories WHERE id = ?",
      args: [repositoryId],
    });
    const repo = rs.rows[0];
    if (!repo) {
      return NextResponse.json({ error: "仓库不存在", success: false }, { status: 404 });
    }
    if (!repo.github_token) {
      return NextResponse.json(
        { error: "该仓库没有配置 GitHub token", success: false },
        { status: 400 }
      );
    }

    const mode = body.mode === "full" || body.fullSync === true ? "full" : "incremental";
    const { job, skipped, done } = startSyncJob({ repositoryIds: [repositoryId], mode });
    after(async () => {
      await done;
    });

    return NextResponse.json({
      jobId: job.id,
      status: job.status,
      mode: job.mode,
      skipped,
      success: true,
    });
  } catch (error) {
    console.error("[refresh] 触发同步失败:", error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "同步失败", success: false },
      { status: 500 }
    );
  }
}
