import type { Client } from "@libsql/client";
import { encryptToken, isEncryptedToken } from "@/lib/crypto";

/**
 * 版本化迁移。
 *
 * 之前的做法是运行时 `CREATE TABLE IF NOT EXISTS` + try/catch 的 `ALTER TABLE`，
 * 既没有版本记录，也无法知道某个库到底处于哪个状态。这里改成按版本顺序执行，
 * 用 SQLite 自带的 `PRAGMA user_version` 记录已应用的版本：
 *
 * - 版本 1：原有表结构（对已存在的库是幂等的 no-op）。
 * - 版本 2：口径 v2 需要的增量列、新表与索引。
 * - 版本 3：删除 0 行且无引用的死表。
 *
 * 所有语句都写成可重复执行的形式，新增列只做 ADD COLUMN，不改旧列，
 * 因此回滚只需要还原数据库文件备份。
 */
export interface Migration {
  version: number;
  name: string;
  statements: string[];
  /** 需要读数据再回写的数据迁移（DDL 表达不了的） */
  run?: (client: Client) => Promise<void>;
}

const BASELINE_STATEMENTS: string[] = [
  `CREATE TABLE IF NOT EXISTS repositories (
    id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
    name TEXT NOT NULL,
    owner TEXT NOT NULL,
    url TEXT NOT NULL UNIQUE,
    github_token TEXT NOT NULL,
    is_active INTEGER DEFAULT 1 NOT NULL,
    created_at INTEGER DEFAULT (strftime('%s', 'now')) NOT NULL,
    updated_at INTEGER
  )`,
  `CREATE INDEX IF NOT EXISTS repositories_owner_name_idx ON repositories (owner, name)`,

  `CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
    github_login TEXT NOT NULL UNIQUE,
    github_display_name TEXT,
    real_name TEXT,
    avatar_url TEXT,
    created_at INTEGER DEFAULT (strftime('%s', 'now')) NOT NULL,
    updated_at INTEGER
  )`,
  `CREATE INDEX IF NOT EXISTS users_github_login_idx ON users (github_login)`,

  `CREATE TABLE IF NOT EXISTS commits (
    id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
    repository_id TEXT NOT NULL REFERENCES repositories(id) ON DELETE CASCADE,
    user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
    sha TEXT NOT NULL,
    message TEXT,
    author_name TEXT,
    author_email TEXT,
    commit_date INTEGER NOT NULL,
    pr_number INTEGER,
    created_at INTEGER DEFAULT (strftime('%s', 'now')) NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS commits_repository_date_idx ON commits (repository_id, commit_date)`,
  `CREATE INDEX IF NOT EXISTS commits_user_idx ON commits (user_id)`,
  `CREATE UNIQUE INDEX IF NOT EXISTS commits_repository_sha_unique ON commits (repository_id, sha)`,
  `CREATE INDEX IF NOT EXISTS commits_repository_pr_idx ON commits (repository_id, pr_number)`,

  `CREATE TABLE IF NOT EXISTS pull_requests (
    id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
    repository_id TEXT NOT NULL REFERENCES repositories(id) ON DELETE CASCADE,
    user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
    pr_number INTEGER NOT NULL,
    state TEXT NOT NULL,
    title TEXT,
    additions INTEGER DEFAULT 0 NOT NULL,
    deletions INTEGER DEFAULT 0 NOT NULL,
    created_at INTEGER NOT NULL,
    merged_at INTEGER,
    merged_by_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
    closed_at INTEGER,
    updated_at INTEGER DEFAULT (strftime('%s', 'now'))
  )`,
  `CREATE INDEX IF NOT EXISTS pull_requests_repository_date_idx ON pull_requests (repository_id, created_at)`,
  `CREATE INDEX IF NOT EXISTS pull_requests_user_idx ON pull_requests (user_id)`,
  `CREATE INDEX IF NOT EXISTS pull_requests_state_idx ON pull_requests (state)`,
  `CREATE UNIQUE INDEX IF NOT EXISTS pull_requests_repository_pr_number_unique ON pull_requests (repository_id, pr_number)`,
  `CREATE INDEX IF NOT EXISTS pull_requests_merged_by_user_idx ON pull_requests (repository_id, merged_by_user_id)`,

  `CREATE TABLE IF NOT EXISTS pull_request_reviews (
    id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
    repository_id TEXT NOT NULL REFERENCES repositories(id) ON DELETE CASCADE,
    user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
    pr_number INTEGER NOT NULL,
    state TEXT NOT NULL,
    body TEXT,
    submitted_at INTEGER NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS pull_request_reviews_repository_date_idx ON pull_request_reviews (repository_id, submitted_at)`,
  `CREATE INDEX IF NOT EXISTS pull_request_reviews_user_idx ON pull_request_reviews (user_id)`,
  `CREATE INDEX IF NOT EXISTS pull_request_reviews_pr_idx ON pull_request_reviews (pr_number)`,

  `CREATE TABLE IF NOT EXISTS issues (
    id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
    repository_id TEXT NOT NULL REFERENCES repositories(id) ON DELETE CASCADE,
    user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
    issue_number INTEGER NOT NULL,
    state TEXT NOT NULL,
    title TEXT,
    created_at INTEGER NOT NULL,
    closed_at INTEGER,
    updated_at INTEGER DEFAULT (strftime('%s', 'now'))
  )`,
  `CREATE INDEX IF NOT EXISTS issues_repository_date_idx ON issues (repository_id, created_at)`,
  `CREATE INDEX IF NOT EXISTS issues_user_idx ON issues (user_id)`,
  `CREATE INDEX IF NOT EXISTS issues_state_idx ON issues (state)`,
  `CREATE UNIQUE INDEX IF NOT EXISTS issues_repository_issue_number_unique ON issues (repository_id, issue_number)`,
];

// 口径 v2 需要的增量列。SQLite 没有 "ADD COLUMN IF NOT EXISTS"，
// 但迁移按版本只执行一次，所以直接 ADD 是安全的。
const V2_STATEMENTS: string[] = [
  // —— repositories：数据新鲜度与同步游标 ——
  `ALTER TABLE repositories ADD COLUMN last_synced_at INTEGER`,
  `ALTER TABLE repositories ADD COLUMN last_sync_status TEXT`,
  `ALTER TABLE repositories ADD COLUMN last_sync_error TEXT`,
  `ALTER TABLE repositories ADD COLUMN default_branch TEXT`,
  `ALTER TABLE repositories ADD COLUMN pr_cursor INTEGER`,
  `ALTER TABLE repositories ADD COLUMN timezone TEXT`,

  // —— users：bot 识别 ——
  `ALTER TABLE users ADD COLUMN github_id INTEGER`,
  `ALTER TABLE users ADD COLUMN type TEXT`,
  `ALTER TABLE users ADD COLUMN is_bot INTEGER DEFAULT 0 NOT NULL`,

  // —— commits：只存数据，不改现有 commit 口径 ——
  `ALTER TABLE commits ADD COLUMN on_default_branch INTEGER`,
  `ALTER TABLE commits ADD COLUMN is_merge INTEGER`,
  `ALTER TABLE commits ADD COLUMN author_date INTEGER`,

  // —— pull_requests：流程指标需要的字段 ——
  `ALTER TABLE pull_requests ADD COLUMN changed_files INTEGER`,
  `ALTER TABLE pull_requests ADD COLUMN is_draft INTEGER`,
  `ALTER TABLE pull_requests ADD COLUMN first_human_review_at INTEGER`,

  // —— pull_request_reviews：按 GitHub review id upsert，去掉先删后插 ——
  `ALTER TABLE pull_request_reviews ADD COLUMN github_review_id INTEGER`,
  `ALTER TABLE pull_request_reviews ADD COLUMN body_length INTEGER`,

  // —— sync_runs：同步可观测性 ——
  `CREATE TABLE IF NOT EXISTS sync_runs (
    id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
    repository_id TEXT NOT NULL REFERENCES repositories(id) ON DELETE CASCADE,
    mode TEXT NOT NULL,
    status TEXT NOT NULL,
    started_at INTEGER NOT NULL,
    finished_at INTEGER,
    phase TEXT,
    counts TEXT,
    error TEXT,
    rate_limit TEXT
  )`,
  `CREATE INDEX IF NOT EXISTS sync_runs_repository_started_idx ON sync_runs (repository_id, started_at)`,

  // —— inline review comments（仓库级 /pulls/comments） ——
  `CREATE TABLE IF NOT EXISTS review_comments (
    id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
    repository_id TEXT NOT NULL REFERENCES repositories(id) ON DELETE CASCADE,
    pr_number INTEGER NOT NULL,
    user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
    github_comment_id INTEGER NOT NULL,
    created_at INTEGER NOT NULL,
    body_length INTEGER
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS review_comments_repo_comment_unique ON review_comments (repository_id, github_comment_id)`,
  `CREATE INDEX IF NOT EXISTS review_comments_repo_created_idx ON review_comments (repository_id, created_at)`,
  `CREATE INDEX IF NOT EXISTS review_comments_repo_user_idx ON review_comments (repository_id, user_id)`,

  // —— issue comments（仓库级 /issues/comments，含 PR 评论） ——
  `CREATE TABLE IF NOT EXISTS issue_comments (
    id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
    repository_id TEXT NOT NULL REFERENCES repositories(id) ON DELETE CASCADE,
    issue_number INTEGER NOT NULL,
    user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
    github_comment_id INTEGER NOT NULL,
    created_at INTEGER NOT NULL,
    is_pr_comment INTEGER DEFAULT 0 NOT NULL,
    body_length INTEGER
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS issue_comments_repo_comment_unique ON issue_comments (repository_id, github_comment_id)`,
  `CREATE INDEX IF NOT EXISTS issue_comments_repo_created_idx ON issue_comments (repository_id, created_at)`,
  `CREATE INDEX IF NOT EXISTS issue_comments_repo_user_idx ON issue_comments (repository_id, user_id)`,

  // —— 聚合用到的索引 ——
  `CREATE INDEX IF NOT EXISTS pull_requests_repository_merged_at_idx ON pull_requests (repository_id, merged_at)`,
  `CREATE INDEX IF NOT EXISTS pull_requests_repository_state_idx ON pull_requests (repository_id, state)`,
  `CREATE INDEX IF NOT EXISTS pull_request_reviews_repo_user_time_idx ON pull_request_reviews (repository_id, user_id, submitted_at)`,
  `CREATE INDEX IF NOT EXISTS pull_request_reviews_repo_pr_idx ON pull_request_reviews (repository_id, pr_number)`,
  `CREATE INDEX IF NOT EXISTS commits_repository_pr_date_idx ON commits (repository_id, pr_number, commit_date)`,
  // github_review_id 在回填前全是 NULL，SQLite 唯一索引允许多个 NULL，不会阻塞迁移。
  `CREATE UNIQUE INDEX IF NOT EXISTS pull_request_reviews_repo_review_id_unique ON pull_request_reviews (repository_id, github_review_id)`,
];

const V3_STATEMENTS: string[] = [
  // statistics / statistics_cache 从未被读写（0 行），StatisticsManager 也已删除。
  `DROP TABLE IF EXISTS statistics`,
  `DROP TABLE IF EXISTS statistics_cache`,
];

const V4_STATEMENTS: string[] = [
  // 已有数据里没有 GitHub 的 user type，只能按 login 规则先把已知 bot 标出来；
  // 之后的同步会用 API 返回的 type 覆盖（见 src/lib/sync/sync-service.ts）。
  `UPDATE users SET is_bot = 1, type = COALESCE(type, 'Bot')
   WHERE github_login LIKE '%[bot]'
      OR lower(github_login) IN (
        'copilot', 'dependabot', 'github-actions', 'renovate', 'codecov',
        'sonarcloud', 'snyk-bot', 'netlify', 'vercel', 'imgbot', 'allcontributors'
      )`,
];

const V5_STATEMENTS: string[] = [
  // 条件请求缓存：ETag + 响应体。304 不计入 GitHub 主限流，
  // 每天重复拉取的 commits / issues / comments 列表可以免费命中。
  `CREATE TABLE IF NOT EXISTS http_cache (
    url TEXT PRIMARY KEY,
    etag TEXT NOT NULL,
    body TEXT NOT NULL,
    updated_at INTEGER NOT NULL
  )`,
];

/**
 * 把明文存储的仓库 token 改写成密文（幂等）。
 * 未配置 TOKEN_ENCRYPTION_KEY 时是 no-op。
 */
async function encryptPlaintextTokens(client: Client): Promise<void> {
  const rs = await client.execute("SELECT id, github_token FROM repositories");
  for (const row of rs.rows) {
    const token = String(row.github_token ?? "");
    if (!token || isEncryptedToken(token)) continue;
    const encrypted = encryptToken(token);
    if (encrypted === token) continue; // 没有密钥，保持明文
    await client.execute({
      sql: "UPDATE repositories SET github_token = ? WHERE id = ?",
      args: [encrypted, String(row.id)],
    });
  }
}

export const MIGRATIONS: Migration[] = [
  { version: 1, name: "baseline", statements: BASELINE_STATEMENTS },
  { version: 2, name: "metrics-v2", statements: V2_STATEMENTS },
  { version: 3, name: "drop-dead-tables", statements: V3_STATEMENTS },
  { version: 4, name: "flag-known-bots", statements: V4_STATEMENTS },
  { version: 5, name: "http-cache", statements: V5_STATEMENTS },
  { version: 6, name: "encrypt-existing-tokens", statements: [], run: encryptPlaintextTokens },
  // v6 只在升级那一刻跑一次：如果当时还没配 TOKEN_ENCRYPTION_KEY，token 会一直是明文。
  // v7 在每次版本升级时再跑一遍，之后补上密钥就能自动加密。
  { version: 7, name: "re-encrypt-tokens", statements: [], run: encryptPlaintextTokens },
];

export const LATEST_VERSION = MIGRATIONS[MIGRATIONS.length - 1].version;

/**
 * 兼容更早的库：这两个列在引入版本化迁移之前是靠 try/catch 的 ALTER TABLE 补的，
 * 不在版本记录里。这里在跑迁移前先按实际列情况补齐，幂等且不改变版本号。
 */
async function ensureLegacyColumns(client: Client): Promise<void> {
  const legacy: Array<{ table: string; column: string; ddl: string }> = [
    { table: "commits", column: "pr_number", ddl: `ALTER TABLE commits ADD COLUMN pr_number INTEGER` },
    {
      table: "pull_requests",
      column: "merged_by_user_id",
      ddl: `ALTER TABLE pull_requests ADD COLUMN merged_by_user_id TEXT REFERENCES users(id) ON DELETE SET NULL`,
    },
  ];

  for (const { table, column, ddl } of legacy) {
    // 全新库还没有这些表（由 v1 迁移创建），此时直接跳过，
    // 否则 PRAGMA table_info 返回空、会被误判成"缺列"而对不存在的表执行 ALTER。
    const tableRs = await client.execute({
      sql: "SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?",
      args: [table],
    });
    if (tableRs.rows.length === 0) continue;

    const info = await client.execute(`PRAGMA table_info(${table})`);
    const exists = info.rows.some((row) => row.name === column);
    if (!exists) {
      await client.execute(ddl);
    }
  }
}

export async function getSchemaVersion(client: Client): Promise<number> {
  const rs = await client.execute("PRAGMA user_version");
  return Number(rs.rows[0]?.user_version ?? 0);
}

/**
 * 按版本顺序应用未执行的迁移。每个版本在一个写事务里执行，
 * 版本号在事务成功后写入 `PRAGMA user_version`。
 */
export async function runMigrations(client: Client): Promise<{
  from: number;
  to: number;
  applied: string[];
}> {
  let current = await getSchemaVersion(client);
  const from = current;
  const applied: string[] = [];

  await ensureLegacyColumns(client);

  for (const migration of MIGRATIONS) {
    if (migration.version <= current) continue;

    if (migration.statements.length > 0) {
      await client.batch(
        migration.statements.map((sql) => ({ sql, args: [] })),
        "write"
      );
    }
    if (migration.run) {
      await migration.run(client);
    }
    await client.execute(`PRAGMA user_version = ${migration.version}`);
    current = migration.version;
    applied.push(`${migration.version}:${migration.name}`);
  }

  return { from, to: current, applied };
}
