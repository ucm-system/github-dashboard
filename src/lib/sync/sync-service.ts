import { getClient } from "@/storage/database/db";
import {
  rawDataManager,
  type ActorInput,
  type CommitRow,
  type IssueCommentRow,
  type IssueRow,
  type PullRequestRow,
  type ReviewCommentRow,
  type ReviewRow,
} from "@/storage/database/rawDataManager";
import { GitHubClient } from "@/lib/github-client";
import {
  fetchPullRequestsPage,
  fetchRemainingCommits,
  fetchRemainingReviews,
  isBotActor,
  type GqlActor,
  type GqlCommit,
  type GqlPullRequest,
  type GqlReview,
} from "@/lib/github-graphql";
import { readToken } from "@/lib/crypto";
import { DEFAULT_TIMEZONE } from "@/lib/time-range";

/**
 * 唯一的同步管线。`/api/sync` 与 `/api/statistics/refresh` 都只做参数适配，
 * 之前两份 200+ 行的重复逻辑已经合并到这里。
 *
 * 流程（增量模式）：
 *   1. PR：GraphQL 按 updated_at 降序分页，updatedAt 早于「上次游标 - 重叠窗口」即停；
 *      另外每次都把所有 open PR 重新拉一遍，防止状态变化漏掉。
 *   2. Commits：REST /commits?sha=默认分支&since=，带 ETag。
 *   3. Issues：REST /issues?since=&sort=updated。
 *   4. 评论：REST /pulls/comments 与 /issues/comments（since 增量）。
 *   5. 写库：批量 ON CONFLICT upsert + 事务。
 *   6. 记录：sync_runs + repositories.last_synced_at / pr_cursor / 状态。
 *
 * 全量模式（首次同步或重建）不做提前停止，把所有 PR 枚举一遍。
 */

export type SyncMode = "incremental" | "full";

export interface SyncOptions {
  mode?: SyncMode;
  /** 增量窗口的重叠天数，避免边界漏数据 */
  overlapDays?: number;
  onProgress?: (phase: string, detail?: string) => void;
}

export interface SyncCounts {
  commits: number;
  pullRequests: number;
  reviews: number;
  prCommits: number;
  issues: number;
  reviewComments: number;
  issueComments: number;
  users: number;
}

export interface SyncResult {
  repositoryId: string;
  repository: string;
  mode: SyncMode;
  counts: SyncCounts;
  requests: number;
  notModified: number;
  rateLimit: { remaining: number | null; limit: number | null; resetAt: number | null };
  durationSeconds: number;
  runId: string;
}

interface RestUser {
  login: string;
  id: number;
  avatar_url: string | null;
  type?: string;
}

interface RestCommit {
  sha: string;
  commit: {
    message: string;
    author: { name: string | null; email: string | null; date: string | null } | null;
    committer: { name: string | null; email: string | null; date: string | null } | null;
  };
  author: RestUser | null;
  parents?: Array<{ sha: string }>;
}

interface RestIssue {
  number: number;
  state: string;
  title: string | null;
  created_at: string;
  closed_at: string | null;
  updated_at: string | null;
  user: RestUser | null;
  pull_request?: unknown;
}

interface RestComment {
  id: number;
  body: string | null;
  created_at: string;
  user: RestUser | null;
  pull_request_url?: string;
  issue_url?: string;
}

const toSeconds = (iso: string | null | undefined): number | null => {
  if (!iso) return null;
  const ts = Math.floor(new Date(iso).getTime() / 1000);
  return Number.isFinite(ts) ? ts : null;
};

const toIso = (seconds: number): string => new Date(seconds * 1000).toISOString();

const numberFromUrl = (url: string | undefined): number | null => {
  if (!url) return null;
  const match = url.match(/\/(\d+)$/);
  return match ? Number(match[1]) : null;
};

const actorFromRest = (user: RestUser | null): ActorInput | null =>
  user?.login
    ? {
        login: user.login,
        avatarUrl: user.avatar_url ?? null,
        type: user.type ?? null,
        githubId: user.id ?? null,
      }
    : null;

const actorFromGql = (actor: GqlActor | null | undefined): ActorInput | null =>
  actor?.login
    ? {
        login: actor.login,
        avatarUrl: actor.avatarUrl ?? null,
        type: actor.__typename ?? null,
        githubId: actor.databaseId ?? null,
      }
    : null;

export async function syncRepository(
  repositoryId: string,
  options: SyncOptions = {}
): Promise<SyncResult> {
  const startedAt = Date.now();
  const client = await getClient();

  const repoRs = await client.execute({
    sql: `SELECT id, owner, name, github_token, default_branch, pr_cursor, last_synced_at, timezone
          FROM repositories WHERE id = ?`,
    args: [repositoryId],
  });
  const repo = repoRs.rows[0];
  if (!repo) throw new Error("仓库不存在");

  const owner = String(repo.owner);
  const name = String(repo.name);
  const token = readToken(repo.github_token as string);
  if (!token) throw new Error("该仓库没有配置 GitHub token");

  const prCursor = repo.pr_cursor == null ? null : Number(repo.pr_cursor);
  const lastSyncedAt = repo.last_synced_at == null ? null : Number(repo.last_synced_at);
  const requestedMode = options.mode ?? "incremental";
  // 没有游标也没有同步记录时，"增量"没有意义，直接按全量跑。
  const mode: SyncMode =
    requestedMode === "full" || (prCursor === null && lastSyncedAt === null)
      ? "full"
      : "incremental";

  const overlap = (options.overlapDays ?? 2) * 86400;
  const anchor = [prCursor, lastSyncedAt].filter((v): v is number => v !== null);
  const cutoff = mode === "incremental" ? Math.min(...anchor) - overlap : null;
  const sinceIso = cutoff !== null && cutoff > 0 ? toIso(cutoff) : undefined;

  const runRs = await client.execute({
    sql: `INSERT INTO sync_runs (id, repository_id, mode, status, started_at, phase)
          VALUES (lower(hex(randomblob(16))), ?, ?, 'running', strftime('%s','now'), 'init')
          RETURNING id`,
    args: [repositoryId, mode],
  });
  const runId = String(runRs.rows[0].id);

  const gh = new GitHubClient(token, { concurrency: 4 });
  const counts: SyncCounts = {
    commits: 0,
    pullRequests: 0,
    reviews: 0,
    prCommits: 0,
    issues: 0,
    reviewComments: 0,
    issueComments: 0,
    users: 0,
  };

  const setPhase = async (phase: string, detail?: string) => {
    options.onProgress?.(phase, detail);
    await client.execute({
      sql: `UPDATE sync_runs SET phase = ?, counts = ? WHERE id = ?`,
      args: [phase, JSON.stringify(counts), runId],
    });
  };

  try {
    // —— 仓库信息（默认分支）——
    await setPhase("repo");
    let defaultBranch = (repo.default_branch as string | null) ?? null;
    if (!defaultBranch) {
      const info = await gh.rest<{ default_branch?: string }>(`/repos/${owner}/${name}`);
      defaultBranch = info.default_branch ?? "main";
    }

    // —— PR（GraphQL 批量）——
    await setPhase("pull-requests");
    const prs = new Map<number, GqlPullRequest>();

    let cursor: string | null = null;
    for (;;) {
      const page = await fetchPullRequestsPage(gh, owner, name, { cursor, first: 50 });
      for (const pr of page.pullRequests) prs.set(pr.number, pr);

      const last = page.pullRequests[page.pullRequests.length - 1];
      if (cutoff !== null && last && (toSeconds(last.updatedAt) ?? 0) < cutoff) break;
      if (!page.pageInfo.hasNextPage) break;
      cursor = page.pageInfo.endCursor;
      if (!cursor) break;
      await setPhase("pull-requests", `已拉取 ${prs.size} 个 PR`);
    }

    // open PR 补偿：状态可能在上次同步之后变化，但 updated_at 排序已经覆盖；
    // 这里仍然显式刷新一遍，保证「仍 open」这个快照是新的。
    let openCursor: string | null = null;
    for (;;) {
      const page = await fetchPullRequestsPage(gh, owner, name, {
        cursor: openCursor,
        first: 50,
        states: ["OPEN"],
      });
      for (const pr of page.pullRequests) prs.set(pr.number, pr);
      if (!page.pageInfo.hasNextPage) break;
      openCursor = page.pageInfo.endCursor;
      if (!openCursor) break;
    }

    // 补齐超过 100 条的 reviews / commits
    await setPhase("pull-requests", "补齐超长 PR 的 reviews / commits");
    for (const pr of prs.values()) {
      if (pr.reviews.pageInfo.hasNextPage) {
        const extra = await fetchRemainingReviews(gh, pr);
        pr.reviews.nodes.push(...extra);
      }
      if (pr.commits.pageInfo.hasNextPage) {
        const extra = await fetchRemainingCommits(gh, pr);
        pr.commits.nodes.push(...extra.map((commit) => ({ commit })));
      }
    }

    // —— 默认分支 commits（REST + ETag）——
    await setPhase("commits");
    const restCommits = await gh.restAllPages<RestCommit>(`/repos/${owner}/${name}/commits`, {
      params: { sha: defaultBranch, since: sinceIso, per_page: 100 },
      cache: true,
    });

    // —— Issues ——
    await setPhase("issues");
    const restIssues = (
      await gh.restAllPages<RestIssue>(`/repos/${owner}/${name}/issues`, {
        params: { state: "all", since: sinceIso, sort: "updated", direction: "desc", per_page: 100 },
        cache: true,
      })
    ).filter((issue) => !issue.pull_request);

    // —— 评论 ——
    await setPhase("comments");
    const restReviewComments = await gh.restAllPages<RestComment>(
      `/repos/${owner}/${name}/pulls/comments`,
      { params: { since: sinceIso, per_page: 100 }, cache: true }
    );
    const restIssueComments = await gh.restAllPages<RestComment>(
      `/repos/${owner}/${name}/issues/comments`,
      { params: { since: sinceIso, per_page: 100 }, cache: true }
    );

    // —— 收集所有 actor 并批量 upsert ——
    await setPhase("write", "写入用户");
    const actors: ActorInput[] = [];
    const push = (actor: ActorInput | null) => {
      if (actor) actors.push(actor);
    };

    for (const commit of restCommits) push(actorFromRest(commit.author));
    for (const issue of restIssues) push(actorFromRest(issue.user));
    for (const comment of restReviewComments) push(actorFromRest(comment.user));
    for (const comment of restIssueComments) push(actorFromRest(comment.user));

    for (const pr of prs.values()) {
      push(actorFromGql(pr.author));
      push(actorFromGql(pr.mergedBy));
      for (const review of pr.reviews.nodes) push(actorFromGql(review.author));
      for (const node of pr.commits.nodes) {
        push(actorFromGql(node.commit.author?.user ?? null));
      }
    }

    const userIds = await rawDataManager.upsertUsers(actors);
    counts.users = userIds.size;
    const idOf = (login: string | null | undefined): string | null =>
      login ? (userIds.get(login) ?? null) : null;

    // —— 组装行 ——
    const commitRows: CommitRow[] = restCommits.map((commit) => ({
      repositoryId,
      userId: idOf(commit.author?.login),
      sha: commit.sha,
      message: commit.commit.message ?? null,
      authorName: commit.commit.author?.name ?? null,
      authorEmail: commit.commit.author?.email ?? null,
      // /commits?since= 按 committer date 过滤，指标也按 committer date 归属。
      commitDate: toSeconds(commit.commit.committer?.date ?? commit.commit.author?.date) ?? 0,
      authorDate: toSeconds(commit.commit.author?.date),
      prNumber: null,
      onDefaultBranch: true,
      isMerge: (commit.parents?.length ?? 0) > 1,
    }));

    const prRows: PullRequestRow[] = [];
    const reviewRows: ReviewRow[] = [];

    for (const pr of prs.values()) {
      const authorLogin = pr.author?.login ?? null;
      const state = pr.state === "MERGED" ? "merged" : pr.state === "OPEN" ? "open" : "closed";

      const reviews: GqlReview[] = pr.reviews.nodes.filter(
        (review) => review.databaseId != null && review.submittedAt
      );

      // 第一次「非作者、非 bot」评审的时间
      let firstHumanReviewAt: number | null = null;
      for (const review of reviews) {
        if (review.author?.login && review.author.login === authorLogin) continue;
        if (isBotActor(review.author)) continue;
        const ts = toSeconds(review.submittedAt);
        if (ts !== null && (firstHumanReviewAt === null || ts < firstHumanReviewAt)) {
          firstHumanReviewAt = ts;
        }
      }

      prRows.push({
        repositoryId,
        userId: idOf(authorLogin),
        prNumber: pr.number,
        state,
        title: pr.title ?? null,
        additions: pr.additions ?? 0,
        deletions: pr.deletions ?? 0,
        changedFiles: pr.changedFiles ?? null,
        isDraft: pr.isDraft ?? null,
        createdAt: toSeconds(pr.createdAt) ?? 0,
        updatedAt: toSeconds(pr.updatedAt) ?? 0,
        mergedAt: toSeconds(pr.mergedAt),
        mergedByUserId: idOf(pr.mergedBy?.login),
        closedAt: toSeconds(pr.closedAt),
        firstHumanReviewAt,
      });

      for (const review of reviews) {
        reviewRows.push({
          repositoryId,
          userId: idOf(review.author?.login),
          prNumber: pr.number,
          state: review.state,
          body: review.body ?? null,
          bodyLength: review.body ? review.body.length : 0,
          submittedAt: toSeconds(review.submittedAt) ?? 0,
          githubReviewId: Number(review.databaseId),
        });
      }

      const prCommits: GqlCommit[] = pr.commits.nodes.map((node) => node.commit);
      for (const commit of prCommits) {
        commitRows.push({
          repositoryId,
          userId: idOf(commit.author?.user?.login),
          sha: commit.oid,
          message: commit.messageHeadline ?? null,
          authorName: commit.author?.name ?? null,
          authorEmail: commit.author?.email ?? null,
          commitDate: toSeconds(commit.committedDate) ?? 0,
          authorDate: toSeconds(commit.author?.date),
          prNumber: pr.number,
          onDefaultBranch: false,
          isMerge: (commit.parents?.totalCount ?? 0) > 1,
        });
        counts.prCommits += 1;
      }
    }

    const issueRows: IssueRow[] = restIssues.map((issue) => ({
      repositoryId,
      userId: idOf(issue.user?.login),
      issueNumber: issue.number,
      state: issue.state,
      title: issue.title ?? null,
      createdAt: toSeconds(issue.created_at) ?? 0,
      updatedAt: toSeconds(issue.updated_at),
      closedAt: toSeconds(issue.closed_at),
    }));

    const reviewCommentRows: ReviewCommentRow[] = [];
    for (const comment of restReviewComments) {
      const prNumber = numberFromUrl(comment.pull_request_url);
      if (prNumber === null) continue;
      reviewCommentRows.push({
        repositoryId,
        prNumber,
        userId: idOf(comment.user?.login),
        githubCommentId: comment.id,
        createdAt: toSeconds(comment.created_at) ?? 0,
        bodyLength: comment.body ? comment.body.length : 0,
      });
    }

    // —— 写库 ——
    await setPhase("write", "写入 commits");
    counts.commits = await rawDataManager.upsertCommits(commitRows);

    await setPhase("write", "写入 PR");
    counts.pullRequests = await rawDataManager.upsertPullRequests(prRows);

    await setPhase("write", "写入 reviews");
    counts.reviews = await rawDataManager.upsertReviews(reviewRows);

    await setPhase("write", "写入 issues");
    counts.issues = await rawDataManager.upsertIssues(issueRows);

    await setPhase("write", "写入评论");
    const knownPrNumbers = await rawDataManager.getPullRequestNumbers(repositoryId);
    const issueCommentRows: IssueCommentRow[] = [];
    for (const comment of restIssueComments) {
      const issueNumber = numberFromUrl(comment.issue_url);
      if (issueNumber === null) continue;
      issueCommentRows.push({
        repositoryId,
        issueNumber,
        userId: idOf(comment.user?.login),
        githubCommentId: comment.id,
        createdAt: toSeconds(comment.created_at) ?? 0,
        isPrComment: knownPrNumbers.has(issueNumber),
        bodyLength: comment.body ? comment.body.length : 0,
      });
    }

    counts.reviewComments = await rawDataManager.upsertReviewComments(reviewCommentRows);
    counts.issueComments = await rawDataManager.upsertIssueComments(issueCommentRows);

    // —— 收尾：游标、状态 ——
    const maxUpdatedAt = prRows.reduce((max, row) => Math.max(max, row.updatedAt), 0);
    const nowTs = Math.floor(Date.now() / 1000);

    await client.execute({
      sql: `UPDATE repositories SET
              last_synced_at = ?,
              last_sync_status = 'success',
              last_sync_error = NULL,
              default_branch = ?,
              pr_cursor = ?,
              timezone = COALESCE(timezone, ?),
              updated_at = ?
            WHERE id = ?`,
      args: [
        nowTs,
        defaultBranch,
        maxUpdatedAt > 0 ? maxUpdatedAt : nowTs,
        DEFAULT_TIMEZONE,
        nowTs,
        repositoryId,
      ],
    });

    await client.execute({
      sql: `UPDATE sync_runs SET
              status = 'success',
              finished_at = strftime('%s','now'),
              phase = 'done',
              counts = ?,
              rate_limit = ?
            WHERE id = ?`,
      args: [JSON.stringify(counts), JSON.stringify(gh.rateLimit), runId],
    });

    return {
      repositoryId,
      repository: `${owner}/${name}`,
      mode,
      counts,
      requests: gh.requestCount,
      notModified: gh.notModifiedCount,
      rateLimit: {
        remaining: gh.rateLimit.remaining,
        limit: gh.rateLimit.limit,
        resetAt: gh.rateLimit.resetAt,
      },
      durationSeconds: (Date.now() - startedAt) / 1000,
      runId,
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    await client.execute({
      sql: `UPDATE sync_runs SET status = 'error', finished_at = strftime('%s','now'), error = ?, counts = ?
            WHERE id = ?`,
      args: [message, JSON.stringify(counts), runId],
    });
    await client.execute({
      sql: `UPDATE repositories SET last_sync_status = 'error', last_sync_error = ? WHERE id = ?`,
      args: [message, repositoryId],
    });
    throw error;
  }
}
