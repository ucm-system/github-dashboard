# GitHub Dashboard 统计口径与前端优化调研报告

| 项目 | 内容 |
|---|---|
| 调研日期 | 2026-12-14 |
| 代码基线 | `frontend-sqlite`，Git 提交 `bad1d82`（另有本地 npm 脚本改动，未改业务代码） |
| 数据快照 | `github-dashboard.db`：1 个仓库，数据截至约 2026-06 |
| 调研方式 | 代码走读、本地 dev server 实测、SQL 验证、GitHub 官方文档核验、同类项目调研 |
| 文档性质 | 调研与改进建议，不含代码变更 |

---

## 目录

1. [结论摘要](#1-结论摘要)
2. [系统现状](#2-系统现状)
3. [统计方法问题清单](#3-统计方法问题清单)
4. [建议的指标口径 v2](#4-建议的指标口径-v2)
5. [同步架构优化](#5-同步架构优化)
6. [聚合与存储优化](#6-聚合与存储优化)
7. [同类项目调研](#7-同类项目调研)
8. [前端优化建议](#8-前端优化建议)
9. [实施路线图](#9-实施路线图)
10. [验收用例](#10-验收用例)
11. [风险与待决策事项](#11-风险与待决策事项)
12. [附录](#12-附录)

---

## 1. 结论摘要

**一句话结论**：当前“GitHub → 原始表 → 按区间实时聚合”的架构方向是对的，但统计口径有 8 处会直接算错数字，同步是 N+1 全量重拉，前端仍处于 MVP 阶段。建议顺序是：

> **先修口径 → 再改同步 → 最后做可视化改版。**

如果只做三件事：

1. **修正确性**：日期边界、PR 同步窗口、self-review/bot 过滤、commit 双计、`merged_by` 丢失。
2. **改同步**：按 `updated_at` 增量 + GraphQL 批量 + 异步任务 + 同步状态记录。
3. **改前端第一屏**：数据新鲜度、排序/筛选/合计、趋势图与用户下钻。

否则，新加的图表和排行榜只会把错误数字放大。

当前最值得注意的实测结果：

| 指标 | 实测 |
|---|---|
| 数据规模 | 47 用户 / 192 commits / 237 PR（167 merged、38 closed、32 open）/ 766 reviews / 13 issues |
| 统计接口 | All Time 约 30–40ms；内部约 188 条 SQL（47 用户规模） |
| 聚合原型 | 单条 CTE 约 3ms，11 个指标总量与现接口完全一致 |
| 同步调用量 | 按代码路径估算约 **717 次 GitHub REST 请求**，全串行 |
| 单日查询 | `2026-03-16` 库里有 8 个 commit，API 返回 **0** |
| PR Open | 2026-03 创建 107 个 PR，API 的 `prOpenCount` 只有 2（“仍 open”，不是“新增”） |
| Self-review | 502 条 `COMMENTED` 中 183 条（36%）是 PR 作者自己 |
| 数据新鲜度 | 页面无 last sync 记录；默认 Last 30 days 全 0 |
| 移动端 | 390px 宽页面横向溢出，Header 操作和仓库下拉被裁切 |

---

## 2. 系统现状

### 2.1 架构与数据流

```text
CronJob（每天 6:00，写死 days=30）
  └─ curl POST /api/sync
       └─ 遍历 active 仓库
            ├─ GET /commits（默认分支，since/until）
            ├─ GET /pulls（全历史分页，再按 createdAt 内存过滤）
            │    └─ 每个 PR：
            │         ├─ GET /pulls/{n}          （additions/deletions/merged_by）
            │         ├─ GET /pulls/{n}/reviews  （先删后插）
            │         └─ GET /pulls/{n}/commits  （PR 分支提交）
            └─ GET /issues（全历史分页，再内存过滤）
  └─ 写入 SQLite raw 表（逐行 SELECT + INSERT/UPDATE）

页面按钮 “Sync from GitHub”
  └─ POST /api/statistics/refresh（与 /api/sync 约 447 行重复逻辑）

页面加载
  └─ GET /api/statistics?repositoryId=&days=|startDate=&endDate=
       └─ rawDataManager.calculateStatistics：每个用户 5 条 SQL + JS 过滤
```

关键文件：

| 文件 | 职责 |
|---|---|
| `src/lib/github-service.ts` | GitHub REST 封装、分页、代理 |
| `src/app/api/sync/route.ts` | 全仓库同步 |
| `src/app/api/statistics/refresh/route.ts` | 单仓库同步（与上者重复） |
| `src/app/api/statistics/route.ts` | 区间统计聚合 |
| `src/storage/database/rawDataManager.ts` | 原始数据 upsert + 聚合 |
| `src/storage/database/statisticsManager.ts` | 未使用的 StatisticsManager |
| `src/storage/database/shared/schema.ts` | Drizzle schema |
| `src/app/page.tsx` | 单页看板（1,134 行） |
| `k8s/deploy.yaml` | Deployment + Ingress + CronJob |

### 2.2 数据规模（本地快照）

| 表 | 行数 |
|---|---:|
| repositories | 1 |
| users | 47 |
| commits | 192 |
| pull_requests | 237（merged 167 / closed 38 / open 32） |
| pull_request_reviews | 766（COMMENTED 502 / APPROVED 230 / DISMISSED 33 / CHANGES_REQUESTED 1） |
| issues | 13 |
| statistics | 0 |
| statistics_cache | 0 |

数据质量相关事实：

- `commits.pr_number` 全部为 `NULL`（当前库是启用 PR commit 采集之前的数据）。
- `pull_requests.merged_by_user_id` 全部为 `NULL`。
- 因此页面上的 `Valid Reviews = 0`、`Merges = 0` 是**数据未回填**，不代表代码一定算错；但代码确实存在回填与覆盖风险（见 3.1.7）。
- 192 个 commit 的 message 全部是 squash 风格（带 `(#n)`），无 merge commit。说明该仓库使用 squash merge，这放大了 commit 双计风险。

### 2.3 现有指标口径 vs 实现

| 指标 | 代码实际行为 | 页面/文档表述 | 主要问题 |
|---|---|---|---|
| Commits | 区间内所有 `commits` 行计数，含 PR 分支提交；`author=null` 直接跳过 | 按 `commitDate` 统计 | 双计风险；未关联作者丢失 |
| PR Open | `state='open'` 且 `createdAt` 在区间 | “周期内提出（createdAt）的 PR 数” | 实际是“现在仍 open”，不是“新增” |
| PR Merged | `state='merged'` 且 `mergedAt` 在区间 | 周期内合入 | 基本正确；同步窗口会漏掉窗口前创建、窗口内合入的 PR |
| PR Closed | `state='closed'` 且 `closedAt` 在区间 | 周期内关闭未合入 | 基本正确；同上 |
| Reviews | `COMMENTED` review 提交数 | COMMENTED 意见数 | 含 self-review/bot；未统计 inline comments |
| Valid Reviews | COMMENTED 且同 PR 有 `commitDate > submittedAt` 的 commit | 意见促成修改 | 依赖 `pr_number` 回填；force-push/amend 会误判 |
| Approvals | 每条 `APPROVED` 都计数 | 批准数 | 同一人/PR 重复批准会重复计数 |
| Merges | `merged_by_user_id` 在区间内计数 | 合入数 | 只做 merge 的用户不在活跃用户并集；null 会覆盖旧值 |
| Issues | `createdAt` 在区间 | Issue 数 | bot issue 未过滤 |
| Additions/Deletions | 已合入 PR 的增删行按作者汇总 | 代码量 | 含生成文件；不宜作为个人绩效主指标 |

### 2.4 同步成本

按当前数据估算：

| 项目 | 次数 |
|---|---:|
| PR 详情 `/pulls/{n}` | 237 |
| PR reviews `/pulls/{n}/reviews` | 237 |
| PR commits `/pulls/{n}/commits` | 237 |
| PR 列表分页（100/页） | 3 |
| commits 分页（100/页） | 2 |
| issues 分页 | 1 |
| **合计** | **约 717 次 REST 请求** |

特点：

- **全串行**，没有并发控制。
- 每次同步都会把 PR/issue **全历史分页**拉一遍，再在内存中按 `createdAt` 过滤；30 天窗口对列表接口没有减少任何请求。
- 前端手动同步设置 `AbortSignal.timeout(300000)`（5 分钟，`src/app/page.tsx:259`），大仓库必然超时。
- 没有 403/429 退避、没有 ETag/条件请求、没有断点续传。
- DB 写入约 2,000+ 条语句：PR 每行 SELECT + UPDATE/INSERT、review 每 PR 先删后逐条插、commit 每行 SELECT + INSERT；未用事务/批量。
- CronJob 写死 `{"days": 30}`（`k8s/deploy.yaml:180`），ConfigMap 的 `SYNC_DAYS` 未被读取。

### 2.5 前端现状

在 1440px / 1000px / 390px 三个宽度下实测：

- **1440px**：4 张 KPI 卡片正常；表格能放下全部列，但无排序、无搜索、无筛选、无排名、无合计行。
- **1000px**：表格右侧列（Valid Reviews 之后）被横向裁切，只能看到 Reviews 附近。
- **390px**：整页横向溢出；Header 的 “Add Repository” 和仓库下拉被裁切；卡片单列，但页面仍需横向滚动。
- **数据新鲜度**：默认 Last 30 days 全 0，没有任何“上次同步时间/数据覆盖范围/数据可能过期”的提示。
- **用户列表**：46 行按 Map 插入顺序排列，不是按贡献排序；bot 和 9 个没有 commit/PR 的用户（以 review/merge 为主）混在其中。
- **图表**：`recharts`、`src/components/ui/chart.tsx` 已安装但完全未使用。
- **下钻**：点击用户无任何明细；raw 表数据未被利用。
- **交互**：删除仓库用原生 `confirm()`（`src/app/page.tsx:313`）；切换仓库/时间范围无 URL 状态；无请求取消/竞态保护。
- **可访问性/一致性**：主题切换图标按钮无 `aria-label`；绿/红仅靠颜色；UI 英文 + Methodology 中文；`lang="zh-CN"`。
- **代码结构**：`src/app/page.tsx` 1,134 行，fetch、状态、表格、弹窗全部混在一起。

---

## 3. 统计方法问题清单

### 3.1 P0：会影响数字正确性

#### 3.1.1 日期边界按 UTC 0 点解析，且 end 不含当天

**现象**

- 单日 `2026-03-16`：库里有 8 个 commit，API 返回 0 个用户/0 个 commit。
- 区间 `2026-03-01 .. 2026-03-16`：API 返回 35 个 commit；库内实际为 43 个（3/16 的 8 个被排除）。

**根因**

- `src/app/api/statistics/route.ts:24-25` 和 `src/app/api/export/route.ts:25-26` 直接 `new Date("YYYY-MM-DD")`，按 UTC 零点解析。
- `endDate` 没有做“当日结束”处理，也没有使用“次日零点开区间”。
- 容器时区是 `Asia/Shanghai`（`k8s/deploy.yaml` ConfigMap），但日期边界按 UTC 计算，导致窗口整体偏移 8 小时；单日范围变成零宽度。

**建议**

- API 统一接收 `from` / `to`（`YYYY-MM-DD` 或 RFC3339），在服务端按仓库时区计算：

```text
[start, endExclusive) = [from 00:00:00 本地, to+1 00:00:00 本地)
```

- 前端不要再把日期字符串直接拼给 `new Date()`；服务端负责时区归一化。
- 所有聚合查询使用半开区间，避免 `BETWEEN` 的闭区间歧义。

**影响**：所有自定义区间/本月/本年的“最后一天”都会少算；单日查询恒为 0。

---

#### 3.1.2 PR 同步按 `createdAt` 过滤，统计却按 `mergedAt/closedAt` 归属

**现象**

- 2026-03 有 86 个 PR 合入，其中 7 个创建于 3 月之前；2 月 4/30，4 月 4/19。
- 每天滚动同步 30 天时，这些“窗口前创建、窗口内合入”的 PR 不会被写入；它们的 merge、code volume、review 也不会进入任何区间统计。
- 状态变化发生在窗口外时（open → merged），库内状态会一直停在 open。

**根因**

- `src/lib/github-service.ts:188-193` 先拉全量 PR，再按 `createdAt` 过滤。
- 同步窗口与统计归属使用了不同的时间字段。

**建议**

- 增量同步按 `updated_at` 拉取，提前停止 + 重叠窗口；每次额外刷新所有 open PR。
- 历史回填用 Search API：`repo:o/r is:pr is:merged merged:YYYY-MM-DD..YYYY-MM-DD`，按月切片（Search 最多 1,000 条）。
- 统计仍按事件日期归属，但保证“事件发生的 PR”一定在库内。

**影响**：月度/季度合入数、代码量、review 数系统性少算；PR 越长寿越明显。

---

#### 3.1.3 “PR Open”实际是“现在仍 open”

**现象**

- 2026-03 创建了 107 个 PR：2 个仍 open、86 个已合入、19 个已关闭。
- API 对 2026-03 返回 `prOpenCount = 2`、`prMergedCount = 89`、`prClosedCount = 22`。
- “周期内新增 107 个 PR”这个信息完全没有出现在表格里。

**根因**

- `rawDataManager.calculateStatistics` 中 `prOpenCount` 的条件是 `pr.state === "open" && eventInRange(pr.createdAt)`。
- 历史区间的 PR 早已不是 open，所以“新增”永远为 0（除非恰好还未关闭）。

**建议**

- 新增 `prOpenedCount`：`createdAt` 在区间内，不要求当前 state。
- `prOpenCount` 改名为 `prStillOpenCount` 或作为“当前快照”单独展示。
- 汇总卡片把“Opened / Merged / Closed”分开，不要用 `open + merged + closed` 混成一个“PRs”。

**影响**：历史区间的“PR 提出量”不可见；汇总数字语义混乱。

---

#### 3.1.4 commit 口径混合，squash 合并会双计

**现象/风险**

- 本仓库 192 个 commit 全部是 squash 风格（消息带 `(#n)`），没有 merge commit。
- 代码同时把默认分支 `/commits` 和每个 PR 的 `/pulls/{n}/commits` 写入同一张 `commits` 表，并全部计入 `commitCount`。
- squash merge 会生成新的 SHA，原 PR 分支的多个 commit 与落地 commit 无法按 SHA 去重；一旦启用 PR commit 采集，commit 数会被放大约 2–5 倍（取决于每个 PR 的提交数）。
- `commit.author` 为 null 的提交被 `continue` 跳过（`src/lib/github-service.ts:273`），未关联 GitHub 账号的贡献完全消失。

**建议**

- `commits` 只统计“落地到默认分支”的提交；PR 分支提交放到 `pr_commits` 表或加 `scope='pr'` 标记，仅用于“review 后是否有修改”和明细钻取。
- 默认排除 merge commit（可配置），按 `(repository_id, sha)` 去重。
- 未关联作者的 commit 保留为“未关联”行；建 `user_emails` 映射表，支持人工映射。
- 口径文档明确：commit 只算默认分支、只算已关联/可映射作者、排除 merge commit。

**影响**：commit 榜与代码量榜会被严重放大；未关联作者的贡献被静默丢弃。

---

#### 3.1.5 self-review 计入“Reviews”

**实测**

- 502 条 `COMMENTED` 中，183 条（36%）是 PR 作者自己提交的。
- 例子：UESTC-AHao 51 条 → 只有 3 条是评别人的；dante159753 23 → 1；wangwenxin0312 16 → 1。

**根因**

- `rawDataManager.ts:593` 只按 `state === "COMMENTED"` 计数，没有排除 `reviewer === PR author`。

**建议**

- 默认排除 self-review；拆成“Reviews given（给出）/ Reviews received（收到）”。
- 如果业务上需要保留“回复”，单独列为 `self_comments`，不进主榜。
- 方法页明确写出排除规则。

**影响**：Reviews 排行榜严重失真，越活跃的 PR 作者越容易被高估。

---

#### 3.1.6 Bot 混入排行榜

**实测**

- `Copilot`、`copilot-pull-request-reviewer[bot]` 两个账号；共 10 条 review。
- Bot 还可能是 PR 作者、issue 作者、merge 执行者。

**建议**

- 同步时记录 GitHub user 的 `type`（User/Bot/Organization），或至少按 login 规则（`[bot]` 后缀、已知 AI 账号）过滤。
- 统计层提供 `includeBots` 开关，默认关闭；界面显示“已隐藏 N 个 bot”。

**影响**：bot 会污染个人榜和团队汇总；AI reviewer 的 review/approval 会虚增 review 指标。

---

#### 3.1.7 只做 merge 的用户丢失；`merged_by` 可能被 null 覆盖

**代码问题**

- `rawDataManager.ts:384-433` 的活跃用户并集只包含 commits / PR 作者 / reviews / issues 作者，**不包含 `mergedByUserId`**。只做 merge 的维护者不会出现在结果里，`mergeCount` 永远不会输出。
- `rawDataManager.ts:128-144` 的 `upsertPullRequest` 把 `mergedByUserId: validated.mergedByUserId` 直接写入；详情请求失败、或旧数据没有该字段时，会把已记录的 merger 清空。
- 当前库 `merged_by_user_id` 全部为 NULL，页面 `Merges = 0`，与上述风险叠加。

**建议**

- 活跃用户并集加入 `merged_by_user_id`。
- 更新时只覆盖非空字段（或 `COALESCE`），不要用 `null` 覆盖历史值。
- 增加一次回填任务：对已存在的 merged PR 重新拉详情，补齐 `merged_by`。
- 过滤 bot merger；可选标记 self-merge。

**影响**：核心维护者的 merge 贡献不可见；一次失败的详情请求会永久丢失 merge 归属。

---

#### 3.1.8 review 状态重复；“有效意见”口径弱

**实测**

- 5 个 `(PR, reviewer)` 存在重复 `APPROVED`，共多出 5 次批准。
- 502 条 COMMENTED 中 490 条 review body 为空；这不代表没有意见（inline comments 是另一个接口），但说明当前只统计了“review 提交事件”，没有统计 inline comment。
- “Valid Reviews = review 后有 commit”无法识别 force-push/amend、无法区分“LGTM + 无关提交”，也无法识别“讨论后达成一致但没有新 commit”。

**建议**

- 存 `github_review_id` 唯一键，按 `(PR, reviewer)` 取最新状态；同一 reviewer 的多次 APPROVED 合并为一次。
- 采集 `/repos/{o}/{r}/pulls/comments?since=`（仓库级 inline review comments）或 GraphQL `reviewThreads`，把“review 提交数”和“inline comment 数”分开。
- “Valid Reviews”改名为“Review followed by change”，口径写成“thread resolved 或 review 后有新 commit”，并明确是启发式。
- 排除 self-review 与 bot。

**影响**：批准数、意见数会被重复计数；review 质量无法评估。

---

### 3.2 P1：数据完整性与可观测性

| 问题 | 现状 | 建议 |
|---|---|---|
| 没有同步状态 | 无 `last_synced_at` / `sync_runs`；页面 0 无法区分“没活动”和“没同步” | 加 `sync_runs` 表与仓库级 `last_synced_at`；页面显示覆盖区间/过期提示 |
| 两套同步逻辑 | `/api/sync` 213 行 + `/api/statistics/refresh` 234 行，行为已开始分叉 | 抽 `SyncService`，两个路由只做参数适配 |
| CronJob 忽略配置 | `SYNC_DAYS` 未读取，写死 30 天 | 读取环境变量；支持 `fullSync`/增量 |
| review 先删后插 | 每次同步 delete + insert；中断会丢数据，无法 upsert | 存 GitHub review id，批量 upsert |
| 无断点续传 | 全量同步失败只能重来 | 按仓库/资源类型存 cursor/checkpoint |
| schema 演进 | 运行时 `CREATE TABLE IF NOT EXISTS` + `ALTER TABLE` try/catch | 引入 Drizzle migration；启动时只做健康检查 |
| 死代码 | `statistics`/`statistics_cache` 表 0 行；`StatisticsManager` 未使用；`GitHubService.calculateStats` 未使用且会逐 issue 拉评论 | 确认无外部依赖后删除；保留 raw 表 |
| 无认证 | 所有页面/API 公开可访问；可添加/删除仓库、触发同步、导出数据 | 至少反向代理 Basic Auth/内网访问；API 增加 token |
| token 明文 | schema 注释写“加密后的 token”，实际明文存储 | AES-GCM + 环境密钥；密钥轮换方案 |

### 3.3 P2：性能与扩展性

| 问题 | 现状 | 建议 |
|---|---|---|
| 聚合 N+1 | 4 个用户并集 + 2 个共享查询 + 每用户 5 条；47 用户约 188 条 SQL | 6 条 GROUP BY/CTE；见第 6 节 |
| PR 列表全历史 | 每次分页全部 PR，再内存过滤 | `sort=updated` 提前停止 + 增量 |
| 逐行写库 | 每行 SELECT + INSERT/UPDATE，无事务 | 批量 upsert + 事务；WAL |
| 索引不足 | 缺 `(repository_id, merged_at)` 等 | 见 6.3 |
| 无并发 | 所有 GitHub 请求串行 | 3–5 并发 + 退避；或 GraphQL 批量 |

---

## 4. 建议的指标口径 v2

### 4.1 指标定义

| 指标 | 定义 | 归属 | 排除/备注 |
|---|---|---|---|
| Commits | 默认分支、`committerDate ∈ [from, to)`、按 SHA 去重 | commit 作者 | 默认排除 merge commit、bot；未关联作者单列 |
| PR Opened | `createdAt ∈ [from, to)` | PR 作者 | bot 可过滤 |
| PR Merged | `mergedAt ∈ [from, to)` | PR 作者 | 同时记录 merger |
| PR Closed | `closedAt ∈ [from, to)` 且未合入 | PR 作者 | 不含已合入 |
| PR Still Open | `state='open'`（快照） | PR 作者 | 不作为区间指标混入 |
| Reviews given | 非本人、非 bot 的 review 提交 | reviewer | 可只算实质 review |
| Inline comments | `/pulls/comments` 中 `createdAt ∈ [from, to)` | commenter | 与 review 提交分开 |
| Approvals | 按 `(PR, reviewer)` 最新状态为 APPROVED | reviewer | 排除 dismissed/被覆盖；排除 self |
| Review followed by change | review thread resolved 或 review 后有新 commit | reviewer | 启发式，文档标注 |
| Merges | `mergedBy ∈ [from, to)` | merger | 排除 bot；标记 self-merge |
| Issues Opened/Closed | `createdAt` / `closedAt ∈ [from, to)` | issue 作者 | bot 可过滤 |
| Issue comments | 仓库级 `/issues/comments?since=` | commenter | 需过滤 PR 评论 |
| Code volume | 已合入 PR 的 `additions/deletions` | PR 作者 | 标注“变更量”，可过滤生成文件 |
| Cycle time | `mergedAt - createdAt`（p50/p90） | PR | 只算已合入 |
| Time to first review | 首次 human review - PR ready 时间 | PR | 无 draft 时用 createdAt |
| PR size | additions + deletions 分桶（S/M/L/XL） | PR | 团队流程指标 |
| Stale PR | open 且 N 天无更新的 PR 数 | 仓库 | 快照 |
| Review coverage | 有 ≥1 human review 的 merged PR / merged PR | 仓库 | 团队指标 |

### 4.2 时间与归属规则

1. **半开区间**：所有查询用 `[from, toExclusive)`；UI 的“结束日期”包含当天。
2. **时区**：DB 存 Unix 秒/UTC；统计边界按仓库时区（默认 `Asia/Shanghai`）计算。
3. **事件时间**：PR Opened 用 `createdAt`，Merged 用 `mergedAt`，Closed 用 `closedAt`，Review 用 `submittedAt`，Commit 用 `committerDate`。
4. **作者 vs 合入者**：PR 作者与 merger 分开统计；不要用 merger 覆盖作者。
5. **未关联作者**：保留，不要丢；显示为“未关联邮箱/账号”，支持人工映射。
6. **Bot/self**：默认排除；提供开关和“已隐藏”提示。

### 4.3 建议新增的流程指标

成熟工程分析产品（LinearB、Swarmia、Jellyfish、DX、Waydev、Hatica）普遍围绕 PR 生命周期，而不是个人计数：

- **Cycle time**：coding → pickup → review → merge，分阶段 p50/p90。
- **Time to first human review**：PR ready → 第一次人类 review。
- **PR size / batch size**：越小越容易 review；用于团队流程改进。
- **Review coverage**：合入前是否有 ≥1 人类 review。
- **Rework/churn**：review 后被推翻/重写的比例（需要更强的事件数据）。
- **Stale PR / WIP**：长期未更新的 open PR。
- **Self-merge rate / approval-without-comment rate**：质量信号，不是个人惩罚指标。

### 4.4 使用原则（避免 Goodhart's Law）

- **排行榜叫“贡献活动量”，不叫“绩效”**；至少标注样本量、统计口径、排除项。
- **不要用 LOC/commit 数作为唯一或主排序**；它们容易被拆分提交、生成文件、squash/rebase 影响。
- **团队指标优先于个人指标**；个人指标用于发现异常/负载，不用于排名奖惩。
- **允许 opt-out / 数据修正**；Methodology 页与代码使用同一份指标注册表。
- GitHub 官方贡献图本身也只统计默认分支、已关联邮箱、非 fork 的提交；它不是“工作量”的完整度量。

---

## 5. 同步架构优化

### 5.1 GitHub API 事实核查

以下事实来自官方文档与实测（2026-12）：

| 事实 | 结论 | 来源 |
|---|---|---|
| REST 认证限流 | 5,000 请求/小时/用户；二级限制 REST 900 points/分钟、并发 ≤100 | [rate limits](https://docs.github.com/en/rest/using-the-rest-api/rate-limits-for-the-rest-api) |
| GraphQL 限流 | 5,000 points/小时；单查询 ≤500,000 nodes；`first/last` 1–100；成本 = 连接请求数/100 取整 | [GraphQL limits](https://docs.github.com/en/graphql/overview/rate-limits-and-node-limits-for-the-graphql-api) |
| Search 限流 | 30 请求/分钟；最多 1,000 条结果；`per_page` ≤100 | [search](https://docs.github.com/en/rest/search/search) |
| 条件请求 | `If-None-Match` 返回 304 **不计入** primary rate limit（需带 Authorization） | [best practices](https://docs.github.com/en/rest/using-the-rest-api/best-practices-for-using-the-rest-api) |
| PR 列表字段 | 不包含 `additions/deletions/changed_files/merged_by`；只有单 PR 详情/GraphQL 有 | [list pulls](https://docs.github.com/en/rest/pulls/pulls#list-pull-requests) |
| PR 列表过滤 | 支持 `state/head/base/sort/direction/per_page/page`，**无 since**；默认 `sort=created`；支持 `sort=updated` | 同上 |
| PR 列表提前停止 | `sort=updated&direction=desc` 实测按 `updated_at` 单调降序；offset 分页会漂移，需重叠窗口 + PR number 去重 | 实测 |
| commits | 默认只列默认分支；`since/until` 实测按 committer date；`per_page` 最大 100；不跳过 merge commit | [list commits](https://docs.github.com/en/rest/commits/commits#list-commits) |
| reviews | 只有按 PR 的 `/pulls/{n}/reviews`，无跨 PR reviews 端点；同一人可多次 review | [reviews](https://docs.github.com/en/rest/pulls/reviews#list-reviews-for-a-pull-request) |
| 仓库级 review comments | `GET /repos/{o}/{r}/pulls/comments?since=` 可用 | [review comments](https://docs.github.com/en/rest/pulls/comments#list-review-comments-in-a-repository) |
| 仓库级 issue comments | `GET /repos/{o}/{r}/issues/comments?since=` 可用（包含 PR 评论，需过滤） | [issue comments](https://docs.github.com/en/rest/issues/comments#list-issue-comments-for-a-repository) |
| issues | 支持 `since`（按 updated）、`sort=created/updated/comments`、`direction` | [list issues](https://docs.github.com/en/rest/issues/issues#list-repository-issues) |
| Search merged 窗口 | `repo:o/r is:pr is:merged merged:2026-01-01..2026-01-31` 可用；超过 1,000 需按月/周切片 | [search syntax](https://docs.github.com/en/search-github/searching-on-github/searching-issues-and-pull-requests) |
| 未关联作者 | commits 的 `author` 可为 null，但 `commit.author.email` 存在；无官方 email→user 反查 API | 实测 + 文档 |
| squash/rebase | squash 合并后原 commit SHA 丢失；rebase 生成新 SHA；PR commit 与默认分支 commit 不能相加 | [merge methods](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/configuring-pull-request-merges/about-merge-methods-on-github) |

### 5.2 目标同步流程

```text
1. 读取 repo 状态：lastSyncedAt、defaultBranch、重叠窗口 overlap=1–7d
2. Commits
   GET /commits?sha={defaultBranch}&since={lastSyncedAt-overlap}&until=now
   分页 upsert；按 (repo, sha) 去重；记录 onDefaultBranch=true
3. PRs（增量）
   GraphQL: repository.pullRequests(first:50, orderBy:{field:UPDATED_AT,direction:DESC})
   直到 updatedAt < lastSyncedAt-overlap 或没有下一页
   每个 PR 取：状态、additions/deletions、mergedBy、reviews、commits、mergedAt/closedAt
4. Open PR 补偿
   额外拉取 state=OPEN 的 PR（通常很少），保证未更新但状态异常的 PR 被修复
5. Issues
   GET /issues?state=all&since={lastSyncedAt-overlap}&sort=updated&direction=desc
6. 写库
   批量事务 upsert；review 按 github_review_id upsert；PR commits 写 pr_commits
7. 聚合
   重算受影响的 user_daily_metrics（如果启用）或直接按区间查 raw
8. 记录
   sync_runs：开始/结束/状态/计数/错误/rateLimit remaining；更新 repo.lastSyncedAt
```

### 5.3 全量回填

- 首次/重建：按时间分片（月/周）执行；每片可重入、可断点。
- 已合入 PR 的历史回填优先用 Search `is:merged merged:range`，避免按 `created` 翻页漏掉“老 PR 新合入”。
- 单次全量不要在前端 HTTP 请求里做；创建 job，后台执行，页面轮询进度。
- 回填与增量共用同一个 `SyncService`，只是参数不同（cursor/时间片）。

### 5.4 限流、重试与并发

- 读 `x-ratelimit-remaining` / `x-ratelimit-reset`；不要依赖精确剩余值。
- 403/429：
  - 有 `retry-after`：等待该秒数；
  - 无：至少等 1 分钟，再指数退避；
  - 主限流耗尽：等到 reset。
- 并发 3–5 足够；不要接近 100 并发和 900 points/分钟。
- 对稳定 URL 使用 ETag + `If-None-Match`；304 免费，特别适合每日重复拉取的 commits/issues/PR 列表。

### 5.5 GraphQL 查询草图

```graphql
query RepoPRs($owner: String!, $name: String!, $cursor: String) {
  repository(owner: $owner, name: $name) {
    pullRequests(first: 50, after: $cursor,
                 orderBy: { field: UPDATED_AT, direction: DESC }) {
      pageInfo { hasNextPage endCursor }
      nodes {
        number
        state
        createdAt
        mergedAt
        closedAt
        additions
        deletions
        changedFiles
        isDraft
        author { login avatarUrl }
        mergedBy { login avatarUrl }
        reviews(first: 100) {
          nodes { id state submittedAt body author { login } }
        }
        commits(first: 100) {
          nodes {
            commit {
              oid
              committedDate
              author { name email user { login } }
            }
          }
        }
      }
    }
  }
}
```

注意：

- `first` 上限 100；单查询 ≤500,000 nodes。
- 成本按唯一连接的请求数估算；务必在查询里带 `rateLimit { cost remaining resetAt }` 监控。
- reviews/commits 超过 100 条的 PR 需要二次分页；先按 `totalCount` 判断。
- 大 PR 的 `files` 不要默认取；代码量已由 `additions/deletions` 提供。

### 5.6 数据模型变更建议

| 表 | 变更 | 目的 |
|---|---|---|
| `repositories` | `last_synced_at`, `last_sync_status`, `default_branch`, `sync_error` | 数据新鲜度与状态 |
| `sync_runs` | 新表：repo、started/finished、status、stats、error、rateLimit | 可观测性/重试 |
| `users` | `github_id`, `type`（User/Bot）, `is_bot`, `email` | bot 过滤、身份 |
| `user_emails` | 新表：email → user_id、source | 未关联作者映射 |
| `commits` | `committed_at`, `author_date`, `on_default_branch`, `is_merge`, `pr_number` | 口径分离 |
| `pr_commits`（或 `commits.scope`） | PR 分支提交独立存放 | 避免 commit 双计；valid review 使用 |
| `pull_requests` | `github_id`, `review_comments`, `comments`, `changed_files`, `draft`, `first_review_at` | 详情/流程指标 |
| `pull_request_reviews` | `github_review_id` UNIQUE, `body_length` | upsert/去重/质量 |
| `issues` | `github_id`, `comments` | 详情/指标 |
| `user_daily_metrics`（可选） | date, repo, user, 各指标 | 大规模快速查询 |

迁移原则：

- 新增列优先，避免破坏现有数据；
- 为已有 merged PR 回填 `merged_by_user_id`；
- 为已有 PR commits 回填 `pr_number` 或迁移到 `pr_commits`；
- 先双写/回填，再切换统计口径，最后清理旧表。

---

## 6. 聚合与存储优化

### 6.1 当前实现

`rawDataManager.calculateStatistics`：

1. 4 个 `selectDistinct` 查活跃用户（commits/PRs/reviews/issues）。
2. 2 个共享查询（merges by user、PR commit dates）。
3. 对每个用户：
   - commit count（1 条 SQL）
   - 该用户全部 PR（1 条 SQL，日期在 JS 过滤）
   - 该用户区间内 reviews（1 条 SQL）
   - issue count（1 条 SQL）
   - mergeCount 从 Map 取
4. JS 过滤零活动用户。

47 用户时约 188 条 SQL；500 用户时约 2,500 条；且每用户 PR 查询会把该用户所有历史 PR 拉回 JS。

### 6.2 单条 CTE 聚合（已验证）

```sql
WITH activity AS (
  SELECT user_id FROM commits WHERE repository_id = :repo
  UNION SELECT user_id FROM pull_requests WHERE repository_id = :repo
  UNION SELECT user_id FROM pull_request_reviews WHERE repository_id = :repo
  UNION SELECT user_id FROM issues WHERE repository_id = :repo
  UNION SELECT merged_by_user_id FROM pull_requests
        WHERE repository_id = :repo AND merged_by_user_id IS NOT NULL
),
c AS (
  SELECT user_id, COUNT(*) n FROM commits
  WHERE repository_id = :repo AND commit_date >= :from AND commit_date < :to
  GROUP BY user_id
),
p AS (
  SELECT user_id,
    COUNT(*) FILTER (WHERE created_at >= :from AND created_at < :to) AS pr_opened,
    COUNT(*) FILTER (WHERE state = 'merged' AND merged_at >= :from AND merged_at < :to) AS pr_merged,
    COUNT(*) FILTER (WHERE state = 'closed' AND closed_at >= :from AND closed_at < :to) AS pr_closed,
    COALESCE(SUM(additions) FILTER (WHERE state = 'merged' AND merged_at >= :from AND merged_at < :to), 0) AS additions,
    COALESCE(SUM(deletions) FILTER (WHERE state = 'merged' AND merged_at >= :from AND merged_at < :to), 0) AS deletions
  FROM pull_requests WHERE repository_id = :repo GROUP BY user_id
),
r AS (
  SELECT rv.user_id,
    COUNT(*) FILTER (WHERE rv.state = 'COMMENTED' AND rv.user_id <> pr.user_id) AS reviews,
    COUNT(*) FILTER (WHERE rv.state = 'APPROVED'  AND rv.user_id <> pr.user_id) AS approvals
  FROM pull_request_reviews rv
  JOIN pull_requests pr
    ON pr.repository_id = rv.repository_id AND pr.pr_number = rv.pr_number
  WHERE rv.repository_id = :repo
    AND rv.submitted_at >= :from AND rv.submitted_at < :to
  GROUP BY rv.user_id
),
m AS (
  SELECT merged_by_user_id user_id, COUNT(*) n FROM pull_requests
  WHERE repository_id = :repo AND state = 'merged' AND merged_at >= :from AND merged_at < :to
    AND merged_by_user_id IS NOT NULL
  GROUP BY merged_by_user_id
),
i AS (
  SELECT user_id, COUNT(*) n FROM issues
  WHERE repository_id = :repo AND created_at >= :from AND created_at < :to
  GROUP BY user_id
)
SELECT u.github_login,
  COALESCE(c.n, 0) AS commits,
  COALESCE(p.pr_opened, 0) AS pr_opened,
  COALESCE(p.pr_merged, 0) AS pr_merged,
  COALESCE(p.pr_closed, 0) AS pr_closed,
  COALESCE(r.reviews, 0) AS reviews,
  COALESCE(r.approvals, 0) AS approvals,
  COALESCE(m.n, 0) AS merges,
  COALESCE(i.n, 0) AS issues,
  COALESCE(p.additions, 0) AS additions,
  COALESCE(p.deletions, 0) AS deletions
FROM activity a
JOIN users u ON u.id = a.user_id
LEFT JOIN c ON c.user_id = u.id
LEFT JOIN p ON p.user_id = u.id
LEFT JOIN r ON r.user_id = u.id
LEFT JOIN m ON m.user_id = u.id
LEFT JOIN i ON i.user_id = u.id;
```

说明：

- `pr_opened` 只要求 `created_at` 在区间内，不要求当前 `state`；这正是与现有实现的差异。
- 自 review 的排除通过 join `pull_requests` 比较 `rv.user_id <> pr.user_id` 实现；bot 过滤可在 `users` 侧加 `is_bot = 0`。
- `valid_reviews` 需要额外的 `EXISTS` 子查询（同 PR 的 PR commit 在 review 之后），建议单独一条 CTE。
- 实测 47 用户、11 个指标约 **3ms**，与现接口总量一致（commits 192 / PRs 237 / reviews 502 / approvals 230 / additions 84,912 / deletions 26,234）。

### 6.3 索引与 SQLite 配置

建议索引：

```sql
CREATE INDEX IF NOT EXISTS pr_repo_merged_at_idx
  ON pull_requests (repository_id, merged_at);
CREATE INDEX IF NOT EXISTS pr_repo_state_idx
  ON pull_requests (repository_id, state);
CREATE INDEX IF NOT EXISTS review_repo_user_time_idx
  ON pull_request_reviews (repository_id, user_id, submitted_at);
CREATE INDEX IF NOT EXISTS commit_repo_pr_date_idx
  ON commits (repository_id, pr_number, commit_date);
```

SQLite 配置：

- `PRAGMA journal_mode = WAL;`
- `PRAGMA synchronous = NORMAL;`
- `PRAGMA busy_timeout = 5000;`
- 同步写入使用事务/批量；避免与页面读并发时的 `SQLITE_BUSY`。

### 6.4 可选：日粒度事实表

当数据到几十万行/上千用户时：

```text
user_daily_metrics(
  date, repository_id, user_id,
  commits, pr_opened, pr_merged, pr_closed,
  reviews, approvals, merges, issues,
  additions, deletions, valid_reviews
)
```

- 同步后只重算受影响日期（`DELETE` + `INSERT ... SELECT`）。
- 区间查询 = 一条 `SUM ... WHERE date >= :from AND date < :to`。
- raw 表保留，用于用户下钻与审计。
- 这是 DevLake 的 raw → transform → metrics 分层思路；当前规模可以不急着上。

### 6.5 死代码与重复

- `statistics` / `statistics_cache`：0 行、无引用；确认后删除或明确保留用途。
- `StatisticsManager`：`src/storage/database/index.ts` 导出但无调用。
- `GitHubService.calculateStats`：`src/lib/github-service.ts:258` 起，无调用；内部会逐 issue 拉评论，若误用成本极高。
- `/api/sync` 与 `/api/statistics/refresh`：合并为一个 `SyncService`；路由只做参数校验和响应。
- `statisticsManager.getRepositoryStatisticsSummary` 的 `totalUsers` 是累加记录数而非去重用户数（死代码，顺便注意）。

---

## 7. 同类项目调研

### 7.1 开源/自托管

| 项目 | 数据源/架构 | 值得借鉴 | 不要照搬 |
|---|---|---|---|
| [Apache DevLake](https://github.com/apache/devlake) | GitHub/GitLab/Jira/Jenkins 等；MySQL/Postgres + ETL + Grafana | raw→transform→metrics 分层；PR cycle time、review depth、PR size、DORA 的指标目录化 | 把 per-dev LOC/commit 直接做排行榜 |
| [GrimoireLab](https://chaoss.github.io/grimoirelab/) | Perceval 采集 git/GitHub/Jira；Elasticsearch + Kibana；Sorting Hat | 跨源身份合并（多个邮箱/账号）；增量调度 | 小团队背 ELK/Kibana 运维成本 |
| [OpenDigger](https://github.com/X-lab2017/open-digger) | 月度预计算 JSON（OpenRank/Activity/Participants） | 预计算快照、查询便宜、可复现 | 不透明的影响力分数当个人绩效 |
| [OSS Insight](https://github.com/pingcap/ossinsight) | GitHub 事件级数据 + TiDB；Data Explorer/Rankings | 探索式分析体验、事件级明细 | 全量事件仓库（项目已转只读归档，成本教训明显） |
| [git-quick-stats](https://github.com/arzzen/git-quick-stats) | 本地 `git log` | 默认排除 merge commit；定义透明可审计 | 只有 git 视角，缺 PR/review 上下文 |
| [hercules](https://github.com/src-d/hercules) | Git DAG 分析 | burndown、code ownership、coupling 作为上下文 | line ownership 当生产力 |
| [lowlighter/metrics](https://github.com/lowlighter/metrics) / [github-readme-stats](https://github.com/anuraghazra/github-readme-stats) / [profile-summary-cards](https://github.com/vn7n24fzkq/github-profile-summary-cards) | GraphQL profile 卡片 | 插件化、强缓存、贡献日历可视化 | GitHub 贡献图 ≠ 团队真实工作量（默认分支/邮箱关联/隐私都会改口径） |
| [CHAOSS](https://chaoss.community/kb-metrics-and-metrics-models/) | 指标词汇表 | 直接复用指标命名与定义 | — |

### 7.2 商业工程分析

| 产品 | 核心指标/特点 |
|---|---|
| [LinearB](https://linearb.io/platform/) | cycle time 四阶段、pickup、review median/avg、stuck PR、DORA、AI-assisted PR；明确反对 LOC 排名 |
| [Swarmia](https://help.swarmia.com/features/metrics/key-metrics) | PRs merged、cycle time、time to first human review、batch size、human review rate、PRs in progress、DORA、investment balance |
| [Jellyfish](https://jellyfish.co/platform/) | allocations、investment/trade-offs、Life Cycle Explorer、DevEx surveys、benchmarks |
| [DX](https://getdx.com/platform/) | DXI、DevSat、DX Core 4、TrueThroughput、SDLC analytics；强调系统指标不能代表全部 |
| [Waydev](https://waydev.co/) | DORA/SPACE/DX、cycle time、review latency、rework、AI 指标；警告不要奖励 activity counts |
| [Hatica](https://www.hatica.io/) | DORA、cycle time、unreviewed PRs merged、PR size、maker time、meeting load、investment allocation |

### 7.3 三条可借的结论

1. **个人排行榜只能叫“活动量”**：排除 bot/self-review，标注样本量与口径，不要把 LOC/commit 当绩效。
2. **团队流程指标更有决策价值**：cycle time、time to first review、PR size、review coverage、stale PR。
3. **指标定义要产品化**：每个指标有公式、数据来源、时间口径；Methodology 页从同一份配置生成，避免代码/文档不一致（当前“PR Open”就是例子）。

---

## 8. 前端优化建议

### 8.1 现状问题

| 类别 | 具体问题 |
|---|---|
| 数据可信度 | 无 last sync、无覆盖区间、无 stale 提示；默认区间全 0 时无法判断原因 |
| 表格 | 无排序/搜索/筛选/排名/合计/列显隐；bot 与零活动用户混入；默认顺序是 Map 插入序 |
| 响应式 | 1000px 右侧列被裁；390px 整页横向溢出，Header/下拉被裁 |
| 可视化 | 无趋势图、热力图、Top N、PR 大小分布、review 覆盖率 |
| 下钻 | 点击用户无明细；raw 表数据未利用 |
| 交互 | 删除用 `confirm()`；同步是 5 分钟阻塞请求；无进度；切仓库/区间无 URL 状态；无请求取消 |
| 工程 | 1,134 行单文件；两个 `loadStatistics*` 重复；无数据层抽象；无 Skeleton |
| 可访问性 | 图标按钮无 `aria-label`；绿/红仅靠颜色；深色模式对比度未校验 |
| 一致性 | UI 英文 + Methodology 中文；`lang="zh-CN"`；方法页与实现不一致 |

### 8.2 目标信息架构

```text
┌ 顶栏：仓库 ▾ | 时间范围 ▾ | 同步状态（2h ago / stale）| Sync | Export ┐
├ 数据质量条：覆盖 from~to · 未关联作者 N · 缺失 merged_by N · bot 已隐藏 N ┤
├ KPI 行：Commits | PRs merged | PRs opened | Reviews given | Review coverage | Code change ┤
├ 趋势图：commits / merged PRs / reviews，按日/周切换                        ┤
├ 贡献热力图 | Top contributors 横向条形图                                  ┤
├ 工具栏：搜索用户 | 排序 | 包含 bot | 列显示                               ┤
├ 表格：# | 用户 | Commits | PR opened | PR merged | Reviews given |
│       Inline comments | Approvals | Merges | Issues | +/- | Valid%        ┤
├ 合计行                                                                   ┤
└ 点击用户 → 右侧 Drawer：PR/review/commit 明细 + GitHub 链接                ┘
```

### 8.3 组件拆分

| 组件 | 职责 |
|---|---|
| `AppHeader` | 标题、仓库选择、全局操作 |
| `TimeRangePicker` | 预设 + 自定义区间；URL 同步 |
| `DataFreshnessBar` | last sync、覆盖范围、stale/质量告警 |
| `KpiCards` | 指标值 + 环比 + tooltip 定义 |
| `TrendChart` | 按日/周的趋势；metric 切换 |
| `ContributionHeatmap` | 日历热力图 |
| `TopContributors` | Top N 横向条形图 |
| `UserTable` | 排序/搜索/列显隐/合计/行点击 |
| `UserDrawer` | 用户明细下钻 |
| `RepositoryGrid` | 仓库卡片、同步状态、token、单仓同步 |
| `MethodologyPanel` | 由 `metricRegistry` 生成 |
| hooks | `useRepositories`、`useStatistics`、`useSyncStatus` |

### 8.4 图表建议

- **趋势**：commits、merged PRs、reviews；按日/周聚合；支持同比/环比。
- **贡献热力图**：GitHub 风格；按日聚合；颜色用 `--chart-*`。
- **PR 大小分布**：S/M/L/XL 柱状图；帮助团队改流程。
- **Review 覆盖**：merged PR 中有人类 review 的比例。
- **Top N**：横向条形图，默认可切换 commits / PRs / reviews；标注“活动量非绩效”。
- 图表用 `next/dynamic` 懒加载；空数据/加载态用 Skeleton。

### 8.5 交互与可访问性

- 删除仓库改用 `AlertDialog`（项目已安装）。
- 同步改为异步 job：进度条/阶段文案（拉 PR → 拉 reviews → 写库 → 聚合）；失败可重试。
- 请求加 `AbortController` + 序号守卫，避免旧响应覆盖新结果。
- URL 保存 `repo`、`from`、`to`、`tab`、`sort`；刷新/分享保持状态。
- 图标按钮加 `aria-label`；同步状态用 `aria-live="polite"`；表格加 `<caption>`/scope。
- 绿/红用语义 token（`--positive`/`--negative`），同时用 +/- 符号，不只靠颜色。
- 移动端：表格改卡片列表，或只保留 4–5 个核心列；Header 折叠菜单。
- 统一语言：要么全中文（当前用户群），要么全英文；`lang` 与文案一致。

### 8.6 视觉细节

- 卡片/表格用现有 shadcn tokens；图表用 `--chart-1..5`。
- 新增 `--positive` / `--negative`（light/dark 两套），避免 `text-green-600` 在深色模式对比度不足。
- 排名用数字 + 奖牌/色块，但弱化“竞赛感”；默认按当前主指标排序。
- 表格 sticky header + sticky 第一列；加阴影/分隔线；列密度紧凑。
- 空态区分“没同步 / 区间无活动 / 筛选后为空”，并给 CTA。
- Avatar 用 `next/image` 或至少固定尺寸/懒加载；失败时 fallback 首字母。

---

## 9. 实施路线图

### P0：口径修复（1–2 天）

| 任务 | 交付物 | 验收 |
|---|---|---|
| 日期/时区半开区间 | API 收 `from/to`，服务端按仓库时区归一化 | 单日 `2026-03-16` 返回 8 个 commit；`03-01..03-16` 返回 43 |
| PR 增量同步 | 按 `updated_at` + open 刷新 + 重叠窗口 | 窗口前创建、窗口内合入的 PR 出现在统计中 |
| PR Opened | 新增 `prOpenedCount`；UI 区分 Opened/Merged/Closed | 2026-03 显示 opened 107（当前数据） |
| commit 口径 | 默认分支独立计数；PR commit 单独表/标记 | squash 仓库 commit 数不被 PR commit 放大 |
| self-review/bot | 默认排除；开关；UI 提示 | UESTC-AHao reviews 从 51 变 3；bot 行消失 |
| merged_by | merger 并入活跃用户；非空覆盖；回填 | `Merges` 不再全 0；merger-only 用户出现 |
| review 去重 | 存 review id；按 (PR, reviewer) 最新状态 | 重复 APPROVED 不再重复计数 |
| 新鲜度 | `last_synced_at` + stale banner；统一同步路由 | 页面显示“上次同步/覆盖区间”；数据过期有提示 |

### P1：同步与性能（2–4 天）

| 任务 | 交付物 |
|---|---|
| GraphQL 批量 | PR 详情 + reviews + PR commits 一页 50–100 个 |
| ETag + 退避 | 304 免费；403/429 按 retry-after/指数退避 |
| 异步 job | `POST /api/sync` 返回 jobId；`GET /api/sync/status`；页面进度 |
| 批量写库 | 事务 + 批量 upsert；WAL + busy_timeout + 索引 |
| CTE 聚合 | 6 条 GROUP BY/CTE 替代每用户 N+1 |
| review upsert | `github_review_id` 唯一键；去掉 delete+insert |
| 清理死代码 | 删除/停用 `statistics`、`statistics_cache`、`StatisticsManager`、`calculateStats` |
| 安全 | 认证（至少反代 Basic Auth/内网）；token 加密 |

### P2：前端改版（3–5 天）

| 任务 | 交付物 |
|---|---|
| 第一屏 | 数据质量条、KPI 环比、趋势图 |
| 表格 | 排序/搜索/筛选/列显隐/合计/排名 |
| 下钻 | 用户 Drawer（PR/review/commit 明细 + GitHub 链接） |
| 图表 | 热力图、Top N、PR 大小分布、review coverage |
| 响应式 | 390px 无横向溢出；移动端卡片/精简列 |
| 工程 | 拆组件/hooks、数据层、URL 状态、Skeleton、请求取消 |
| 可访问性 | aria-label、aria-live、语义色、AlertDialog、深色模式校验 |

### P3：指标增强（按需）

- Cycle time、time to first review、review coverage、stale PR、PR size 分桶。
- Issue comments、inline review comments。
- 邮箱映射/co-author 归属。
- 有 CI/部署数据再接 DORA；没有部署数据不要硬造。

---

## 10. 验收用例

### 10.1 统计正确性

- [ ] 单日 `2026-03-16` 返回 8 个 commit（当前库）。
- [ ] `2026-03-01 .. 2026-03-16` 返回 43 个 commit（含 3/16）。
- [ ] 2026-03 的 PR opened = 107、merged = 89、closed = 22（按当前数据/事件日期口径复核；三者是不同事件口径，不是同一批 PR 的拆分）。
- [ ] 窗口前创建、窗口内合入的 PR 出现在 merged 统计中（可用 2026-02/03 的 7 条案例验证）。
- [ ] self-review 默认排除：UESTC-AHao 的 reviews 从 51 → 3（当前数据）。
- [ ] bot 默认排除：`Copilot` / `copilot-pull-request-reviewer[bot]` 不出现。
- [ ] squash 仓库 commits 只算默认分支落地提交，不因 PR commits 翻倍。
- [ ] 同一 reviewer/PR 的重复 APPROVED 只算一次。
- [ ] 未关联作者的 commit 不消失，显示为“未关联”并可映射。

### 10.2 同步与性能

- [ ] 连续同步两次，数据量/统计结果不变（幂等）。
- [ ] 304 响应不减少 `x-ratelimit-remaining`。
- [ ] 403/429 能按 `retry-after`/退避恢复，不中断整个 job。
- [ ] 同步中断后能从 checkpoint 继续，不重复拉全量。
- [ ] 统计接口 SQL 数量从 O(users) 降到常数级；47 用户/500 用户时延可接受。
- [ ] 同步 job 有阶段/计数/错误/限流余量记录。

### 10.3 前端

- [ ] 390px 宽无横向页面滚动；表格可读或变卡片。
- [ ] 1000px 宽表格不裁切关键列；可横向滚动且有提示。
- [ ] 表格可按任意指标排序，合计行正确。
- [ ] 搜索用户、过滤 bot、列显隐可用。
- [ ] 数据过期有明显的 stale 提示，且能一键同步。
- [ ] 点击用户打开明细 Drawer，链接到 GitHub。
- [ ] 快速切换仓库/区间不会出现旧响应覆盖新结果。
- [ ] 删除仓库使用 AlertDialog；图标按钮有 aria-label。
- [ ] Methodology 与代码口径一致（由同一份配置生成）。

---

## 11. 风险与待决策事项

### 风险

1. **Schema 变更**：新增列/表需要迁移；`commits` 拆分可能影响历史数据，建议先双写/回填再切换。
2. **全量回填时间**：受 GitHub 限流影响，可能需要数小时；必须后台 job + 断点续传，不能放在前端请求里。
3. **数据丢失风险**：当前 review 先删后插；改造前先备份 SQLite 文件。
4. **安全**：当前无认证、token 明文；如果看板会暴露到公网，这是高风险项，应优先处理。
5. **指标被 gaming**：任何个人排行榜都可能诱导拆分提交/刷 review；需要口径说明、bot/self 过滤、团队指标配合。
6. **时区/夏令时**：当前仓库在中国时区；如果未来多时区，需要仓库级时区配置。

### 待决策

- 是否保留 **LOC/代码量** 作为个人指标？建议保留但弱化，不作为主排序。
- 是否默认隐藏 **bot**？建议默认隐藏，提供开关。
- 是否需要 **多仓库聚合/对比**？当前只能单仓；如果团队跨仓协作，建议加“全部仓库”视图。
- 是否需要 **DORA**？GitHub 数据只能覆盖 lead time 的一部分；没有部署/CI 数据不建议硬造。
- **认证方式**：反向代理 Basic Auth vs 应用内登录/API key；取决于部署环境。
- **语言**：UI 英文 + 方法页中文目前不一致；建议统一为中文或加 i18n。
- **是否删除死表/死代码**：`statistics`、`statistics_cache`、`StatisticsManager` 当前无引用；需确认没有外部脚本依赖。

---

## 12. 附录

### 附录 A：关键代码位置

| 文件:行 | 问题 |
|---|---|
| `src/app/api/statistics/route.ts:24-25` | `new Date("YYYY-MM-DD")` UTC 解析，end 不含当天 |
| `src/app/api/export/route.ts:25-26` | 同样的日期解析 |
| `src/lib/github-service.ts:188-193` | PR 按 createdAt 内存过滤 |
| `src/lib/github-service.ts:273` | `author=null` 直接跳过 commit |
| `src/lib/github-service.ts:258` | 未使用的 `calculateStats`（逐 issue 拉评论） |
| `src/storage/database/rawDataManager.ts:384-433` | 活跃用户并集不含 merger |
| `src/storage/database/rawDataManager.ts:128-144` | PR upsert 用 null 覆盖 mergedByUserId |
| `src/storage/database/rawDataManager.ts:593` | Reviews 只按 COMMENTED 计数，未排除 self/bot |
| `src/storage/database/rawDataManager.ts:490-648` | 每用户 N+1 聚合 |
| `src/app/api/sync/route.ts` / `src/app/api/statistics/refresh/route.ts` | 447 行重复同步逻辑 |
| `k8s/deploy.yaml:180` | CronJob 写死 `{"days":30}` |
| `src/app/page.tsx:259` | 手动同步 5 分钟超时 |
| `src/app/page.tsx:313` | 原生 `confirm()` 删除 |
| `src/app/page.tsx:799` | 表格无排序/筛选/合计 |
| `src/storage/database/shared/schema.ts:22` | 注释称 token 加密，实际明文 |

### 附录 B：外部参考

- GitHub REST rate limits: <https://docs.github.com/en/rest/using-the-rest-api/rate-limits-for-the-rest-api>
- Conditional requests: <https://docs.github.com/en/rest/using-the-rest-api/best-practices-for-using-the-rest-api>
- List pull requests: <https://docs.github.com/en/rest/pulls/pulls#list-pull-requests>
- List commits: <https://docs.github.com/en/rest/commits/commits#list-commits>
- List issues: <https://docs.github.com/en/rest/issues/issues#list-repository-issues>
- Review comments: <https://docs.github.com/en/rest/pulls/comments#list-review-comments-in-a-repository>
- Issue comments: <https://docs.github.com/en/rest/issues/comments#list-issue-comments-for-a-repository>
- Search syntax: <https://docs.github.com/en/search-github/searching-on-github/searching-issues-and-pull-requests>
- GraphQL limits: <https://docs.github.com/en/graphql/overview/rate-limits-and-node-limits-for-the-graphql-api>
- Merge methods: <https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/configuring-pull-request-merges/about-merge-methods-on-github>
- GitHub contribution reference: <https://docs.github.com/en/account-and-profile/reference/profile-contributions-reference>
- Apache DevLake: <https://github.com/apache/devlake>
- GrimoireLab: <https://chaoss.github.io/grimoirelab/>
- OpenDigger: <https://github.com/X-lab2017/open-digger>
- OSS Insight: <https://github.com/pingcap/ossinsight>
- git-quick-stats: <https://github.com/arzzen/git-quick-stats>
- hercules: <https://github.com/src-d/hercules>
- lowlighter/metrics: <https://github.com/lowlighter/metrics>
- github-readme-stats: <https://github.com/anuraghazra/github-readme-stats>
- profile-summary-cards: <https://github.com/vn7n24fzkq/github-profile-summary-cards>
- CHAOSS metrics: <https://chaoss.community/kb-metrics-and-metrics-models/>

### 附录 C：复现实验

本地启动：

```bash
cd frontend-sqlite
npm run dev
```

单日边界：

```bash
curl "http://localhost:3001/api/statistics?repositoryId=<id>&startDate=2026-03-16&endDate=2026-03-16"
# 期望（修复后）：8 个 commit；当前：0
```

对比 SQL：

```sql
-- 当前库 2026-03-16 的 commit 数
SELECT COUNT(*) FROM commits
WHERE date(commit_date, 'unixepoch') = '2026-03-16';
-- => 8
```

自 review 统计：

```sql
SELECT
  SUM(CASE WHEN rv.state = 'COMMENTED' THEN 1 ELSE 0 END) AS all_comments,
  SUM(CASE WHEN rv.state = 'COMMENTED' AND p.user_id <> rv.user_id THEN 1 ELSE 0 END) AS non_self_comments
FROM pull_request_reviews rv
LEFT JOIN pull_requests p
  ON p.repository_id = rv.repository_id AND p.pr_number = rv.pr_number;
-- 当前：all 502 / non-self 319
```

---

**文档结束。** 本报告只做分析与建议，未修改业务代码。建议从 P0 开始，先修口径与数据新鲜度，再做同步改造和前端可视化。
