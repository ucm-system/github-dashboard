import { getClient } from "./db";
import {
  resolveTimeRange,
  previousRange,
  trendBucket,
  zoneOffsetSeconds,
  type TimeRange,
} from "@/lib/time-range";

/**
 * 区间聚合（口径 v2）。
 *
 * 之前是「4 个活跃用户查询 + 每用户 5 条 SQL + JS 过滤」，SQL 数量随用户数线性增长；
 * 现在是常数条 GROUP BY/CTE，所有过滤都在 SQL 里完成。
 *
 * 关键口径：
 *   - 半开区间 [from, toExclusive)，所有时间列都是 unix 秒；
 *   - PR 按事件时间归属（提出 created_at / 合入 merged_at / 关闭 closed_at）；
 *   - 评审默认排除 self-review 与 bot；
 *   - 批准按 (PR, reviewer) 在区间结束前的最新状态计数，重复批准只算一次；
 *   - 合入数记在 merged_by 上，且 merger 会进入活跃用户并集；
 *   - 未关联作者的 commit 单独计数，不进个人榜。
 */

export interface AggregateOptions {
  includeBots?: boolean;
  includeSelfReviews?: boolean;
  /** 滞留 PR 的天数阈值 */
  staleDays?: number;
  withTrends?: boolean;
  withPrevious?: boolean;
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

export interface StatisticsResult {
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
    mode: TimeRange["mode"];
    includeBots: boolean;
    includeSelfReviews: boolean;
    lastSyncedAt: string | null;
    lastSyncStatus: string | null;
    isStale: boolean;
    bucket: "day" | "week" | "month" | null;
  };
}

const EMPTY_TOTALS: Totals = {
  commits: 0,
  prOpened: 0,
  prMerged: 0,
  prClosed: 0,
  prStillOpen: 0,
  reviews: 0,
  selfReviews: 0,
  validReviews: 0,
  approvals: 0,
  inlineComments: 0,
  issueComments: 0,
  merges: 0,
  issues: 0,
  additions: 0,
  deletions: 0,
  users: 0,
};

function num(value: unknown): number {
  const n = Number(value ?? 0);
  return Number.isFinite(n) ? n : 0;
}

function percentile(sorted: number[], p: number): number | null {
  if (sorted.length === 0) return null;
  const idx = (sorted.length - 1) * p;
  const lo = Math.floor(idx);
  const hi = Math.ceil(idx);
  if (lo === hi) return sorted[lo];
  return Math.round(sorted[lo] + (sorted[hi] - sorted[lo]) * (idx - lo));
}

const USER_AGGREGATE_SQL = `
WITH activity AS (
  SELECT user_id FROM commits WHERE repository_id = :repo AND user_id IS NOT NULL
  UNION SELECT user_id FROM pull_requests WHERE repository_id = :repo AND user_id IS NOT NULL
  UNION SELECT user_id FROM pull_request_reviews WHERE repository_id = :repo AND user_id IS NOT NULL
  UNION SELECT user_id FROM issues WHERE repository_id = :repo AND user_id IS NOT NULL
  UNION SELECT merged_by_user_id FROM pull_requests WHERE repository_id = :repo AND merged_by_user_id IS NOT NULL
  UNION SELECT user_id FROM review_comments WHERE repository_id = :repo AND user_id IS NOT NULL
  UNION SELECT user_id FROM issue_comments WHERE repository_id = :repo AND user_id IS NOT NULL
),
c AS (
  SELECT user_id, COUNT(*) AS n
  FROM commits
  WHERE repository_id = :repo AND commit_date >= :from AND commit_date < :to
  GROUP BY user_id
),
p AS (
  SELECT user_id,
    SUM(CASE WHEN created_at >= :from AND created_at < :to THEN 1 ELSE 0 END) AS pr_opened,
    SUM(CASE WHEN state = 'merged' AND merged_at >= :from AND merged_at < :to THEN 1 ELSE 0 END) AS pr_merged,
    SUM(CASE WHEN state = 'closed' AND closed_at >= :from AND closed_at < :to THEN 1 ELSE 0 END) AS pr_closed,
    SUM(CASE WHEN state = 'open' THEN 1 ELSE 0 END) AS pr_still_open,
    COALESCE(SUM(CASE WHEN state = 'merged' AND merged_at >= :from AND merged_at < :to THEN additions END), 0) AS additions,
    COALESCE(SUM(CASE WHEN state = 'merged' AND merged_at >= :from AND merged_at < :to THEN deletions END), 0) AS deletions
  FROM pull_requests
  WHERE repository_id = :repo
  GROUP BY user_id
),
r AS (
  SELECT rv.user_id,
    SUM(CASE WHEN rv.state = 'COMMENTED' AND (:includeSelf = 1 OR rv.user_id <> pr.user_id) THEN 1 ELSE 0 END) AS reviews,
    SUM(CASE WHEN rv.state = 'COMMENTED' AND rv.user_id = pr.user_id THEN 1 ELSE 0 END) AS self_reviews
  FROM pull_request_reviews rv
  JOIN pull_requests pr
    ON pr.repository_id = rv.repository_id AND pr.pr_number = rv.pr_number
  WHERE rv.repository_id = :repo
    AND rv.submitted_at >= :from AND rv.submitted_at < :to
  GROUP BY rv.user_id
),
v AS (
  SELECT rv.user_id, COUNT(*) AS n
  FROM pull_request_reviews rv
  JOIN pull_requests pr
    ON pr.repository_id = rv.repository_id AND pr.pr_number = rv.pr_number
  WHERE rv.repository_id = :repo
    AND rv.state = 'COMMENTED'
    AND rv.submitted_at >= :from AND rv.submitted_at < :to
    AND (:includeSelf = 1 OR rv.user_id <> pr.user_id)
    AND EXISTS (
      SELECT 1 FROM commits c2
      WHERE c2.repository_id = rv.repository_id
        AND c2.pr_number = rv.pr_number
        AND c2.commit_date > rv.submitted_at
    )
  GROUP BY rv.user_id
),
latest AS (
  SELECT rv.user_id, rv.pr_number, rv.state, rv.submitted_at,
    ROW_NUMBER() OVER (
      PARTITION BY rv.pr_number, rv.user_id
      ORDER BY rv.submitted_at DESC, rv.id DESC
    ) AS rn
  FROM pull_request_reviews rv
  WHERE rv.repository_id = :repo AND rv.submitted_at < :to
),
a AS (
  SELECT l.user_id, COUNT(*) AS n
  FROM latest l
  JOIN pull_requests pr
    ON pr.repository_id = :repo AND pr.pr_number = l.pr_number
  WHERE l.rn = 1
    AND l.state = 'APPROVED'
    AND l.submitted_at >= :from
    AND (:includeSelf = 1 OR l.user_id <> pr.user_id)
  GROUP BY l.user_id
),
m AS (
  SELECT merged_by_user_id AS user_id, COUNT(*) AS n
  FROM pull_requests
  WHERE repository_id = :repo
    AND state = 'merged'
    AND merged_at >= :from AND merged_at < :to
    AND merged_by_user_id IS NOT NULL
  GROUP BY merged_by_user_id
),
i AS (
  SELECT user_id, COUNT(*) AS n
  FROM issues
  WHERE repository_id = :repo AND created_at >= :from AND created_at < :to
  GROUP BY user_id
),
rc AS (
  SELECT user_id, COUNT(*) AS n
  FROM review_comments
  WHERE repository_id = :repo AND created_at >= :from AND created_at < :to
  GROUP BY user_id
),
ic AS (
  SELECT user_id, COUNT(*) AS n
  FROM issue_comments
  WHERE repository_id = :repo
    AND is_pr_comment = 0
    AND created_at >= :from AND created_at < :to
  GROUP BY user_id
)
SELECT
  u.id AS user_id,
  u.github_login AS login,
  u.avatar_url AS avatar,
  u.real_name AS real_name,
  u.is_bot AS is_bot,
  COALESCE(c.n, 0) AS commits,
  COALESCE(p.pr_opened, 0) AS pr_opened,
  COALESCE(p.pr_merged, 0) AS pr_merged,
  COALESCE(p.pr_closed, 0) AS pr_closed,
  COALESCE(p.pr_still_open, 0) AS pr_still_open,
  COALESCE(r.reviews, 0) AS reviews,
  COALESCE(r.self_reviews, 0) AS self_reviews,
  COALESCE(v.n, 0) AS valid_reviews,
  COALESCE(a.n, 0) AS approvals,
  COALESCE(rc.n, 0) AS inline_comments,
  COALESCE(ic.n, 0) AS issue_comments,
  COALESCE(m.n, 0) AS merges,
  COALESCE(i.n, 0) AS issues,
  COALESCE(p.additions, 0) AS additions,
  COALESCE(p.deletions, 0) AS deletions
FROM activity act
JOIN users u ON u.id = act.user_id
LEFT JOIN c ON c.user_id = u.id
LEFT JOIN p ON p.user_id = u.id
LEFT JOIN r ON r.user_id = u.id
LEFT JOIN v ON v.user_id = u.id
LEFT JOIN a ON a.user_id = u.id
LEFT JOIN m ON m.user_id = u.id
LEFT JOIN i ON i.user_id = u.id
LEFT JOIN rc ON rc.user_id = u.id
LEFT JOIN ic ON ic.user_id = u.id
WHERE (:includeBots = 1 OR u.is_bot = 0)
`;

const QUALITY_SQL = `
SELECT
  (SELECT COUNT(*) FROM commits
    WHERE repository_id = :repo AND user_id IS NULL
      AND commit_date >= :from AND commit_date < :to) AS unlinked_commits,
  (SELECT COUNT(*) FROM pull_requests
    WHERE repository_id = :repo AND state = 'merged' AND merged_by_user_id IS NULL
      AND merged_at >= :from AND merged_at < :to) AS missing_merged_by,
  (SELECT COUNT(*) FROM pull_request_reviews rv
    JOIN pull_requests pr
      ON pr.repository_id = rv.repository_id AND pr.pr_number = rv.pr_number
    WHERE rv.repository_id = :repo AND rv.state = 'COMMENTED'
      AND rv.user_id = pr.user_id
      AND rv.submitted_at >= :from AND rv.submitted_at < :to) AS self_reviews,
  (SELECT COUNT(*) FROM users u
    WHERE u.is_bot = 1
      AND u.id IN (
        SELECT user_id FROM commits WHERE repository_id = :repo AND user_id IS NOT NULL
        UNION SELECT user_id FROM pull_requests WHERE repository_id = :repo AND user_id IS NOT NULL
        UNION SELECT user_id FROM pull_request_reviews WHERE repository_id = :repo AND user_id IS NOT NULL
        UNION SELECT user_id FROM issues WHERE repository_id = :repo AND user_id IS NOT NULL
        UNION SELECT merged_by_user_id FROM pull_requests WHERE repository_id = :repo AND merged_by_user_id IS NOT NULL
      )) AS bot_users,
  (SELECT MIN(commit_date) FROM commits WHERE repository_id = :repo) AS commit_min,
  (SELECT MAX(commit_date) FROM commits WHERE repository_id = :repo) AS commit_max,
  (SELECT MIN(created_at) FROM pull_requests WHERE repository_id = :repo) AS pr_min,
  (SELECT MAX(COALESCE(merged_at, closed_at, created_at)) FROM pull_requests WHERE repository_id = :repo) AS pr_max
`;

const MERGED_PR_SQL = `
SELECT
  pr.pr_number,
  pr.created_at,
  pr.merged_at,
  pr.first_human_review_at,
  pr.additions,
  pr.deletions,
  EXISTS (
    SELECT 1 FROM pull_request_reviews rv
    JOIN users ru ON ru.id = rv.user_id
    WHERE rv.repository_id = pr.repository_id
      AND rv.pr_number = pr.pr_number
      AND rv.user_id <> pr.user_id
      AND ru.is_bot = 0
      AND rv.state IN ('COMMENTED', 'APPROVED', 'CHANGES_REQUESTED')
  ) AS has_human_review
FROM pull_requests pr
WHERE pr.repository_id = :repo
  AND pr.state = 'merged'
  AND pr.merged_at >= :from AND pr.merged_at < :to
`;

const STALE_PR_SQL = `
SELECT COUNT(*) AS n
FROM pull_requests
WHERE repository_id = :repo
  AND state = 'open'
  AND COALESCE(updated_at, created_at) < :staleBefore
`;

const REPO_META_SQL = `
SELECT last_synced_at, last_sync_status, timezone, default_branch
FROM repositories WHERE id = :repo
`;

function trendSql(bucket: "day" | "week" | "month"): string {
  const fmt =
    bucket === "day" ? "%Y-%m-%d" : bucket === "week" ? "%Y-W%W" : "%Y-%m";
  return `
SELECT bucket, SUM(commits) AS commits, SUM(pr_opened) AS pr_opened,
       SUM(pr_merged) AS pr_merged, SUM(reviews) AS reviews
FROM (
  SELECT strftime('${fmt}', commit_date + :offset, 'unixepoch') AS bucket,
         1 AS commits, 0 AS pr_opened, 0 AS pr_merged, 0 AS reviews
  FROM commits
  WHERE repository_id = :repo AND commit_date >= :from AND commit_date < :to
  UNION ALL
  SELECT strftime('${fmt}', created_at + :offset, 'unixepoch'),
         0, 1, 0, 0
  FROM pull_requests
  WHERE repository_id = :repo AND created_at >= :from AND created_at < :to
  UNION ALL
  SELECT strftime('${fmt}', merged_at + :offset, 'unixepoch'),
         0, 0, 1, 0
  FROM pull_requests
  WHERE repository_id = :repo AND state = 'merged'
    AND merged_at >= :from AND merged_at < :to
  UNION ALL
  SELECT strftime('${fmt}', rv.submitted_at + :offset, 'unixepoch'),
         0, 0, 0, 1
  FROM pull_request_reviews rv
  JOIN pull_requests pr
    ON pr.repository_id = rv.repository_id AND pr.pr_number = rv.pr_number
  JOIN users u ON u.id = rv.user_id
  WHERE rv.repository_id = :repo
    AND rv.state = 'COMMENTED'
    AND rv.submitted_at >= :from AND rv.submitted_at < :to
    AND (:includeSelf = 1 OR rv.user_id <> pr.user_id)
    AND (:includeBots = 1 OR u.is_bot = 0)
)
GROUP BY bucket
ORDER BY bucket
`;
}

interface UserRow {
  user_id: string;
  login: string;
  avatar: string | null;
  real_name: string | null;
  is_bot: number;
  commits: number;
  pr_opened: number;
  pr_merged: number;
  pr_closed: number;
  pr_still_open: number;
  reviews: number;
  self_reviews: number;
  valid_reviews: number;
  approvals: number;
  inline_comments: number;
  issue_comments: number;
  merges: number;
  issues: number;
  additions: number;
  deletions: number;
}

function toUserStatistics(row: UserRow): UserStatistics {
  return {
    userId: row.user_id,
    userName: row.login,
    userAvatar: row.avatar ?? null,
    userRealName: row.real_name ?? null,
    isBot: num(row.is_bot) === 1,
    commitCount: num(row.commits),
    prOpenedCount: num(row.pr_opened),
    prMergedCount: num(row.pr_merged),
    prClosedCount: num(row.pr_closed),
    prStillOpenCount: num(row.pr_still_open),
    reviewCount: num(row.reviews),
    selfReviewCount: num(row.self_reviews),
    validReviewCount: num(row.valid_reviews),
    approvalCount: num(row.approvals),
    inlineCommentCount: num(row.inline_comments),
    issueCommentCount: num(row.issue_comments),
    mergeCount: num(row.merges),
    issueCount: num(row.issues),
    additions: num(row.additions),
    deletions: num(row.deletions),
  };
}

function sumTotals(users: UserStatistics[]): Totals {
  const totals: Totals = { ...EMPTY_TOTALS, users: users.length };
  for (const u of users) {
    totals.commits += u.commitCount;
    totals.prOpened += u.prOpenedCount;
    totals.prMerged += u.prMergedCount;
    totals.prClosed += u.prClosedCount;
    totals.prStillOpen += u.prStillOpenCount;
    totals.reviews += u.reviewCount;
    totals.selfReviews += u.selfReviewCount;
    totals.validReviews += u.validReviewCount;
    totals.approvals += u.approvalCount;
    totals.inlineComments += u.inlineCommentCount;
    totals.issueComments += u.issueCommentCount;
    totals.merges += u.mergeCount;
    totals.issues += u.issueCount;
    totals.additions += u.additions;
    totals.deletions += u.deletions;
  }
  return totals;
}

async function queryUsers(
  repositoryId: string,
  range: TimeRange,
  options: AggregateOptions
): Promise<UserStatistics[]> {
  const client = await getClient();
  const rs = await client.execute({
    sql: USER_AGGREGATE_SQL,
    args: {
      repo: repositoryId,
      from: range.fromTs,
      to: range.toExclusiveTs,
      includeSelf: options.includeSelfReviews ? 1 : 0,
      includeBots: options.includeBots ? 1 : 0,
    },
  });

  const users = (rs.rows as unknown as UserRow[]).map(toUserStatistics);
  // 与旧实现一致：区间内没有任何活动的用户不展示。
  // 注意「当前仍 open」是快照，不参与这个判断，否则会混入与区间无关的人。
  return users.filter(
    (u) =>
      u.commitCount > 0 ||
      u.prOpenedCount > 0 ||
      u.prMergedCount > 0 ||
      u.prClosedCount > 0 ||
      u.reviewCount > 0 ||
      u.selfReviewCount > 0 ||
      u.validReviewCount > 0 ||
      u.approvalCount > 0 ||
      u.inlineCommentCount > 0 ||
      u.issueCommentCount > 0 ||
      u.mergeCount > 0 ||
      u.issueCount > 0 ||
      u.additions > 0 ||
      u.deletions > 0
  );
}

async function queryFlow(
  repositoryId: string,
  range: TimeRange,
  options: AggregateOptions
): Promise<FlowMetrics> {
  const client = await getClient();
  const staleDays = options.staleDays ?? 14;
  const nowTs = Math.floor(Date.now() / 1000);

  const [mergedRs, staleRs] = await Promise.all([
    client.execute({
      sql: MERGED_PR_SQL,
      args: { repo: repositoryId, from: range.fromTs, to: range.toExclusiveTs },
    }),
    client.execute({
      sql: STALE_PR_SQL,
      args: { repo: repositoryId, staleBefore: nowTs - staleDays * 86400 },
    }),
  ]);

  const cycleTimes: number[] = [];
  const firstReviewTimes: number[] = [];
  const buckets = { S: 0, M: 0, L: 0, XL: 0 };
  let reviewed = 0;

  for (const row of mergedRs.rows) {
    const createdAt = num(row.created_at);
    const mergedAt = num(row.merged_at);
    if (mergedAt > createdAt) cycleTimes.push(mergedAt - createdAt);

    const firstReview = row.first_human_review_at == null ? null : num(row.first_human_review_at);
    if (firstReview !== null && firstReview >= createdAt) {
      firstReviewTimes.push(firstReview - createdAt);
    }

    if (num(row.has_human_review) === 1) reviewed += 1;

    const size = num(row.additions) + num(row.deletions);
    if (size <= 100) buckets.S += 1;
    else if (size <= 400) buckets.M += 1;
    else if (size <= 1000) buckets.L += 1;
    else buckets.XL += 1;
  }

  cycleTimes.sort((a, b) => a - b);
  firstReviewTimes.sort((a, b) => a - b);
  const mergedPrCount = mergedRs.rows.length;

  return {
    mergedPrCount,
    cycleTimeP50: percentile(cycleTimes, 0.5),
    cycleTimeP90: percentile(cycleTimes, 0.9),
    timeToFirstReviewP50: percentile(firstReviewTimes, 0.5),
    timeToFirstReviewP90: percentile(firstReviewTimes, 0.9),
    reviewedMergedCount: reviewed,
    reviewCoverage: mergedPrCount > 0 ? reviewed / mergedPrCount : null,
    stalePrCount: num(staleRs.rows[0]?.n),
    prSizeBuckets: buckets,
  };
}

async function queryTrends(
  repositoryId: string,
  range: TimeRange,
  options: AggregateOptions
): Promise<TrendPoint[]> {
  const client = await getClient();
  const bucket = trendBucket(range);
  const rs = await client.execute({
    sql: trendSql(bucket),
    args: {
      repo: repositoryId,
      from: range.fromTs,
      to: range.toExclusiveTs,
      offset: zoneOffsetSeconds(range.toExclusiveTs, range.timezone),
      includeSelf: options.includeSelfReviews ? 1 : 0,
      includeBots: options.includeBots ? 1 : 0,
    },
  });

  return rs.rows.map((row) => ({
    date: String(row.bucket),
    commits: num(row.commits),
    prOpened: num(row.pr_opened),
    prMerged: num(row.pr_merged),
    reviews: num(row.reviews),
  }));
}

function isoOrNull(ts: unknown): string | null {
  const n = Number(ts);
  if (!Number.isFinite(n) || n <= 0) return null;
  return new Date(n * 1000).toISOString();
}

export async function aggregateRepositoryStats(
  repositoryId: string,
  input: { from?: string | null; to?: string | null; days?: string | number | null },
  options: AggregateOptions = {}
): Promise<StatisticsResult> {
  const client = await getClient();

  const metaRs = await client.execute({
    sql: REPO_META_SQL,
    args: { repo: repositoryId },
  });
  const repoMeta = metaRs.rows[0];
  if (!repoMeta) {
    throw new Error("仓库不存在");
  }

  const range = resolveTimeRange(input, repoMeta.timezone as string | null);
  const opts: AggregateOptions = {
    includeBots: options.includeBots ?? false,
    includeSelfReviews: options.includeSelfReviews ?? false,
    staleDays: options.staleDays,
    withTrends: options.withTrends ?? true,
    withPrevious: options.withPrevious ?? true,
  };

  const [users, qualityRs, flow] = await Promise.all([
    queryUsers(repositoryId, range, opts),
    client.execute({
      sql: QUALITY_SQL,
      args: { repo: repositoryId, from: range.fromTs, to: range.toExclusiveTs },
    }),
    queryFlow(repositoryId, range, opts),
  ]);

  const [trends, previousUsers] = await Promise.all([
    opts.withTrends ? queryTrends(repositoryId, range, opts) : Promise.resolve(null),
    opts.withPrevious
      ? queryUsers(repositoryId, previousRange(range), opts)
      : Promise.resolve(null),
  ]);

  const q = qualityRs.rows[0] ?? {};
  const dataFromTs = Math.min(
    ...[q.commit_min, q.pr_min].map((v) => Number(v)).filter((v) => Number.isFinite(v) && v > 0)
  );
  const dataToTs = Math.max(
    ...[q.commit_max, q.pr_max].map((v) => Number(v)).filter((v) => Number.isFinite(v) && v > 0)
  );

  const lastSyncedAt = isoOrNull(repoMeta.last_synced_at);
  const isStale = !lastSyncedAt || Date.now() - new Date(lastSyncedAt).getTime() > 36 * 3600 * 1000;

  return {
    users,
    totals: sumTotals(users),
    previousTotals: previousUsers ? sumTotals(previousUsers) : null,
    flow,
    quality: {
      unlinkedCommits: num(q.unlinked_commits),
      missingMergedBy: num(q.missing_merged_by),
      botsHidden: opts.includeBots ? 0 : num(q.bot_users),
      selfReviewsHidden: opts.includeSelfReviews ? 0 : num(q.self_reviews),
      dataFrom: isoOrNull(Number.isFinite(dataFromTs) ? dataFromTs : null),
      dataTo: isoOrNull(Number.isFinite(dataToTs) ? dataToTs : null),
    },
    trends,
    meta: {
      from: range.from,
      to: range.to,
      fromTs: range.fromTs,
      toExclusiveTs: range.toExclusiveTs,
      timezone: range.timezone,
      mode: range.mode,
      includeBots: !!opts.includeBots,
      includeSelfReviews: !!opts.includeSelfReviews,
      lastSyncedAt,
      lastSyncStatus: (repoMeta.last_sync_status as string | null) ?? null,
      isStale,
      bucket: opts.withTrends ? trendBucket(range) : null,
    },
  };
}
