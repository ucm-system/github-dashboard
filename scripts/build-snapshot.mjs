/**
 * 生成 GitHub Pages 用的静态数据快照。
 *
 * GitHub Pages 是纯静态托管，没有服务端运行时，secret 只在 Actions 里可用。
 * 所以这里在 CI 里跑：读取 secret 里的只读 token → 全量同步到临时 SQLite →
 * 用应用自己的聚合逻辑算出指标 → 写出 site/data.json，由静态页面读取。
 *
 * token 只出现在 Actions 的环境变量里，不会写进 data.json，也不会进入产物。
 *
 * 环境变量：
 *   UCM_READ_TOKEN   必填，只读 GitHub token
 *   DB_PATH          临时数据库路径（CI 里指向 runner.temp）
 *   SNAPSHOT_OWNER   默认 ModelEngine-Group
 *   SNAPSHOT_REPO    默认 unified-cache-management
 *   SNAPSHOT_RANGE   统计区间天数，0 = 全部时间（默认）
 *   SNAPSHOT_OUT     输出目录，默认 site
 *
 * 用法：node --import ./scripts/register-alias.mjs scripts/build-snapshot.mjs
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { register } from "node:module";

register("./alias-hooks.mjs", import.meta.url);

const major = Number(process.versions.node.split(".")[0]);
if (major < 22) {
  throw new Error(`需要 Node 22.18+（当前 ${process.versions.node}），用于直接运行 TypeScript`);
}

const owner = process.env.SNAPSHOT_OWNER || "ModelEngine-Group";
const name = process.env.SNAPSHOT_REPO || "unified-cache-management";
const token = process.env.UCM_READ_TOKEN;
const outDir = process.env.SNAPSHOT_OUT || "site";
const rangeDays = Number(process.env.SNAPSHOT_RANGE ?? 0);

if (!token) {
  throw new Error("UCM_READ_TOKEN 未配置：请把它加到仓库的 Actions secret");
}

const { getClient } = await import("../src/storage/database/db.ts");
const { syncRepository } = await import("../src/lib/sync/sync-service.ts");
const { aggregateRepositoryStats } = await import("../src/storage/database/statistics.ts");

const client = await getClient();
const url = `https://github.com/${owner}/${name}`;

const repoRs = await client.execute({
  sql: `INSERT INTO repositories (id, name, owner, url, github_token, is_active, created_at, updated_at)
        VALUES (lower(hex(randomblob(16))), ?, ?, ?, ?, 1, strftime('%s','now'), strftime('%s','now'))
        ON CONFLICT(url) DO UPDATE SET
          github_token = excluded.github_token,
          is_active = 1,
          updated_at = excluded.updated_at
        RETURNING id`,
  args: [name, owner, url, token],
});
const repositoryId = String(repoRs.rows[0].id);

console.log(`[snapshot] 同步 ${owner}/${name} …`);
const sync = await syncRepository(repositoryId, { mode: "full" });
console.log(
  `[snapshot] 同步完成：${sync.counts.commits} commits / ${sync.counts.pullRequests} PR / ` +
    `${sync.counts.reviews} reviews，请求 ${sync.requests} 次`
);

const stats = await aggregateRepositoryStats(
  repositoryId,
  { days: rangeDays },
  { withTrends: true, withPrevious: true }
);

const payload = {
  generatedAt: new Date().toISOString(),
  repository: { owner, name, url },
  range: { from: stats.meta.from, to: stats.meta.to, timezone: stats.meta.timezone },
  sync: {
    counts: sync.counts,
    requests: sync.requests,
    durationSeconds: Math.round(sync.durationSeconds),
  },
  ...stats,
};

mkdirSync(outDir, { recursive: true });
const file = join(outDir, "data.json");
writeFileSync(file, JSON.stringify(payload));
console.log(`[snapshot] 已写入 ${file}（${stats.users.length} 位贡献者）`);
