import { getClient } from "./db";

/**
 * 原始数据批量写入。
 *
 * 之前的实现是「每行先 SELECT 再 INSERT/UPDATE」，review 更是「先删后插」，
 * 既慢又会在中断时丢数据。现在全部改成 `INSERT ... ON CONFLICT DO UPDATE` 批量语句，
 * 按事务分块提交；review 以 GitHub review id 为唯一键 upsert，不再删除重写。
 *
 * 时间列一律是 unix 秒。
 */

export interface ActorInput {
  login: string;
  avatarUrl?: string | null;
  displayName?: string | null;
  type?: string | null;
  githubId?: number | null;
}

export interface CommitRow {
  repositoryId: string;
  userId: string | null;
  sha: string;
  message: string | null;
  authorName: string | null;
  authorEmail: string | null;
  commitDate: number;
  authorDate: number | null;
  prNumber: number | null;
  onDefaultBranch: boolean | null;
  isMerge: boolean | null;
}

export interface PullRequestRow {
  repositoryId: string;
  userId: string | null;
  prNumber: number;
  state: "open" | "closed" | "merged";
  title: string | null;
  additions: number;
  deletions: number;
  changedFiles: number | null;
  isDraft: boolean | null;
  createdAt: number;
  updatedAt: number;
  mergedAt: number | null;
  mergedByUserId: string | null;
  closedAt: number | null;
  firstHumanReviewAt: number | null;
}

export interface ReviewRow {
  repositoryId: string;
  userId: string | null;
  prNumber: number;
  state: string;
  body: string | null;
  bodyLength: number | null;
  submittedAt: number;
  githubReviewId: number;
}

export interface IssueRow {
  repositoryId: string;
  userId: string | null;
  issueNumber: number;
  state: string;
  title: string | null;
  createdAt: number;
  updatedAt: number | null;
  closedAt: number | null;
}

export interface ReviewCommentRow {
  repositoryId: string;
  prNumber: number;
  userId: string | null;
  githubCommentId: number;
  createdAt: number;
  bodyLength: number | null;
}

export interface IssueCommentRow {
  repositoryId: string;
  issueNumber: number;
  userId: string | null;
  githubCommentId: number;
  createdAt: number;
  isPrComment: boolean;
  bodyLength: number | null;
}

interface Statement {
  sql: string;
  args: (string | number | null)[];
}

const CHUNK_SIZE = 200;

async function runBatch(statements: Statement[]): Promise<void> {
  if (statements.length === 0) return;
  const client = await getClient();
  for (let i = 0; i < statements.length; i += CHUNK_SIZE) {
    await client.batch(statements.slice(i, i + CHUNK_SIZE), "write");
  }
}

const bool = (value: boolean | null | undefined): number | null =>
  value === null || value === undefined ? null : value ? 1 : 0;

export class RawDataManager {
  /**
   * 批量 upsert 用户，返回 login -> userId。
   * real_name 是人工维护的字段，这里永远不覆盖。
   */
  async upsertUsers(actors: ActorInput[]): Promise<Map<string, string>> {
    const unique = new Map<string, ActorInput>();
    for (const actor of actors) {
      if (actor.login && !unique.has(actor.login)) unique.set(actor.login, actor);
    }

    const result = new Map<string, string>();
    if (unique.size === 0) return result;

    const statements: Statement[] = [...unique.values()].map((actor) => ({
      sql: `INSERT INTO users (
              id, github_login, github_display_name, avatar_url, github_id, type, is_bot, created_at, updated_at
            ) VALUES (
              lower(hex(randomblob(16))), ?, ?, ?, ?, ?, ?, strftime('%s','now'), strftime('%s','now')
            )
            ON CONFLICT(github_login) DO UPDATE SET
              github_display_name = COALESCE(excluded.github_display_name, users.github_display_name),
              avatar_url = COALESCE(excluded.avatar_url, users.avatar_url),
              github_id = COALESCE(excluded.github_id, users.github_id),
              type = COALESCE(excluded.type, users.type),
              is_bot = CASE WHEN excluded.type IS NOT NULL THEN excluded.is_bot ELSE users.is_bot END,
              updated_at = strftime('%s','now')
            RETURNING id, github_login`,
      args: [
        actor.login,
        actor.displayName ?? null,
        actor.avatarUrl ?? null,
        actor.githubId ?? null,
        actor.type ?? null,
        actor.type ? (actor.type === "Bot" ? 1 : 0) : 0,
      ],
    }));

    const client = await getClient();
    for (let i = 0; i < statements.length; i += CHUNK_SIZE) {
      const rs = await client.batch(statements.slice(i, i + CHUNK_SIZE), "write");
      for (const set of rs) {
        for (const row of set.rows) {
          result.set(String(row.github_login), String(row.id));
        }
      }
    }

    return result;
  }

  async upsertCommits(rows: CommitRow[]): Promise<number> {
    const statements: Statement[] = rows.map((row) => ({
      sql: `INSERT INTO commits (
              id, repository_id, user_id, sha, message, author_name, author_email,
              commit_date, pr_number, on_default_branch, is_merge, author_date, created_at
            ) VALUES (
              lower(hex(randomblob(16))), ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, strftime('%s','now')
            )
            ON CONFLICT(repository_id, sha) DO UPDATE SET
              user_id = COALESCE(excluded.user_id, commits.user_id),
              message = COALESCE(excluded.message, commits.message),
              author_name = COALESCE(excluded.author_name, commits.author_name),
              author_email = COALESCE(excluded.author_email, commits.author_email),
              pr_number = COALESCE(commits.pr_number, excluded.pr_number),
              -- 同一个 SHA 可能既出现在默认分支又出现在某个 PR 的分支里（merge / rebase 合并），
              -- 只要任一来源说它在默认分支上，就保留这个标记，不能被 PR 来源的 0 覆盖。
              on_default_branch = CASE
                WHEN commits.on_default_branch = 1 OR excluded.on_default_branch = 1 THEN 1
                ELSE COALESCE(commits.on_default_branch, excluded.on_default_branch)
              END,
              is_merge = COALESCE(excluded.is_merge, commits.is_merge),
              author_date = COALESCE(excluded.author_date, commits.author_date)`,
      args: [
        row.repositoryId,
        row.userId,
        row.sha,
        row.message,
        row.authorName,
        row.authorEmail,
        row.commitDate,
        row.prNumber,
        bool(row.onDefaultBranch),
        bool(row.isMerge),
        row.authorDate,
      ],
    }));

    await runBatch(statements);
    return rows.length;
  }

  /**
   * merged_by_user_id 用 COALESCE：详情请求失败或数据不完整时，
   * 不会用 null 把已经记录过的合入者冲掉。
   */
  async upsertPullRequests(rows: PullRequestRow[]): Promise<number> {
    const statements: Statement[] = rows.map((row) => ({
      sql: `INSERT INTO pull_requests (
              id, repository_id, user_id, pr_number, state, title, additions, deletions,
              created_at, merged_at, merged_by_user_id, closed_at, updated_at,
              changed_files, is_draft, first_human_review_at
            ) VALUES (
              lower(hex(randomblob(16))), ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
            )
            ON CONFLICT(repository_id, pr_number) DO UPDATE SET
              user_id = COALESCE(excluded.user_id, pull_requests.user_id),
              state = excluded.state,
              title = COALESCE(excluded.title, pull_requests.title),
              additions = excluded.additions,
              deletions = excluded.deletions,
              merged_at = COALESCE(excluded.merged_at, pull_requests.merged_at),
              merged_by_user_id = COALESCE(excluded.merged_by_user_id, pull_requests.merged_by_user_id),
              closed_at = excluded.closed_at,
              updated_at = excluded.updated_at,
              changed_files = COALESCE(excluded.changed_files, pull_requests.changed_files),
              is_draft = COALESCE(excluded.is_draft, pull_requests.is_draft),
              first_human_review_at = COALESCE(excluded.first_human_review_at, pull_requests.first_human_review_at)`,
      args: [
        row.repositoryId,
        row.userId,
        row.prNumber,
        row.state,
        row.title,
        row.additions,
        row.deletions,
        row.createdAt,
        row.mergedAt,
        row.mergedByUserId,
        row.closedAt,
        row.updatedAt,
        row.changedFiles,
        bool(row.isDraft),
        row.firstHumanReviewAt,
      ],
    }));

    await runBatch(statements);
    return rows.length;
  }

  /**
   * review 按 (repository_id, github_review_id) upsert。
   * 迁移前写入的旧行没有 github_review_id，会在这次同步里被清掉，
   * 否则同一个 review 会出现两条记录。
   */
  async upsertReviews(rows: ReviewRow[]): Promise<number> {
    const prKeys = new Map<string, { repositoryId: string; prNumber: number }>();
    for (const row of rows) {
      prKeys.set(`${row.repositoryId}:${row.prNumber}`, {
        repositoryId: row.repositoryId,
        prNumber: row.prNumber,
      });
    }

    const cleanup: Statement[] = [...prKeys.values()].map(({ repositoryId, prNumber }) => ({
      sql: `DELETE FROM pull_request_reviews
            WHERE repository_id = ? AND pr_number = ? AND github_review_id IS NULL`,
      args: [repositoryId, prNumber],
    }));

    const statements: Statement[] = rows.map((row) => ({
      sql: `INSERT INTO pull_request_reviews (
              id, repository_id, user_id, pr_number, state, body, submitted_at,
              github_review_id, body_length
            ) VALUES (
              lower(hex(randomblob(16))), ?, ?, ?, ?, ?, ?, ?, ?
            )
            ON CONFLICT(repository_id, github_review_id) DO UPDATE SET
              user_id = COALESCE(excluded.user_id, pull_request_reviews.user_id),
              pr_number = excluded.pr_number,
              state = excluded.state,
              body = excluded.body,
              body_length = excluded.body_length,
              submitted_at = excluded.submitted_at`,
      args: [
        row.repositoryId,
        row.userId,
        row.prNumber,
        row.state,
        row.body,
        row.submittedAt,
        row.githubReviewId,
        row.bodyLength,
      ],
    }));

    await runBatch([...cleanup, ...statements]);
    return rows.length;
  }

  async upsertIssues(rows: IssueRow[]): Promise<number> {
    const statements: Statement[] = rows.map((row) => ({
      sql: `INSERT INTO issues (
              id, repository_id, user_id, issue_number, state, title,
              created_at, closed_at, updated_at
            ) VALUES (
              lower(hex(randomblob(16))), ?, ?, ?, ?, ?, ?, ?, ?
            )
            ON CONFLICT(repository_id, issue_number) DO UPDATE SET
              user_id = COALESCE(excluded.user_id, issues.user_id),
              state = excluded.state,
              title = COALESCE(excluded.title, issues.title),
              closed_at = excluded.closed_at,
              updated_at = COALESCE(excluded.updated_at, issues.updated_at)`,
      args: [
        row.repositoryId,
        row.userId,
        row.issueNumber,
        row.state,
        row.title,
        row.createdAt,
        row.closedAt,
        row.updatedAt,
      ],
    }));

    await runBatch(statements);
    return rows.length;
  }

  async upsertReviewComments(rows: ReviewCommentRow[]): Promise<number> {
    const statements: Statement[] = rows.map((row) => ({
      sql: `INSERT INTO review_comments (
              id, repository_id, pr_number, user_id, github_comment_id, created_at, body_length
            ) VALUES (
              lower(hex(randomblob(16))), ?, ?, ?, ?, ?, ?
            )
            ON CONFLICT(repository_id, github_comment_id) DO UPDATE SET
              pr_number = excluded.pr_number,
              user_id = COALESCE(excluded.user_id, review_comments.user_id),
              created_at = excluded.created_at,
              body_length = excluded.body_length`,
      args: [
        row.repositoryId,
        row.prNumber,
        row.userId,
        row.githubCommentId,
        row.createdAt,
        row.bodyLength,
      ],
    }));

    await runBatch(statements);
    return rows.length;
  }

  async upsertIssueComments(rows: IssueCommentRow[]): Promise<number> {
    const statements: Statement[] = rows.map((row) => ({
      sql: `INSERT INTO issue_comments (
              id, repository_id, issue_number, user_id, github_comment_id,
              created_at, is_pr_comment, body_length
            ) VALUES (
              lower(hex(randomblob(16))), ?, ?, ?, ?, ?, ?, ?
            )
            ON CONFLICT(repository_id, github_comment_id) DO UPDATE SET
              issue_number = excluded.issue_number,
              user_id = COALESCE(excluded.user_id, issue_comments.user_id),
              created_at = excluded.created_at,
              is_pr_comment = excluded.is_pr_comment,
              body_length = excluded.body_length`,
      args: [
        row.repositoryId,
        row.issueNumber,
        row.userId,
        row.githubCommentId,
        row.createdAt,
        row.isPrComment ? 1 : 0,
        row.bodyLength,
      ],
    }));

    await runBatch(statements);
    return rows.length;
  }

  /** 该仓库已有的 PR 号（用于判断 issue comment 是否其实是 PR 评论）。 */
  async getPullRequestNumbers(repositoryId: string): Promise<Set<number>> {
    const client = await getClient();
    const rs = await client.execute({
      sql: "SELECT pr_number FROM pull_requests WHERE repository_id = ?",
      args: [repositoryId],
    });
    return new Set(rs.rows.map((row) => Number(row.pr_number)));
  }

  async deleteAllRawDataByRepository(repositoryId: string): Promise<{
    commits: number;
    pullRequests: number;
    pullRequestReviews: number;
    issues: number;
    reviewComments: number;
    issueComments: number;
  }> {
    const client = await getClient();
    const tables = [
      "commits",
      "pull_requests",
      "pull_request_reviews",
      "issues",
      "review_comments",
      "issue_comments",
    ];
    const counts: number[] = [];
    for (const table of tables) {
      const rs = await client.execute({
        sql: `DELETE FROM ${table} WHERE repository_id = ?`,
        args: [repositoryId],
      });
      counts.push(rs.rowsAffected);
    }

    return {
      commits: counts[0],
      pullRequests: counts[1],
      pullRequestReviews: counts[2],
      issues: counts[3],
      reviewComments: counts[4],
      issueComments: counts[5],
    };
  }
}

export const rawDataManager = new RawDataManager();
