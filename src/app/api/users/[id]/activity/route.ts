import { NextRequest, NextResponse } from "next/server";
import { getClient } from "@/storage/database/db";
import { resolveTimeRange, TimeRangeError } from "@/lib/time-range";

/**
 * 用户明细下钻：在当前区间内，该用户的 PR / review / commit / 合入记录。
 * 每类最多返回 50 条，按时间倒序。
 */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const sp = request.nextUrl.searchParams;
    const repositoryId = sp.get("repositoryId");

    if (!repositoryId) {
      return NextResponse.json({ error: "repositoryId 不能为空", success: false }, { status: 400 });
    }

    const client = await getClient();
    const repoRs = await client.execute({
      sql: "SELECT owner, name, timezone FROM repositories WHERE id = ?",
      args: [repositoryId],
    });
    const repo = repoRs.rows[0];
    if (!repo) {
      return NextResponse.json({ error: "仓库不存在", success: false }, { status: 404 });
    }

    const userRs = await client.execute({
      sql: "SELECT id, github_login, real_name, avatar_url FROM users WHERE id = ?",
      args: [id],
    });
    const user = userRs.rows[0];
    if (!user) {
      return NextResponse.json({ error: "用户不存在", success: false }, { status: 404 });
    }

    const range = resolveTimeRange(
      {
        from: sp.get("from") ?? sp.get("startDate"),
        to: sp.get("to") ?? sp.get("endDate"),
        days: sp.get("days"),
      },
      repo.timezone as string | null
    );

    const owner = String(repo.owner);
    const name = String(repo.name);
    const base = `https://github.com/${owner}/${name}`;
    const args = [repositoryId, id, range.fromTs, range.toExclusiveTs];

    const [prRs, reviewRs, commitRs, mergeRs] = await Promise.all([
      client.execute({
        sql: `SELECT pr_number, title, state, created_at, merged_at, closed_at, additions, deletions
              FROM pull_requests
              WHERE repository_id = ? AND user_id = ?
                AND (
                  (created_at >= ? AND created_at < ?)
                  OR (merged_at >= ? AND merged_at < ?)
                  OR (closed_at >= ? AND closed_at < ?)
                )
              ORDER BY created_at DESC LIMIT 50`,
        args: [
          repositoryId,
          id,
          range.fromTs,
          range.toExclusiveTs,
          range.fromTs,
          range.toExclusiveTs,
          range.fromTs,
          range.toExclusiveTs,
        ],
      }),
      client.execute({
        sql: `SELECT rv.pr_number, rv.state, rv.submitted_at, pr.title
              FROM pull_request_reviews rv
              LEFT JOIN pull_requests pr
                ON pr.repository_id = rv.repository_id AND pr.pr_number = rv.pr_number
              WHERE rv.repository_id = ? AND rv.user_id = ?
                AND rv.submitted_at >= ? AND rv.submitted_at < ?
              ORDER BY rv.submitted_at DESC LIMIT 50`,
        args,
      }),
      client.execute({
        sql: `SELECT sha, message, commit_date, pr_number
              FROM commits
              WHERE repository_id = ? AND user_id = ?
                AND commit_date >= ? AND commit_date < ?
              ORDER BY commit_date DESC LIMIT 50`,
        args,
      }),
      client.execute({
        sql: `SELECT pr_number, title, merged_at
              FROM pull_requests
              WHERE repository_id = ? AND merged_by_user_id = ?
                AND state = 'merged' AND merged_at >= ? AND merged_at < ?
              ORDER BY merged_at DESC LIMIT 50`,
        args,
      }),
    ]);

    const iso = (value: unknown) =>
      value == null ? null : new Date(Number(value) * 1000).toISOString();

    return NextResponse.json({
      data: {
        user: {
          id: String(user.id),
          login: String(user.github_login),
          realName: (user.real_name as string | null) ?? null,
          avatarUrl: (user.avatar_url as string | null) ?? null,
        },
        repository: { owner, name },
        range: { from: range.from, to: range.to },
        pullRequests: prRs.rows.map((row) => ({
          number: Number(row.pr_number),
          title: (row.title as string | null) ?? null,
          state: String(row.state),
          createdAt: iso(row.created_at),
          mergedAt: iso(row.merged_at),
          closedAt: iso(row.closed_at),
          additions: Number(row.additions ?? 0),
          deletions: Number(row.deletions ?? 0),
          url: `${base}/pull/${row.pr_number}`,
        })),
        reviews: reviewRs.rows.map((row) => ({
          prNumber: Number(row.pr_number),
          prTitle: (row.title as string | null) ?? null,
          state: String(row.state),
          submittedAt: iso(row.submitted_at),
          url: `${base}/pull/${row.pr_number}#pullrequestreview`,
        })),
        commits: commitRs.rows.map((row) => ({
          sha: String(row.sha),
          message: (row.message as string | null) ?? null,
          commitDate: iso(row.commit_date),
          prNumber: row.pr_number == null ? null : Number(row.pr_number),
          url: `${base}/commit/${row.sha}`,
        })),
        merges: mergeRs.rows.map((row) => ({
          number: Number(row.pr_number),
          title: (row.title as string | null) ?? null,
          mergedAt: iso(row.merged_at),
          url: `${base}/pull/${row.pr_number}`,
        })),
      },
      success: true,
    });
  } catch (error) {
    if (error instanceof TimeRangeError) {
      return NextResponse.json({ error: error.message, success: false }, { status: 400 });
    }
    console.error("[activity] 查询失败:", error);
    return NextResponse.json({ error: "查询失败", success: false }, { status: 500 });
  }
}
