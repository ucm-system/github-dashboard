import { drizzle } from "drizzle-orm/libsql/node";
import { createClient } from "@libsql/client";
import * as schema from "./shared/schema";

// Database path - ensure it has file: prefix for libsql
const rawDbPath = process.env.DB_PATH || "github-dashboard.db";
const dbUrl = rawDbPath.startsWith("file:") ? rawDbPath : `file:${rawDbPath}`;

// Create libsql client
const client = createClient({
  url: dbUrl,
});

// Initialize database tables if they don't exist
async function initTables() {
  console.log("[DB] Checking/Creating database tables...");

  await client.execute(`
    CREATE TABLE IF NOT EXISTS repositories (
      id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
      name TEXT NOT NULL,
      owner TEXT NOT NULL,
      url TEXT NOT NULL UNIQUE,
      github_token TEXT NOT NULL,
      is_active INTEGER DEFAULT 1 NOT NULL,
      created_at INTEGER DEFAULT (strftime('%s', 'now')) NOT NULL,
      updated_at INTEGER
    )
  `);

  await client.execute(`CREATE INDEX IF NOT EXISTS repositories_owner_name_idx ON repositories (owner, name)`);

  await client.execute(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
      github_login TEXT NOT NULL UNIQUE,
      github_display_name TEXT,
      real_name TEXT,
      avatar_url TEXT,
      created_at INTEGER DEFAULT (strftime('%s', 'now')) NOT NULL,
      updated_at INTEGER
    )
  `);

  await client.execute(`CREATE INDEX IF NOT EXISTS users_github_login_idx ON users (github_login)`);

  await client.execute(`
    CREATE TABLE IF NOT EXISTS statistics (
      id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
      repository_id TEXT NOT NULL REFERENCES repositories(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      commit_count INTEGER DEFAULT 0 NOT NULL,
      pr_open_count INTEGER DEFAULT 0 NOT NULL,
      pr_merged_count INTEGER DEFAULT 0 NOT NULL,
      pr_closed_count INTEGER DEFAULT 0 NOT NULL,
      review_count INTEGER DEFAULT 0 NOT NULL,
      issue_count INTEGER DEFAULT 0 NOT NULL,
      additions INTEGER DEFAULT 0 NOT NULL,
      deletions INTEGER DEFAULT 0 NOT NULL,
      start_date INTEGER NOT NULL,
      end_date INTEGER NOT NULL,
      created_at INTEGER DEFAULT (strftime('%s', 'now')) NOT NULL
    )
  `);

  await client.execute(`CREATE INDEX IF NOT EXISTS statistics_repository_user_idx ON statistics (repository_id, user_id)`);
  await client.execute(`CREATE INDEX IF NOT EXISTS statistics_repository_date_idx ON statistics (repository_id, start_date, end_date)`);

  await client.execute(`
    CREATE TABLE IF NOT EXISTS commits (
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
    )
  `);

  await client.execute(`CREATE INDEX IF NOT EXISTS commits_repository_date_idx ON commits (repository_id, commit_date)`);
  await client.execute(`CREATE INDEX IF NOT EXISTS commits_user_idx ON commits (user_id)`);
  await client.execute(`CREATE UNIQUE INDEX IF NOT EXISTS commits_repository_sha_unique ON commits (repository_id, sha)`);

  // Backfill pr_number column for databases created before this column existed.
  // SQLite has no "ADD COLUMN IF NOT EXISTS", so guard against the duplicate-column error.
  try {
    await client.execute(`ALTER TABLE commits ADD COLUMN pr_number INTEGER`);
    console.log("[DB] Added pr_number column to commits table");
  } catch (e) {
    // Column already exists — expected for newly created databases.
  }
  await client.execute(`CREATE INDEX IF NOT EXISTS commits_repository_pr_idx ON commits (repository_id, pr_number)`);

  await client.execute(`
    CREATE TABLE IF NOT EXISTS pull_requests (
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
    )
  `);

  await client.execute(`CREATE INDEX IF NOT EXISTS pull_requests_repository_date_idx ON pull_requests (repository_id, created_at)`);
  await client.execute(`CREATE INDEX IF NOT EXISTS pull_requests_user_idx ON pull_requests (user_id)`);
  await client.execute(`CREATE INDEX IF NOT EXISTS pull_requests_state_idx ON pull_requests (state)`);
  await client.execute(`CREATE UNIQUE INDEX IF NOT EXISTS pull_requests_repository_pr_number_unique ON pull_requests (repository_id, pr_number)`);

  // Backfill merged_by_user_id for databases created before this column existed.
  try {
    await client.execute(`ALTER TABLE pull_requests ADD COLUMN merged_by_user_id TEXT REFERENCES users(id) ON DELETE SET NULL`);
    console.log("[DB] Added merged_by_user_id column to pull_requests table");
  } catch (e) {
    // Column already exists — expected for newly created databases.
  }
  await client.execute(`CREATE INDEX IF NOT EXISTS pull_requests_merged_by_user_idx ON pull_requests (repository_id, merged_by_user_id)`);

  await client.execute(`
    CREATE TABLE IF NOT EXISTS pull_request_reviews (
      id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
      repository_id TEXT NOT NULL REFERENCES repositories(id) ON DELETE CASCADE,
      user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
      pr_number INTEGER NOT NULL,
      state TEXT NOT NULL,
      body TEXT,
      submitted_at INTEGER NOT NULL
    )
  `);

  await client.execute(`CREATE INDEX IF NOT EXISTS pull_request_reviews_repository_date_idx ON pull_request_reviews (repository_id, submitted_at)`);
  await client.execute(`CREATE INDEX IF NOT EXISTS pull_request_reviews_user_idx ON pull_request_reviews (user_id)`);
  await client.execute(`CREATE INDEX IF NOT EXISTS pull_request_reviews_pr_idx ON pull_request_reviews (pr_number)`);

  await client.execute(`
    CREATE TABLE IF NOT EXISTS issues (
      id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
      repository_id TEXT NOT NULL REFERENCES repositories(id) ON DELETE CASCADE,
      user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
      issue_number INTEGER NOT NULL,
      state TEXT NOT NULL,
      title TEXT,
      created_at INTEGER NOT NULL,
      closed_at INTEGER,
      updated_at INTEGER DEFAULT (strftime('%s', 'now'))
    )
  `);

  await client.execute(`CREATE INDEX IF NOT EXISTS issues_repository_date_idx ON issues (repository_id, created_at)`);
  await client.execute(`CREATE INDEX IF NOT EXISTS issues_user_idx ON issues (user_id)`);
  await client.execute(`CREATE INDEX IF NOT EXISTS issues_state_idx ON issues (state)`);
  await client.execute(`CREATE UNIQUE INDEX IF NOT EXISTS issues_repository_issue_number_unique ON issues (repository_id, issue_number)`);

  await client.execute(`
    CREATE TABLE IF NOT EXISTS statistics_cache (
      id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
      repository_id TEXT NOT NULL REFERENCES repositories(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      start_date INTEGER NOT NULL,
      end_date INTEGER NOT NULL,
      commit_count INTEGER DEFAULT 0 NOT NULL,
      pr_open_count INTEGER DEFAULT 0 NOT NULL,
      pr_merged_count INTEGER DEFAULT 0 NOT NULL,
      pr_closed_count INTEGER DEFAULT 0 NOT NULL,
      review_count INTEGER DEFAULT 0 NOT NULL,
      issue_count INTEGER DEFAULT 0 NOT NULL,
      additions INTEGER DEFAULT 0 NOT NULL,
      deletions INTEGER DEFAULT 0 NOT NULL,
      created_at INTEGER DEFAULT (strftime('%s', 'now')) NOT NULL,
      updated_at INTEGER DEFAULT (strftime('%s', 'now'))
    )
  `);

  await client.execute(`CREATE INDEX IF NOT EXISTS statistics_cache_lookup_idx ON statistics_cache (repository_id, start_date, end_date)`);
  await client.execute(`CREATE UNIQUE INDEX IF NOT EXISTS statistics_cache_repository_user_date_range_unique ON statistics_cache (repository_id, user_id, start_date, end_date)`);

  console.log("[DB] Database tables ready!");
}

// Run initialization once
let initialized = false;
async function ensureInitialized() {
  if (!initialized) {
    await initTables();
    initialized = true;
  }
}

// Drizzle ORM instance
export const db = drizzle(client, { schema });

// Export getDb with initialization check
export async function getDb() {
  await ensureInitialized();
  return db;
}

// Export initialization function for explicit calls
export { initTables };