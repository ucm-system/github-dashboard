import { eq, and, desc, SQL, sql } from "drizzle-orm";
import { getDb } from "./db";
import {
  statistics,
  insertStatisticsSchema,
  repositories,
  users,
} from "./shared/schema";
import type { Statistics, InsertStatistics } from "./shared/schema";

export class StatisticsManager {
  async createStatistics(data: InsertStatistics): Promise<Statistics> {
    const db = await getDb();
    const validated = insertStatisticsSchema.parse(data);
    const [stat] = await db.insert(statistics).values(validated).returning();
    return stat;
  }

  async getStatisticsByRepository(
    repositoryId: string,
    options: { startDate?: Date; endDate?: Date } = {}
  ): Promise<Statistics[]> {
    const { startDate, endDate } = options;
    const db = await getDb();

    const conditions: SQL[] = [];
    conditions.push(eq(statistics.repositoryId, repositoryId));

    if (startDate) {
      conditions.push(eq(statistics.startDate, startDate));
    }
    if (endDate) {
      conditions.push(eq(statistics.endDate, endDate));
    }

    if (conditions.length > 1) {
      return db
        .select()
        .from(statistics)
        .where(and(...conditions))
        .orderBy(desc(statistics.startDate));
    }

    return db
      .select()
      .from(statistics)
      .where(eq(statistics.repositoryId, repositoryId))
      .orderBy(desc(statistics.startDate));
  }

  async getStatisticsWithDetails(
    repositoryId: string,
    options: { startDate?: Date; endDate?: Date } = {}
  ): Promise<Array<any>> {
    const { startDate, endDate } = options;
    const db = await getDb();

    const conditions: SQL[] = [];
    conditions.push(eq(statistics.repositoryId, repositoryId));

    // Add date range filters - exact match on date part
    if (startDate && endDate) {
      // Check if this is "All Time" (epoch start)
      const isAllTime = startDate.getTime() === 0;

      if (isAllTime) {
        // For All Time, match records with epoch start date
        conditions.push(
          sql`DATE(${statistics.startDate}) = DATE(${startDate})`
        );
      } else {
        // For specific date ranges, use exact match on both dates
        conditions.push(
          sql`DATE(${statistics.startDate}) = DATE(${startDate}) AND DATE(${statistics.endDate}) = DATE(${endDate})`
        );
      }
    }

    const result = await db
      .select({
        id: statistics.id,
        repositoryId: statistics.repositoryId,
        userId: statistics.userId,
        commitCount: statistics.commitCount,
        prOpenCount: statistics.prOpenCount,
        prMergedCount: statistics.prMergedCount,
        prClosedCount: statistics.prClosedCount,
        reviewCount: statistics.reviewCount,
        issueCount: statistics.issueCount,
        additions: statistics.additions,
        deletions: statistics.deletions,
        startDate: statistics.startDate,
        endDate: statistics.endDate,
        createdAt: statistics.createdAt,
        userName: users.githubLogin,
        userAvatar: users.avatarUrl,
        userRealName: users.realName,
      })
      .from(statistics)
      .leftJoin(users, eq(statistics.userId, users.id))
      .where(conditions.length > 1 ? and(...conditions) : eq(statistics.repositoryId, repositoryId))
      .orderBy(desc(statistics.endDate));

    return result;
  }

  async getLatestStatistics(
    repositoryId: string
  ): Promise<Statistics[]> {
    const db = await getDb();
    return db
      .select()
      .from(statistics)
      .where(eq(statistics.repositoryId, repositoryId))
      .orderBy(desc(statistics.endDate))
      .limit(1);
  }

  async deleteStatisticsByRepository(
    repositoryId: string,
    options: { startDate?: Date; endDate?: Date } = {}
  ): Promise<number> {
    const { startDate, endDate } = options;
    const db = await getDb();

    const conditions: SQL[] = [];
    conditions.push(eq(statistics.repositoryId, repositoryId));

    // Add date range filters - delete only exact matching records
    if (startDate && endDate) {
      // Check if this is "All Time" (epoch start)
      const isAllTime = startDate.getTime() === 0;

      if (isAllTime) {
        // For All Time, delete records with epoch start date
        conditions.push(
          sql`DATE(${statistics.startDate}) = DATE(${startDate})`
        );
      } else {
        // For specific date ranges, use exact match on both dates
        conditions.push(
          sql`DATE(${statistics.startDate}) = DATE(${startDate}) AND DATE(${statistics.endDate}) = DATE(${endDate})`
        );
      }
    }

    const deleted = await db
      .delete(statistics)
      .where(conditions.length > 1 ? and(...conditions) : eq(statistics.repositoryId, repositoryId))
      .returning();

    return deleted.length;
  }

  async getRepositoryStatisticsSummary(
    repositoryId: string
  ): Promise<{
    totalCommits: number;
    totalPRs: number;
    totalReviews: number;
    totalIssues: number;
    totalUsers: number;
  }> {
    const db = await getDb();
    const stats = await this.getStatisticsByRepository(repositoryId);

    return stats.reduce(
      (acc, stat) => ({
        totalCommits: acc.totalCommits + stat.commitCount,
        totalPRs:
          acc.totalPRs +
          stat.prOpenCount +
          stat.prMergedCount +
          stat.prClosedCount,
        totalReviews: acc.totalReviews + stat.reviewCount,
        totalIssues: acc.totalIssues + stat.issueCount,
        totalUsers: acc.totalUsers + 1,
      }),
      {
        totalCommits: 0,
        totalPRs: 0,
        totalReviews: 0,
        totalIssues: 0,
        totalUsers: 0,
      }
    );
  }
}

export const statisticsManager = new StatisticsManager();