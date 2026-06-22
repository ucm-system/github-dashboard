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
    githubToken: text("github_token").notNull(), // 存储加密后的token
    isActive: integer("is_active", { mode: "boolean" }).default(true).notNull(), // 0: 禁用, 1: 启用
    createdAt: integer("created_at", { mode: "timestamp" })
      .default(sql`(strftime('%s', 'now'))`)
      .notNull(),
    updatedAt: integer("updated_at", { mode: "timestamp" }),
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
  },
  (table) => ({
    githubLoginIdx: index("users_github_login_idx").on(table.githubLogin),
  })
);

// 统计数据表
export const statistics = sqliteTable(
  "statistics",
  {
    id: text("id")
      .primaryKey()
      .default(sql`(lower(hex(randomblob(16))))`),
    repositoryId: text("repository_id")
      .notNull()
      .references(() => repositories.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    commitCount: integer("commit_count").default(0).notNull(),
    prOpenCount: integer("pr_open_count").default(0).notNull(),
    prMergedCount: integer("pr_merged_count").default(0).notNull(),
    prClosedCount: integer("pr_closed_count").default(0).notNull(),
    reviewCount: integer("review_count").default(0).notNull(),
    issueCount: integer("issue_count").default(0).notNull(),
    additions: integer("additions").default(0).notNull(),
    deletions: integer("deletions").default(0).notNull(),
    startDate: integer("start_date", { mode: "timestamp" }).notNull(),
    endDate: integer("end_date", { mode: "timestamp" }).notNull(),
    createdAt: integer("created_at", { mode: "timestamp" })
      .default(sql`(strftime('%s', 'now'))`)
      .notNull(),
  },
  (table) => ({
    repositoryUserIdx: index("statistics_repository_user_idx").on(
      table.repositoryId,
      table.userId
    ),
    repositoryDateIdx: index("statistics_repository_date_idx").on(
      table.repositoryId,
      table.startDate,
      table.endDate
    ),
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
});

export const updateUserSchema = createCoercedInsertSchema(users)
  .pick({
    githubDisplayName: true,
    realName: true,
    avatarUrl: true,
  })
  .partial();

// Statistics schemas
export const insertStatisticsSchema = createCoercedInsertSchema(statistics).pick({
  repositoryId: true,
  userId: true,
  commitCount: true,
  prOpenCount: true,
  prMergedCount: true,
  prClosedCount: true,
  reviewCount: true,
  issueCount: true,
  additions: true,
  deletions: true,
  startDate: true,
  endDate: true,
});

// Commits table - stores each commit
// prNumber links a commit to the pull request it belongs to (null for commits
// not associated with a PR, e.g. commits fetched directly from the default branch).
// It is used to determine whether a PR received modifications after a review.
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
  },
  (table) => ({
    repositoryDateIdx: index("commits_repository_date_idx").on(table.repositoryId, table.commitDate),
    userIdx: index("commits_user_idx").on(table.userId),
    repositoryPrIdx: index("commits_repository_pr_idx").on(table.repositoryId, table.prNumber),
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
  },
  (table) => ({
    repositoryDateIdx: index("pull_requests_repository_date_idx").on(table.repositoryId, table.createdAt),
    userIdx: index("pull_requests_user_idx").on(table.userId),
    mergedByUserIdx: index("pull_requests_merged_by_user_idx").on(table.repositoryId, table.mergedByUserId),
    stateIdx: index("pull_requests_state_idx").on(table.state),
    uniqueRepositoryPrNumber: unique("pull_requests_repository_pr_number_unique").on(table.repositoryId, table.prNumber),
  })
);

// Pull Request Reviews table - stores each review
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
    state: text("state").notNull(), // approved, changes_requested, commented
    body: text("body"),
    submittedAt: integer("submitted_at", { mode: "timestamp" }).notNull(),
  },
  (table) => ({
    repositoryDateIdx: index("pull_request_reviews_repository_date_idx").on(table.repositoryId, table.submittedAt),
    userIdx: index("pull_request_reviews_user_idx").on(table.userId),
    prIdx: index("pull_request_reviews_pr_idx").on(table.prNumber),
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

// Statistics Cache table - optional cache for aggregated statistics
export const statisticsCache = sqliteTable(
  "statistics_cache",
  {
    id: text("id")
      .primaryKey()
      .default(sql`(lower(hex(randomblob(16))))`),
    repositoryId: text("repository_id")
      .notNull()
      .references(() => repositories.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    startDate: integer("start_date", { mode: "timestamp" }).notNull(),
    endDate: integer("end_date", { mode: "timestamp" }).notNull(),
    commitCount: integer("commit_count").default(0).notNull(),
    prOpenCount: integer("pr_open_count").default(0).notNull(),
    prMergedCount: integer("pr_merged_count").default(0).notNull(),
    prClosedCount: integer("pr_closed_count").default(0).notNull(),
    reviewCount: integer("review_count").default(0).notNull(),
    issueCount: integer("issue_count").default(0).notNull(),
    additions: integer("additions").default(0).notNull(),
    deletions: integer("deletions").default(0).notNull(),
    createdAt: integer("created_at", { mode: "timestamp" })
      .default(sql`(strftime('%s', 'now'))`)
      .notNull(),
    updatedAt: integer("updated_at", { mode: "timestamp" }).default(sql`(strftime('%s', 'now'))`),
  },
  (table) => ({
    lookupIdx: index("statistics_cache_lookup_idx").on(table.repositoryId, table.startDate, table.endDate),
    uniqueRepositoryUserDateRange: unique("statistics_cache_repository_user_date_range_unique").on(
      table.repositoryId,
      table.userId,
      table.startDate,
      table.endDate
    ),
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
});

export const insertPullRequestReviewSchema = createCoercedInsertSchema(pullRequestReviews).pick({
  repositoryId: true,
  userId: true,
  prNumber: true,
  state: true,
  body: true,
  submittedAt: true,
});

export const insertIssueSchema = createCoercedInsertSchema(issues).pick({
  repositoryId: true,
  userId: true,
  issueNumber: true,
  state: true,
  title: true,
  createdAt: true,
  closedAt: true,
});

export const insertStatisticsCacheSchema = createCoercedInsertSchema(statisticsCache).pick({
  repositoryId: true,
  userId: true,
  startDate: true,
  endDate: true,
  commitCount: true,
  prOpenCount: true,
  prMergedCount: true,
  prClosedCount: true,
  reviewCount: true,
  issueCount: true,
  additions: true,
  deletions: true,
});

// TypeScript types
export type Repository = typeof repositories.$inferSelect;
export type InsertRepository = z.infer<typeof insertRepositorySchema>;
export type UpdateRepository = z.infer<typeof updateRepositorySchema>;

export type User = typeof users.$inferSelect;
export type InsertUser = z.infer<typeof insertUserSchema>;
export type UpdateUser = z.infer<typeof updateUserSchema>;

export type Statistics = typeof statistics.$inferSelect;
export type InsertStatistics = z.infer<typeof insertStatisticsSchema>;

export type Commit = typeof commits.$inferSelect;
export type InsertCommit = z.infer<typeof insertCommitSchema>;

export type PullRequest = typeof pullRequests.$inferSelect;
export type InsertPullRequest = z.infer<typeof insertPullRequestSchema>;

export type PullRequestReview = typeof pullRequestReviews.$inferSelect;
export type InsertPullRequestReview = z.infer<typeof insertPullRequestReviewSchema>;

export type Issue = typeof issues.$inferSelect;
export type InsertIssue = z.infer<typeof insertIssueSchema>;

export type StatisticsCache = typeof statisticsCache.$inferSelect;
export type InsertStatisticsCache = z.infer<typeof insertStatisticsCacheSchema>;