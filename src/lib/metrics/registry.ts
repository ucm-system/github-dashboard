/**
 * 指标注册表：API 响应字段、表格列、Methodology 页共用同一份定义，
 * 避免"文档写的口径"和"代码算的口径"再次分叉。
 *
 * 只描述口径，不参与计算；计算在 src/storage/database/statistics.ts。
 */

export type MetricGroup = "activity" | "review" | "flow" | "quality";

export interface MetricDefinition {
  /** API 响应里的字段名 */
  id: string;
  /** 界面展示名 */
  label: string;
  group: MetricGroup;
  /** 公式 / 判定条件（口径页展示，保留精确字段名） */
  formula: string;
  /** 悬浮提示用的一句话说明，不出现字段名 */
  summary?: string;
  /** 归属对象 */
  attribution: string;
  /** 排除项 */
  excludes: string[];
  /** 是否为启发式指标（展示时需要标注） */
  heuristic?: boolean;
  /** 个人榜指标 / 仓库级指标 */
  scope: "user" | "repo";
  /** 表格里默认是否展示 */
  defaultVisible?: boolean;
}

export const METRIC_GROUP_LABELS: Record<MetricGroup, string> = {
  activity: "活动量",
  review: "评审",
  flow: "流程",
  quality: "数据质量",
};

export const METRICS: MetricDefinition[] = [
  {
    id: "commitCount",
    label: "Commits",
    summary: "区间内的提交数，同一提交只算一次",
    group: "activity",
    formula: "commit_date 落在区间内的 commit 条数（按 repository_id + sha 去重）",
    attribution: "commit 作者（未关联 GitHub 账号的单独计入「未关联」，不进个人榜）",
    excludes: ["当前口径仍合并统计默认分支提交与 PR 分支提交（保持现状）"],
    scope: "user",
    defaultVisible: true,
  },
  {
    id: "prOpenedCount",
    label: "PR 提出",
    summary: "区间内提出的 PR 数",
    group: "activity",
    formula: "created_at 落在区间内的 PR 数（不看当前状态）",
    attribution: "PR 作者",
    excludes: ["bot（默认）"],
    scope: "user",
    defaultVisible: true,
  },
  {
    id: "prMergedCount",
    label: "PR 合入",
    summary: "区间内合入的 PR 数",
    group: "activity",
    formula: "state = merged 且 merged_at 落在区间内",
    attribution: "PR 作者",
    excludes: ["bot（默认）"],
    scope: "user",
    defaultVisible: true,
  },
  {
    id: "prClosedCount",
    label: "PR 关闭",
    summary: "区间内关闭且未合入的 PR 数",
    group: "activity",
    formula: "state = closed（未合入）且 closed_at 落在区间内",
    attribution: "PR 作者",
    excludes: ["bot（默认）"],
    scope: "user",
    defaultVisible: true,
  },
  {
    id: "prStillOpenCount",
    label: "当前仍 open",
    summary: "目前仍未关闭的 PR 数，不随区间变化",
    group: "activity",
    formula: "state = open 的 PR 数（当前快照，不随区间变化）",
    attribution: "PR 作者",
    excludes: [],
    scope: "user",
    defaultVisible: false,
  },
  {
    id: "reviewCount",
    label: "评审意见",
    summary: "区间内提交的评审意见数，不含批准",
    group: "review",
    formula: "submitted_at 落在区间内、state = COMMENTED 的 review 数",
    attribution: "reviewer",
    excludes: ["self-review（默认）", "bot（默认）"],
    scope: "user",
    defaultVisible: true,
  },
  {
    id: "selfReviewCount",
    label: "自评",
    summary: "作者给自己 PR 提的评审意见数",
    group: "review",
    formula: "reviewer = PR 作者 的 COMMENTED review 数（单列，不进主榜）",
    attribution: "reviewer",
    excludes: [],
    scope: "user",
    defaultVisible: false,
  },
  {
    id: "validReviewCount",
    label: "意见后有改动",
    summary: "提完意见后，该 PR 又有了新提交",
    group: "review",
    formula: "COMMENTED review 之后，同一 PR 上存在 commit_date 更晚的 commit",
    attribution: "reviewer",
    excludes: ["self-review（默认）", "bot（默认）"],
    heuristic: true,
    scope: "user",
    defaultVisible: true,
  },
  {
    id: "approvalCount",
    label: "批准",
    summary: "区间内给出的批准数，同一人对同一 PR 只算一次",
    group: "review",
    formula: "按 (PR, reviewer) 取区间结束前的最新一条 review，状态为 APPROVED 计 1 次",
    attribution: "reviewer",
    excludes: ["同一 reviewer 的重复批准只计一次", "被后续 review 覆盖/撤销的不计", "self-review（默认）", "bot（默认）"],
    scope: "user",
    defaultVisible: true,
  },
  {
    id: "inlineCommentCount",
    label: "行内评论",
    summary: "区间内写在代码行上的评论数",
    group: "review",
    formula: "created_at 落在区间内的仓库级 inline review comment 数",
    attribution: "评论者",
    excludes: ["bot（默认）"],
    scope: "user",
    defaultVisible: true,
  },
  {
    id: "issueCommentCount",
    label: "Issue 评论",
    summary: "区间内的 issue 评论数，不含 PR 下的评论",
    group: "review",
    formula: "created_at 落在区间内、且不属于 PR 的 issue comment 数",
    attribution: "评论者",
    excludes: ["PR 上的普通评论", "bot（默认）"],
    scope: "user",
    defaultVisible: false,
  },
  {
    id: "mergeCount",
    label: "执行合入",
    summary: "区间内由该用户点击合入的 PR 数",
    group: "activity",
    formula: "state = merged 且 merged_at 落在区间内，按 merged_by 计数",
    attribution: "合入执行者（与 PR 作者分开统计）",
    excludes: ["bot（默认）"],
    scope: "user",
    defaultVisible: true,
  },
  {
    id: "issueCount",
    label: "Issues",
    summary: "区间内提出的 issue 数",
    group: "activity",
    formula: "created_at 落在区间内的 issue 数",
    attribution: "issue 作者",
    excludes: ["bot（默认）"],
    scope: "user",
    defaultVisible: true,
  },
  {
    id: "additions",
    label: "+ 新增行",
    summary: "区间内合入的 PR 的新增行数",
    group: "activity",
    formula: "区间内合入的 PR 的 additions 之和",
    attribution: "PR 作者",
    excludes: ["含生成文件；仅作为变更量参考，不作为绩效主指标"],
    scope: "user",
    defaultVisible: true,
  },
  {
    id: "deletions",
    label: "- 删除行",
    summary: "区间内合入的 PR 的删除行数",
    group: "activity",
    formula: "区间内合入的 PR 的 deletions 之和",
    attribution: "PR 作者",
    excludes: ["含生成文件；仅作为变更量参考，不作为绩效主指标"],
    scope: "user",
    defaultVisible: true,
  },
  // —— 仓库级流程指标 ——
  {
    id: "cycleTimeP50",
    label: "Cycle time p50",
    group: "flow",
    formula: "区间内合入 PR 的 (merged_at - created_at) 中位数",
    attribution: "仓库",
    excludes: ["只统计已合入 PR"],
    scope: "repo",
  },
  {
    id: "cycleTimeP90",
    label: "Cycle time p90",
    group: "flow",
    formula: "区间内合入 PR 的 (merged_at - created_at) 90 分位",
    attribution: "仓库",
    excludes: ["只统计已合入 PR"],
    scope: "repo",
  },
  {
    id: "timeToFirstReviewP50",
    label: "首次人工评审 p50",
    group: "flow",
    formula: "first_human_review_at - created_at 的中位数",
    attribution: "仓库",
    excludes: ["只统计有非作者、非 bot review 的 PR"],
    scope: "repo",
  },
  {
    id: "reviewCoverage",
    label: "评审覆盖率",
    summary: "合入的 PR 里，至少有一条人工评审的比例",
    group: "flow",
    formula: "区间内合入的 PR 中，至少有 1 条人工 review 的比例",
    attribution: "仓库",
    excludes: ["self-review 与 bot 不算人工评审"],
    scope: "repo",
  },
  {
    id: "stalePrCount",
    label: "滞留 PR",
    group: "flow",
    formula: "state = open 且 updated_at 早于 N 天前的 PR 数（当前快照）",
    attribution: "仓库",
    excludes: [],
    scope: "repo",
  },
  {
    id: "prSizeBuckets",
    label: "PR 大小分布",
    group: "flow",
    formula: "区间内合入 PR 按 additions + deletions 分桶（S ≤100 / M ≤400 / L ≤1000 / XL >1000）",
    attribution: "仓库",
    excludes: [],
    scope: "repo",
  },
];

export const METRIC_BY_ID: Record<string, MetricDefinition> = Object.fromEntries(
  METRICS.map((m) => [m.id, m])
);

/** 个人指标 id → 汇总对象（totals）里的字段名。 */
export const METRIC_TOTALS_KEY: Record<string, string> = {
  commitCount: "commits",
  prOpenedCount: "prOpened",
  prMergedCount: "prMerged",
  prClosedCount: "prClosed",
  prStillOpenCount: "prStillOpen",
  reviewCount: "reviews",
  selfReviewCount: "selfReviews",
  validReviewCount: "validReviews",
  approvalCount: "approvals",
  inlineCommentCount: "inlineComments",
  issueCommentCount: "issueComments",
  mergeCount: "merges",
  issueCount: "issues",
  additions: "additions",
  deletions: "deletions",
};

export const USER_METRICS = METRICS.filter((m) => m.scope === "user");
export const REPO_METRICS = METRICS.filter((m) => m.scope === "repo");

/** 口径通用规则，Methodology 页顶部展示。 */
export const GLOBAL_RULES: string[] = [
  "所有区间都是半开区间 [from 00:00, to+1 00:00)，结束日期包含当天；边界按仓库时区（默认 Asia/Shanghai）计算。",
  "每个指标按「事件发生时间」归属：PR 提出用 created_at，合入用 merged_at，关闭用 closed_at，评审用 submitted_at，commit 用 commit_date，issue 用 created_at。",
  "默认排除 bot 账号与 self-review（作者评自己的 PR），可在界面上打开开关查看。",
  "PR 作者与合入执行者分开统计：合入数记在 merged_by 上，不会覆盖作者。",
  "未关联 GitHub 账号的 commit 不会被丢弃，单独计入「未关联」。",
  "个人榜是「活动量」，不是绩效：代码行数与 commit 数容易被拆分提交、生成文件、squash/rebase 影响，不应作为唯一排序依据。",
];
