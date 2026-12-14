import { sql } from "drizzle-orm";
import {
  sqliteTable,
  text,
  integer,
  index,
  unique,
} from "drizzle-orm/sqlite-core";
import { createSchemaFactory } from "drizzle-zod";
import { z } from "zod";

// 仓库表
export const repositories = sqliteTable(
  "repositories",
  {
    id: text("id")
      .primaryKey()
      .default(sql`(lower(hex(randomblob(16))))`),
    name: text("name").notNull(),
    owner: text("owner").notNull(),
    url: text("url").notNull().unique(),
    githubToken: text("github_token").notNull(), // 密文（enc:v1: 前缀），见 src/lib/crypto.ts
    isActive: integer("is_active", { mode: "boolean" }).default(true).notNull(), // 0: 禁用, 1: 启用
    createdAt: integer("created_at", { mode: "timestamp" })
      .default(sql`(strftime('%s', 'now'))`)
      .notNull(),
    updatedAt: integer("updated_at", { mode: "timestamp" }),
    // —— 数据新鲜度与同步游标 ——
    lastSyncedAt: integer("last_synced_at", { mode: "timestamp" }),
    lastSyncStatus: text("last_sync_status"), // success | error | running
    lastSyncError: text("last_sync_error"),
    defaultBranch: text("default_branch"),
    prCursor: integer("pr_cursor", { mode: "timestamp" }), // 上次同步到的 PR updatedAt
    timezone: text("timezone"), // 统计区间按该时区归一化，默认 Asia/Shanghai
  },
  (table) => ({
    ownerNameIdx: index("repositories_owner_name_idx").on(table.owner, table.name),
  })
);

// 用户表
export const users = sqliteTable(
  "users",
  {
    id: text("id")
      .primaryKey()
      .default(sql`(lower(hex(randomblob(16))))`),
    githubLogin: text("github_login").notNull().unique(),
    githubDisplayName: text("github_display_name"),
    realName: text("real_name"),
    avatarUrl: text("avatar_url"),
    createdAt: integer("created_at", { mode: "timestamp" })
      .default(sql`(strftime('%s', 'now'))`)
      .notNull(),
    updatedAt: integer("updated_at", { mode: "timestamp" }),
    // —— bot 识别 ——
    githubId: integer("github_id"),
    type: text("type"), // User | Bot | Organization
    isBot: integer("is_bot", { mode: "boolean" }).default(false).notNull(),
  },
  (table) => ({
    githubLoginIdx: index("users_github_login_idx").on(table.githubLogin),
  })
);

// 使用 createSchemaFactory 配置 date coercion
const { createInsertSchema: createCoercedInsertSchema } = createSchemaFactory({
  coerce: { date: true },
});

// Repository schemas
export const insertRepositorySchema = createCoercedInsertSchema(repositories)
  .pick({
    name: true,
    owner: true,
    url: true,
    githubToken: true,
  });

export const updateRepositorySchema = createCoercedInsertSchema(repositories)
  .pick({
    name: true,
    url: true,
    githubToken: true,
    isActive: true,
  })
  .partial();

// User schemas
export const insertUserSchema = createCoercedInsertSchema(users).pick({
  githubLogin: true,
  githubDisplayName: true,
  realName: true,
  avatarUrl: true,
  githubId: true,
  type: true,
  isBot: true,
});

export const updateUserSchema = createCoercedInsertSchema(users)
  .pick({
    githubDisplayName: true,
    realName: true,
    avatarUrl: true,
    githubId: true,
    type: true,
    isBot: true,
  })
  .partial();

// Commits table - stores each commit
// prNumber links a commit to the pull request it belongs to (null for commits
// not associated with a PR, e.g. commits fetched directly from the default branch).
// It is used to determine whether a PR received modifications after a review.
// userId may be NULL when the commit author is not linked to a GitHub account;
// such commits are counted separately ("未关联") instead of being dropped.
//
// 口径说明：commit 指标目前仍把默认分支提交与 PR 分支提交合并计数（保持现状）。
// onDefaultBranch / isMerge 只是记录事实，供以后加开关时使用，不影响当前口径。
export const commits = sqliteTable(
  "commits",
  {
    id: text("id")
      .primaryKey()
      .default(sql`(lower(hex(randomblob(16))))`),
    repositoryId: text("repository_id")
      .notNull()
      .references(() => repositories.id, { onDelete: "cascade" }),
    userId: text("user_id").references(() => users.id, { onDelete: "set null" }),
    sha: text("sha").notNull(),
    message: text("message"),
    authorName: text("author_name"),
    authorEmail: text("author_email"),
    commitDate: integer("commit_date", { mode: "timestamp" }).notNull(),
    prNumber: integer("pr_number"),
    createdAt: integer("created_at", { mode: "timestamp" })
      .default(sql`(strftime('%s', 'now'))`)
      .notNull(),
    onDefaultBranch: integer("on_default_branch", { mode: "boolean" }),
    isMerge: integer("is_merge", { mode: "boolean" }),
    authorDate: integer("author_date", { mode: "timestamp" }),
  },
  (table) => ({
    repositoryDateIdx: index("commits_repository_date_idx").on(table.repositoryId, table.commitDate),
    userIdx: index("commits_user_idx").on(table.userId),
    repositoryPrIdx: index("commits_repository_pr_idx").on(table.repositoryId, table.prNumber),
    repositoryPrDateIdx: index("commits_repository_pr_date_idx").on(
      table.repositoryId,
      table.prNumber,
      table.commitDate
    ),
    uniqueRepositorySha: unique("commits_repository_sha_unique").on(table.repositoryId, table.sha),
  })
);

// Pull Requests table - stores each PR
// userId     = the PR author (who opened it)
// mergedByUserId = the committer who merged it (null until merged)
export const pullRequests = sqliteTable(
  "pull_requests",
  {
    id: text("id")
      .primaryKey()
      .default(sql`(lower(hex(randomblob(16))))`),
    repositoryId: text("repository_id")
      .notNull()
      .references(() => repositories.id, { onDelete: "cascade" }),
    userId: text("user_id").references(() => users.id, { onDelete: "set null" }),
    prNumber: integer("pr_number").notNull(),
    state: text("state").notNull(), // open, closed, merged
    title: text("title"),
    additions: integer("additions").default(0).notNull(),
    deletions: integer("deletions").default(0).notNull(),
    createdAt: integer("created_at", { mode: "timestamp" }).notNull(),
    mergedAt: integer("merged_at", { mode: "timestamp" }),
    mergedByUserId: text("merged_by_user_id").references(() => users.id, { onDelete: "set null" }),
    closedAt: integer("closed_at", { mode: "timestamp" }),
    updatedAt: integer("updated_at", { mode: "timestamp" }).default(sql`(strftime('%s', 'now'))`),
    changedFiles: integer("changed_files"),
    isDraft: integer("is_draft", { mode: "boolean" }),
    // 第一次「非作者、非 bot」review 的时间，用于 time to first review
    firstHumanReviewAt: integer("first_human_review_at", { mode: "timestamp" }),
  },
  (table) => ({
    repositoryDateIdx: index("pull_requests_repository_date_idx").on(table.repositoryId, table.createdAt),
    userIdx: index("pull_requests_user_idx").on(table.userId),
    mergedByUserIdx: index("pull_requests_merged_by_user_idx").on(table.repositoryId, table.mergedByUserId),
    stateIdx: index("pull_requests_state_idx").on(table.state),
    repositoryStateIdx: index("pull_requests_repository_state_idx").on(table.repositoryId, table.state),
    repositoryMergedAtIdx: index("pull_requests_repository_merged_at_idx").on(
      table.repositoryId,
      table.mergedAt
    ),
    uniqueRepositoryPrNumber: unique("pull_requests_repository_pr_number_unique").on(table.repositoryId, table.prNumber),
  })
);

// Pull Request Reviews table - stores each review
// githubReviewId 用于按 GitHub review id upsert（替代先删后插）。
export const pullRequestReviews = sqliteTable(
  "pull_request_reviews",
  {
    id: text("id")
      .primaryKey()
      .default(sql`(lower(hex(randomblob(16))))`),
    repositoryId: text("repository_id")
      .notNull()
      .references(() => repositories.id, { onDelete: "cascade" }),
    userId: text("user_id").references(() => users.id, { onDelete: "set null" }),
    prNumber: integer("pr_number").notNull(),
    state: text("state").notNull(), // APPROVED, CHANGES_REQUESTED, COMMENTED, DISMISSED
    body: text("body"),
    submittedAt: integer("submitted_at", { mode: "timestamp" }).notNull(),
    githubReviewId: integer("github_review_id"),
    bodyLength: integer("body_length"),
  },
  (table) => ({
    repositoryDateIdx: index("pull_request_reviews_repository_date_idx").on(table.repositoryId, table.submittedAt),
    userIdx: index("pull_request_reviews_user_idx").on(table.userId),
    prIdx: index("pull_request_reviews_pr_idx").on(table.prNumber),
    repositoryPrIdx: index("pull_request_reviews_repo_pr_idx").on(table.repositoryId, table.prNumber),
    repositoryUserTimeIdx: index("pull_request_reviews_repo_user_time_idx").on(
      table.repositoryId,
      table.userId,
      table.submittedAt
    ),
    uniqueGithubReviewId: unique("pull_request_reviews_repo_review_id_unique").on(
      table.repositoryId,
      table.githubReviewId
    ),
  })
);

// Issues table - stores each issue
export const issues = sqliteTable(
  "issues",
  {
    id: text("id")
      .primaryKey()
      .default(sql`(lower(hex(randomblob(16))))`),
    repositoryId: text("repository_id")
      .notNull()
      .references(() => repositories.id, { onDelete: "cascade" }),
    userId: text("user_id").references(() => users.id, { onDelete: "set null" }),
    issueNumber: integer("issue_number").notNull(),
    state: text("state").notNull(), // open, closed
    title: text("title"),
    createdAt: integer("created_at", { mode: "timestamp" }).notNull(),
    closedAt: integer("closed_at", { mode: "timestamp" }),
    updatedAt: integer("updated_at", { mode: "timestamp" }).default(sql`(strftime('%s', 'now'))`),
  },
  (table) => ({
    repositoryDateIdx: index("issues_repository_date_idx").on(table.repositoryId, table.createdAt),
    userIdx: index("issues_user_idx").on(table.userId),
    stateIdx: index("issues_state_idx").on(table.state),
    uniqueRepositoryIssueNumber: unique("issues_repository_issue_number_unique").on(table.repositoryId, table.issueNumber),
  })
);

// 同步任务记录：可观测性、失败重试、数据新鲜度来源
export const syncRuns = sqliteTable(
  "sync_runs",
  {
    id: text("id")
      .primaryKey()
      .default(sql`(lower(hex(randomblob(16))))`),
    repositoryId: text("repository_id")
      .notNull()
      .references(() => repositories.id, { onDelete: "cascade" }),
    mode: text("mode").notNull(), // incremental | full | backfill
    status: text("status").notNull(), // running | success | error
    startedAt: integer("started_at", { mode: "timestamp" }).notNull(),
    finishedAt: integer("finished_at", { mode: "timestamp" }),
    phase: text("phase"),
    counts: text("counts"), // JSON
    error: text("error"),
    rateLimit: text("rate_limit"), // JSON
  },
  (table) => ({
    repositoryStartedIdx: index("sync_runs_repository_started_idx").on(table.repositoryId, table.startedAt),
  })
);

// 仓库级 inline review comments（/pulls/comments）
export const reviewComments = sqliteTable(
  "review_comments",
  {
    id: text("id")
      .primaryKey()
      .default(sql`(lower(hex(randomblob(16))))`),
    repositoryId: text("repository_id")
      .notNull()
      .references(() => repositories.id, { onDelete: "cascade" }),
    prNumber: integer("pr_number").notNull(),
    userId: text("user_id").references(() => users.id, { onDelete: "set null" }),
    githubCommentId: integer("github_comment_id").notNull(),
    createdAt: integer("created_at", { mode: "timestamp" }).notNull(),
    bodyLength: integer("body_length"),
  },
  (table) => ({
    uniqueComment: unique("review_comments_repo_comment_unique").on(table.repositoryId, table.githubCommentId),
    repositoryCreatedIdx: index("review_comments_repo_created_idx").on(table.repositoryId, table.createdAt),
    repositoryUserIdx: index("review_comments_repo_user_idx").on(table.repositoryId, table.userId),
  })
);

// 仓库级 issue comments（/issues/comments，含 PR 上的普通评论）
export const issueComments = sqliteTable(
  "issue_comments",
  {
    id: text("id")
      .primaryKey()
      .default(sql`(lower(hex(randomblob(16))))`),
    repositoryId: text("repository_id")
      .notNull()
      .references(() => repositories.id, { onDelete: "cascade" }),
    issueNumber: integer("issue_number").notNull(),
    userId: text("user_id").references(() => users.id, { onDelete: "set null" }),
    githubCommentId: integer("github_comment_id").notNull(),
    createdAt: integer("created_at", { mode: "timestamp" }).notNull(),
    isPrComment: integer("is_pr_comment", { mode: "boolean" }).default(false).notNull(),
    bodyLength: integer("body_length"),
  },
  (table) => ({
    uniqueComment: unique("issue_comments_repo_comment_unique").on(table.repositoryId, table.githubCommentId),
    repositoryCreatedIdx: index("issue_comments_repo_created_idx").on(table.repositoryId, table.createdAt),
    repositoryUserIdx: index("issue_comments_repo_user_idx").on(table.repositoryId, table.userId),
  })
);

// Schemas for raw data tables
export const insertCommitSchema = createCoercedInsertSchema(commits).pick({
  repositoryId: true,
  userId: true,
  sha: true,
  message: true,
  authorName: true,
  authorEmail: true,
  commitDate: true,
  prNumber: true,
  onDefaultBranch: true,
  isMerge: true,
  authorDate: true,
});

export const insertPullRequestSchema = createCoercedInsertSchema(pullRequests).pick({
  repositoryId: true,
  userId: true,
  prNumber: true,
  state: true,
  title: true,
  additions: true,
  deletions: true,
  createdAt: true,
  mergedAt: true,
  mergedByUserId: true,
  closedAt: true,
  updatedAt: true,
  changedFiles: true,
  isDraft: true,
  firstHumanReviewAt: true,
});

export const insertPullRequestReviewSchema = createCoercedInsertSchema(pullRequestReviews).pick({
  repositoryId: true,
  userId: true,
  prNumber: true,
  state: true,
  body: true,
  submittedAt: true,
  githubReviewId: true,
  bodyLength: true,
});

export const insertIssueSchema = createCoercedInsertSchema(issues).pick({
  repositoryId: true,
  userId: true,
  issueNumber: true,
  state: true,
  title: true,
  createdAt: true,
  closedAt: true,
  updatedAt: true,
});

export const insertReviewCommentSchema = createCoercedInsertSchema(reviewComments).pick({
  repositoryId: true,
  prNumber: true,
  userId: true,
  githubCommentId: true,
  createdAt: true,
  bodyLength: true,
});

export const insertIssueCommentSchema = createCoercedInsertSchema(issueComments).pick({
  repositoryId: true,
  issueNumber: true,
  userId: true,
  githubCommentId: true,
  createdAt: true,
  isPrComment: true,
  bodyLength: true,
});

// TypeScript types
export type Repository = typeof repositories.$inferSelect;
export type InsertRepository = z.infer<typeof insertRepositorySchema>;
export type UpdateRepository = z.infer<typeof updateRepositorySchema>;

export type User = typeof users.$inferSelect;
export type InsertUser = z.infer<typeof insertUserSchema>;
export type UpdateUser = z.infer<typeof updateUserSchema>;

export type Commit = typeof commits.$inferSelect;
export type InsertCommit = z.infer<typeof insertCommitSchema>;

export type PullRequest = typeof pullRequests.$inferSelect;
export type InsertPullRequest = z.infer<typeof insertPullRequestSchema>;

export type PullRequestReview = typeof pullRequestReviews.$inferSelect;
export type InsertPullRequestReview = z.infer<typeof insertPullRequestReviewSchema>;

export type Issue = typeof issues.$inferSelect;
export type InsertIssue = z.infer<typeof insertIssueSchema>;

export type SyncRun = typeof syncRuns.$inferSelect;

export type ReviewComment = typeof reviewComments.$inferSelect;
export type InsertReviewComment = z.infer<typeof insertReviewCommentSchema>;

export type IssueComment = typeof issueComments.$inferSelect;
export type InsertIssueComment = z.infer<typeof insertIssueCommentSchema>;
