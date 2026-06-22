import { eq, and, desc, SQL, sql, count } from "drizzle-orm";
import { getDb } from "./db";
import {
  commits,
  pullRequests,
  pullRequestReviews,
  issues,
  users,
  insertCommitSchema,
  insertPullRequestSchema,
  insertPullRequestReviewSchema,
  insertIssueSchema,
} from "./shared/schema";
import type {
  Commit,
  InsertCommit,
  PullRequest,
  InsertPullRequest,
  PullRequestReview,
  InsertPullRequestReview,
  Issue,
  InsertIssue,
} from "./shared/schema";

export class RawDataManager {
  // ===== Commit Operations =====
  async upsertCommit(data: InsertCommit): Promise<Commit> {
    const db = await getDb();
    const validated = insertCommitSchema.parse(data);

    // Check if commit already exists
    const existing = await db
      .select()
      .from(commits)
      .where(
        and(
          eq(commits.repositoryId, validated.repositoryId),
          eq(commits.sha, validated.sha)
        )
      )
      .limit(1);

    if (existing.length > 0) {
      // If this commit was fetched via a PR (prNumber provided) and the stored
      // record is missing the prNumber, backfill it so we can link reviews to
      // subsequent modifications on the same PR.
      if (validated.prNumber != null && existing[0].prNumber !== validated.prNumber) {
        const [updated] = await db
          .update(commits)
          .set({ prNumber: validated.prNumber })
          .where(eq(commits.id, existing[0].id))
          .returning();
        return updated;
      }
      return existing[0];
    }

    const [commit] = await db.insert(commits).values(validated).returning();
    return commit;
  }

  async upsertCommits(dataList: InsertCommit[]): Promise<Commit[]> {
    const db = await getDb();
    const results: Commit[] = [];

    for (const data of dataList) {
      const result = await this.upsertCommit(data);
      results.push(result);
    }

    return results;
  }

  async getCommitsByRepository(
    repositoryId: string,
    options: { startDate?: Date; endDate?: Date } = {}
  ): Promise<Commit[]> {
    const { startDate, endDate } = options;
    const db = await getDb();

    const conditions: SQL[] = [];
    conditions.push(eq(commits.repositoryId, repositoryId));

    if (startDate) {
      conditions.push(
        sql`${commits.commitDate} >= ${startDate}`
      );
    }
    if (endDate) {
      conditions.push(
        sql`${commits.commitDate} <= ${endDate}`
      );
    }

    return db
      .select()
      .from(commits)
      .where(conditions.length > 1 ? and(...conditions) : eq(commits.repositoryId, repositoryId))
      .orderBy(desc(commits.commitDate));
  }

  async deleteCommitsByRepository(repositoryId: string): Promise<number> {
    const db = await getDb();
    const deleted = await db
      .delete(commits)
      .where(eq(commits.repositoryId, repositoryId))
      .returning();
    return deleted.length;
  }

  // ===== Pull Request Operations =====
  async upsertPullRequest(data: InsertPullRequest): Promise<PullRequest> {
    const db = await getDb();
    const validated = insertPullRequestSchema.parse(data);

    // Check if PR already exists
    const existing = await db
      .select()
      .from(pullRequests)
      .where(
        and(
          eq(pullRequests.repositoryId, validated.repositoryId),
          eq(pullRequests.prNumber, validated.prNumber)
        )
      )
      .limit(1);

    if (existing.length > 0) {
      // Update existing PR
      const [updated] = await db
        .update(pullRequests)
        .set({
          state: validated.state,
          title: validated.title,
          additions: validated.additions,
          deletions: validated.deletions,
          mergedAt: validated.mergedAt,
          mergedByUserId: validated.mergedByUserId,
          closedAt: validated.closedAt,
        })
        .where(eq(pullRequests.id, existing[0].id))
        .returning();
      return updated;
    }

    const [pr] = await db.insert(pullRequests).values(validated).returning();
    return pr;
  }

  async upsertPullRequests(dataList: InsertPullRequest[]): Promise<PullRequest[]> {
    const db = await getDb();
    const results: PullRequest[] = [];

    for (const data of dataList) {
      const result = await this.upsertPullRequest(data);
      results.push(result);
    }

    return results;
  }

  async getPullRequestsByRepository(
    repositoryId: string,
    options: { startDate?: Date; endDate?: Date } = {}
  ): Promise<PullRequest[]> {
    const { startDate, endDate } = options;
    const db = await getDb();

    const conditions: SQL[] = [];
    conditions.push(eq(pullRequests.repositoryId, repositoryId));

    if (startDate) {
      conditions.push(
        sql`${pullRequests.createdAt} >= ${startDate}`
      );
    }
    if (endDate) {
      conditions.push(
        sql`${pullRequests.createdAt} <= ${endDate}`
      );
    }

    return db
      .select()
      .from(pullRequests)
      .where(conditions.length > 1 ? and(...conditions) : eq(pullRequests.repositoryId, repositoryId))
      .orderBy(desc(pullRequests.createdAt));
  }

  async deletePullRequestsByRepository(repositoryId: string): Promise<number> {
    const db = await getDb();
    const deleted = await db
      .delete(pullRequests)
      .where(eq(pullRequests.repositoryId, repositoryId))
      .returning();
    return deleted.length;
  }

  // ===== Pull Request Review Operations =====
  async createPullRequestReview(data: InsertPullRequestReview): Promise<PullRequestReview> {
    const db = await getDb();
    const validated = insertPullRequestReviewSchema.parse(data);
    const [review] = await db.insert(pullRequestReviews).values(validated).returning();
    return review;
  }

  async createPullRequestReviews(dataList: InsertPullRequestReview[]): Promise<PullRequestReview[]> {
    const db = await getDb();
    const results: PullRequestReview[] = [];

    for (const data of dataList) {
      const result = await this.createPullRequestReview(data);
      results.push(result);
    }

    return results;
  }

  async getPullRequestReviewsByRepository(
    repositoryId: string,
    options: { startDate?: Date; endDate?: Date } = {}
  ): Promise<PullRequestReview[]> {
    const { startDate, endDate } = options;
    const db = await getDb();

    const conditions: SQL[] = [];
    conditions.push(eq(pullRequestReviews.repositoryId, repositoryId));

    if (startDate) {
      conditions.push(
        sql`${pullRequestReviews.submittedAt} >= ${startDate}`
      );
    }
    if (endDate) {
      conditions.push(
        sql`${pullRequestReviews.submittedAt} <= ${endDate}`
      );
    }

    return db
      .select()
      .from(pullRequestReviews)
      .where(conditions.length > 1 ? and(...conditions) : eq(pullRequestReviews.repositoryId, repositoryId))
      .orderBy(desc(pullRequestReviews.submittedAt));
  }

  async deletePullRequestReviewsByRepository(repositoryId: string): Promise<number> {
    const db = await getDb();
    const deleted = await db
      .delete(pullRequestReviews)
      .where(eq(pullRequestReviews.repositoryId, repositoryId))
      .returning();
    return deleted.length;
  }

  async deleteReviewsByPR(repositoryId: string, prNumber: number): Promise<number> {
    const db = await getDb();
    const deleted = await db
      .delete(pullRequestReviews)
      .where(
        and(
          eq(pullRequestReviews.repositoryId, repositoryId),
          eq(pullRequestReviews.prNumber, prNumber)
        )
      )
      .returning();
    return deleted.length;
  }

  // ===== Issue Operations =====
  async upsertIssue(data: InsertIssue): Promise<Issue> {
    const db = await getDb();
    const validated = insertIssueSchema.parse(data);

    // Check if issue already exists
    const existing = await db
      .select()
      .from(issues)
      .where(
        and(
          eq(issues.repositoryId, validated.repositoryId),
          eq(issues.issueNumber, validated.issueNumber)
        )
      )
      .limit(1);

    if (existing.length > 0) {
      // Update existing issue
      const [updated] = await db
        .update(issues)
        .set({
          state: validated.state,
          title: validated.title,
          closedAt: validated.closedAt,
        })
        .where(eq(issues.id, existing[0].id))
        .returning();
      return updated;
    }

    const [issue] = await db.insert(issues).values(validated).returning();
    return issue;
  }

  async upsertIssues(dataList: InsertIssue[]): Promise<Issue[]> {
    const db = await getDb();
    const results: Issue[] = [];

    for (const data of dataList) {
      const result = await this.upsertIssue(data);
      results.push(result);
    }

    return results;
  }

  async getIssuesByRepository(
    repositoryId: string,
    options: { startDate?: Date; endDate?: Date } = {}
  ): Promise<Issue[]> {
    const { startDate, endDate } = options;
    const db = await getDb();

    const conditions: SQL[] = [];
    conditions.push(eq(issues.repositoryId, repositoryId));

    if (startDate) {
      conditions.push(
        sql`${issues.createdAt} >= ${startDate}`
      );
    }
    if (endDate) {
      conditions.push(
        sql`${issues.createdAt} <= ${endDate}`
      );
    }

    return db
      .select()
      .from(issues)
      .where(conditions.length > 1 ? and(...conditions) : eq(issues.repositoryId, repositoryId))
      .orderBy(desc(issues.createdAt));
  }

  async deleteIssuesByRepository(repositoryId: string): Promise<number> {
    const db = await getDb();
    const deleted = await db
      .delete(issues)
      .where(eq(issues.repositoryId, repositoryId))
      .returning();
    return deleted.length;
  }

  // ===== Aggregation Queries =====

  /**
   * Calculate statistics for a repository within a date range
   * This aggregates data from commits, pull_requests, reviews, and issues tables
   */
  async calculateStatistics(
    repositoryId: string,
    options: { startDate?: Date; endDate?: Date } = {}
  ): Promise<Array<{
    userId: string;
    userName: string;
    userAvatar: string | null;
    userRealName: string | null;
    commitCount: number;
    prOpenCount: number;
    prMergedCount: number;
    prClosedCount: number;
    reviewCount: number;
    validReviewCount: number;
    approvalCount: number;
    mergeCount: number;
    issueCount: number;
    additions: number;
    deletions: number;
  }>> {
    const { startDate, endDate } = options;
    const db = await getDb();

    // Get all users who have any activity in this repository (commits, PRs, reviews, or issues)
    const commitUsers = await db
      .selectDistinct({
        userId: users.id,
        userName: users.githubLogin,
        userAvatar: users.avatarUrl,
        userRealName: users.realName,
      })
      .from(users)
      .innerJoin(commits, eq(commits.userId, users.id))
      .where(eq(commits.repositoryId, repositoryId));

    const prUsers = await db
      .selectDistinct({
        userId: users.id,
        userName: users.githubLogin,
        userAvatar: users.avatarUrl,
        userRealName: users.realName,
      })
      .from(users)
      .innerJoin(pullRequests, eq(pullRequests.userId, users.id))
      .where(eq(pullRequests.repositoryId, repositoryId));

    const reviewUsers = await db
      .selectDistinct({
        userId: users.id,
        userName: users.githubLogin,
        userAvatar: users.avatarUrl,
        userRealName: users.realName,
      })
      .from(users)
      .innerJoin(pullRequestReviews, eq(pullRequestReviews.userId, users.id))
      .where(eq(pullRequestReviews.repositoryId, repositoryId));

    const issueUsers = await db
      .selectDistinct({
        userId: users.id,
        userName: users.githubLogin,
        userAvatar: users.avatarUrl,
        userRealName: users.realName,
      })
      .from(users)
      .innerJoin(issues, eq(issues.userId, users.id))
      .where(eq(issues.repositoryId, repositoryId));

    // Merge all users and deduplicate
    const userMap = new Map<string, typeof commitUsers[0]>();
    [...commitUsers, ...prUsers, ...reviewUsers, ...issueUsers].forEach(user => {
      userMap.set(user.userId, user);
    });
    const activeUsersResult = Array.from(userMap.values());

    // Convert dates to unix timestamps once (shared across all users)
    const startTimestamp = startDate ? Math.floor(startDate.getTime() / 1000) : null;
    const endTimestamp = endDate ? Math.floor(endDate.getTime() / 1000) : null;

    // Pre-fetch data shared across all users for review-related metrics:
    //  - merges grouped by merger (to count PRs each user merged as committer)
    //  - commit dates grouped by PR number (to detect modifications after a review)
    const mergedByConditions: SQL[] = [
      eq(pullRequests.repositoryId, repositoryId),
      eq(pullRequests.state, "merged"),
      sql`${pullRequests.mergedByUserId} IS NOT NULL`,
    ];
    if (startTimestamp) {
      mergedByConditions.push(
        sql`${pullRequests.mergedAt} >= ${startTimestamp}`
      );
    }
    if (endTimestamp) {
      mergedByConditions.push(
        sql`${pullRequests.mergedAt} <= ${endTimestamp}`
      );
    }
    const mergedByRows = await db
      .select({ mergedByUserId: pullRequests.mergedByUserId })
      .from(pullRequests)
      .where(and(...mergedByConditions));
    const mergeCountByUser = new Map<string, number>();
    for (const row of mergedByRows) {
      if (!row.mergedByUserId) continue;
      mergeCountByUser.set(
        row.mergedByUserId,
        (mergeCountByUser.get(row.mergedByUserId) ?? 0) + 1
      );
    }

    const prCommitRows = await db
      .select({
        prNumber: commits.prNumber,
        commitDate: commits.commitDate,
      })
      .from(commits)
      .where(
        and(
          eq(commits.repositoryId, repositoryId),
          sql`${commits.prNumber} IS NOT NULL`
        )
      );
    const prCommitDatesByNumber = new Map<number, Date[]>();
    for (const row of prCommitRows) {
      if (row.prNumber == null) continue;
      const dates = prCommitDatesByNumber.get(row.prNumber) ?? [];
      dates.push(row.commitDate);
      prCommitDatesByNumber.set(row.prNumber, dates);
    }

    const stats = await Promise.all(
      activeUsersResult.map(async (user) => {

        // Count commits
        const commitConditions: SQL[] = [
          eq(commits.repositoryId, repositoryId),
          eq(commits.userId, user.userId),
        ];
        if (startTimestamp) {
          commitConditions.push(
            sql`${commits.commitDate} >= ${startTimestamp}`
          );
        }
        if (endTimestamp) {
          commitConditions.push(
            sql`${commits.commitDate} <= ${endTimestamp}`
          );
        }
        const commitCountResult = await db
          .select({ count: count() })
          .from(commits)
          .where(and(...commitConditions));
        const commitCount = commitCountResult[0]?.count || 0;

        // Pull request metrics are each attributed to the lifecycle event that
        // actually happened in the selected period, rather than the PR's creation
        // date. In particular, code volume (additions/deletions) is bound to the
        // merge date — the moment the code actually landed — so a PR opened outside
        // the period but merged inside it is counted, and a PR opened inside the
        // period but not yet merged is not.
        const userPrs = await db
          .select({
            state: pullRequests.state,
            additions: pullRequests.additions,
            deletions: pullRequests.deletions,
            createdAt: pullRequests.createdAt,
            mergedAt: pullRequests.mergedAt,
            closedAt: pullRequests.closedAt,
          })
          .from(pullRequests)
          .where(
            and(
              eq(pullRequests.repositoryId, repositoryId),
              eq(pullRequests.userId, user.userId)
            )
          );

        const eventInRange = (date: Date | null): boolean => {
          if (!date) return false;
          const ts = Math.floor(date.getTime() / 1000);
          if (startTimestamp !== null && ts < startTimestamp) return false;
          if (endTimestamp !== null && ts > endTimestamp) return false;
          return true;
        };

        const prOpenCount = userPrs.filter(
          (pr) => pr.state === "open" && eventInRange(pr.createdAt)
        ).length;
        const prMergedCount = userPrs.filter(
          (pr) => pr.state === "merged" && eventInRange(pr.mergedAt)
        ).length;
        const prClosedCount = userPrs.filter(
          (pr) => pr.state === "closed" && eventInRange(pr.closedAt)
        ).length;
        // Only count additions/deletions from PRs merged within the period.
        const mergedInPeriod = userPrs.filter(
          (pr) => pr.state === "merged" && eventInRange(pr.mergedAt)
        );
        const additions = mergedInPeriod.reduce(
          (sum, pr) => sum + (pr.additions || 0),
          0
        );
        const deletions = mergedInPeriod.reduce(
          (sum, pr) => sum + (pr.deletions || 0),
          0
        );

        // Count reviews - fetch all review states for this user so we can derive
        // review opinions, valid opinions, approvals, and merges attributed to the reviewer.
        const reviewConditions: SQL[] = [
          eq(pullRequestReviews.repositoryId, repositoryId),
          eq(pullRequestReviews.userId, user.userId),
        ];
        if (startTimestamp) {
          reviewConditions.push(
            sql`${pullRequestReviews.submittedAt} >= ${startTimestamp}`
          );
        }
        if (endTimestamp) {
          reviewConditions.push(
            sql`${pullRequestReviews.submittedAt} <= ${endTimestamp}`
          );
        }
        const userReviews = await db
          .select({
            state: pullRequestReviews.state,
            prNumber: pullRequestReviews.prNumber,
            submittedAt: pullRequestReviews.submittedAt,
          })
          .from(pullRequestReviews)
          .where(and(...reviewConditions));

        // reviewCount: code-review opinions (COMMENTED state only, as before).
        const reviewCount = userReviews.filter((r) => r.state === "COMMENTED").length;

        // validReviewCount: opinions that led to modifications on the same PR,
        // i.e. a COMMENTED review followed by at least one commit on that PR.
        const validReviewCount = userReviews.filter((r) => {
          if (r.state !== "COMMENTED") return false;
          const commitDates = prCommitDatesByNumber.get(r.prNumber);
          return !!commitDates?.some((d) => d > r.submittedAt);
        }).length;

        // approvalCount: approvals this user submitted as committer/reviewer.
        const approvalCount = userReviews.filter((r) => r.state === "APPROVED").length;

        // mergeCount: PRs this user merged as committer (clicked merge) within the period.
        const mergeCount = mergeCountByUser.get(user.userId) ?? 0;

        // Count issues
        const issueConditions: SQL[] = [
          eq(issues.repositoryId, repositoryId),
          eq(issues.userId, user.userId),
        ];
        if (startTimestamp) {
          issueConditions.push(
            sql`${issues.createdAt} >= ${startTimestamp}`
          );
        }
        if (endTimestamp) {
          issueConditions.push(
            sql`${issues.createdAt} <= ${endTimestamp}`
          );
        }
        const issueCountResult = await db
          .select({ count: count() })
          .from(issues)
          .where(and(...issueConditions));
        const issueCount = issueCountResult[0]?.count || 0;

        return {
          userId: user.userId,
          userName: user.userName,
          userAvatar: user.userAvatar,
          userRealName: user.userRealName,
          commitCount,
          prOpenCount,
          prMergedCount,
          prClosedCount,
          reviewCount,
          validReviewCount,
          approvalCount,
          mergeCount,
          issueCount,
          additions,
          deletions,
        };
      })
    );

    // Filter out users with zero activity in the date range
    return stats.filter(
      (stat) =>
        stat.commitCount > 0 ||
        stat.prOpenCount > 0 ||
        stat.prMergedCount > 0 ||
        stat.prClosedCount > 0 ||
        stat.reviewCount > 0 ||
        stat.validReviewCount > 0 ||
        stat.approvalCount > 0 ||
        stat.mergeCount > 0 ||
        stat.issueCount > 0 ||
        stat.additions > 0 ||
        stat.deletions > 0
    );
  }

  // ===== Cleanup Operations =====
  async deleteAllRawDataByRepository(repositoryId: string): Promise<{
    commits: number;
    pullRequests: number;
    pullRequestReviews: number;
    issues: number;
  }> {
    const results = await Promise.all([
      this.deleteCommitsByRepository(repositoryId),
      this.deletePullRequestsByRepository(repositoryId),
      this.deletePullRequestReviewsByRepository(repositoryId),
      this.deleteIssuesByRepository(repositoryId),
    ]);

    return {
      commits: results[0],
      pullRequests: results[1],
      pullRequestReviews: results[2],
      issues: results[3],
    };
  }
}

export const rawDataManager = new RawDataManager();