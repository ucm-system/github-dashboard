import type { MetricDefinition } from "@/lib/metrics/registry";

export interface Repository {
  id: string;
  name: string;
  owner: string;
  url: string;
  isActive: boolean;
  hasToken?: boolean;
  createdAt: string;
  updatedAt: string | null;
  lastSyncedAt: string | null;
  lastSyncStatus: string | null;
  lastSyncError: string | null;
  defaultBranch: string | null;
}

export interface UserStatistics {
  userId: string;
  userName: string;
  userAvatar: string | null;
  userRealName: string | null;
  isBot: boolean;
  commitCount: number;
  prOpenedCount: number;
  prMergedCount: number;
  prClosedCount: number;
  prStillOpenCount: number;
  reviewCount: number;
  selfReviewCount: number;
  validReviewCount: number;
  approvalCount: number;
  inlineCommentCount: number;
  issueCommentCount: number;
  mergeCount: number;
  issueCount: number;
  additions: number;
  deletions: number;
}

export interface Totals {
  commits: number;
  prOpened: number;
  prMerged: number;
  prClosed: number;
  prStillOpen: number;
  reviews: number;
  selfReviews: number;
  validReviews: number;
  approvals: number;
  inlineComments: number;
  issueComments: number;
  merges: number;
  issues: number;
  additions: number;
  deletions: number;
  users: number;
}

export interface FlowMetrics {
  mergedPrCount: number;
  cycleTimeP50: number | null;
  cycleTimeP90: number | null;
  timeToFirstReviewP50: number | null;
  timeToFirstReviewP90: number | null;
  reviewedMergedCount: number;
  reviewCoverage: number | null;
  stalePrCount: number;
  prSizeBuckets: { S: number; M: number; L: number; XL: number };
}

export interface DataQuality {
  unlinkedCommits: number;
  missingMergedBy: number;
  botsHidden: number;
  selfReviewsHidden: number;
  dataFrom: string | null;
  dataTo: string | null;
}

export interface TrendPoint {
  date: string;
  commits: number;
  prOpened: number;
  prMerged: number;
  reviews: number;
}

export interface StatisticsResponse {
  users: UserStatistics[];
  totals: Totals;
  previousTotals: Totals | null;
  flow: FlowMetrics;
  quality: DataQuality;
  trends: TrendPoint[] | null;
  meta: {
    from: string;
    to: string;
    fromTs: number;
    toExclusiveTs: number;
    timezone: string;
    mode: "calendar" | "rolling" | "all";
    includeBots: boolean;
    includeSelfReviews: boolean;
    lastSyncedAt: string | null;
    lastSyncStatus: string | null;
    isStale: boolean;
    bucket: "day" | "week" | "month" | null;
  };
}

export interface SyncJob {
  id: string;
  status: "running" | "success" | "error";
  mode: string;
  phase: string;
  startedAt: number;
  finishedAt: number | null;
  error: string | null;
  results: Array<{
    repositoryId: string;
    repository?: string;
    success: boolean;
    error?: string;
    result?: {
      counts: Record<string, number>;
      requests: number;
      notModified: number;
      durationSeconds: number;
    };
  }>;
}

export interface UserActivity {
  user: { id: string; login: string; realName: string | null; avatarUrl: string | null };
  repository: { owner: string; name: string };
  pullRequests: Array<{
    number: number;
    title: string | null;
    state: string;
    createdAt: string;
    mergedAt: string | null;
    closedAt: string | null;
    additions: number;
    deletions: number;
    url: string;
  }>;
  reviews: Array<{
    prNumber: number;
    prTitle: string | null;
    state: string;
    submittedAt: string;
    url: string;
  }>;
  commits: Array<{
    sha: string;
    message: string | null;
    commitDate: string;
    prNumber: number | null;
    url: string;
  }>;
  merges: Array<{ number: number; title: string | null; mergedAt: string; url: string }>;
}

export type { MetricDefinition };
