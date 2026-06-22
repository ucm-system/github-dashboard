import { createClient } from "@libsql/client";

const client = createClient({
  url: "file:github-dashboard.db",
});

async function initDb() {
  console.log("Creating database tables...");

  // Create repositories table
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

  await client.execute(`
    CREATE INDEX IF NOT EXISTS repositories_owner_name_idx ON repositories (owner, name)
  `);

  // Create users table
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

  await client.execute(`
    CREATE INDEX IF NOT EXISTS users_github_login_idx ON users (github_login)
  `);

  // Create statistics table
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

  await client.execute(`
    CREATE INDEX IF NOT EXISTS statistics_repository_user_idx ON statistics (repository_id, user_id)
  `);

  await client.execute(`
    CREATE INDEX IF NOT EXISTS statistics_repository_date_idx ON statistics (repository_id, start_date, end_date)
  `);

  // Create commits table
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
      created_at INTEGER DEFAULT (strftime('%s', 'now')) NOT NULL
    )
  `);

  await client.execute(`
    CREATE INDEX IF NOT EXISTS commits_repository_date_idx ON commits (repository_id, commit_date)
  `);

  await client.execute(`
    CREATE INDEX IF NOT EXISTS commits_user_idx ON commits (user_id)
  `);

  await client.execute(`
    CREATE UNIQUE INDEX IF NOT EXISTS commits_repository_sha_unique ON commits (repository_id, sha)
  `);

  // Create pull_requests table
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
      closed_at INTEGER,
      updated_at INTEGER DEFAULT (strftime('%s', 'now'))
    )
  `);

  await client.execute(`
    CREATE INDEX IF NOT EXISTS pull_requests_repository_date_idx ON pull_requests (repository_id, created_at)
  `);

  await client.execute(`
    CREATE INDEX IF NOT EXISTS pull_requests_user_idx ON pull_requests (user_id)
  `);

  await client.execute(`
    CREATE INDEX IF NOT EXISTS pull_requests_state_idx ON pull_requests (state)
  `);

  await client.execute(`
    CREATE UNIQUE INDEX IF NOT EXISTS pull_requests_repository_pr_number_unique ON pull_requests (repository_id, pr_number)
  `);

  // Create pull_request_reviews table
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

  await client.execute(`
    CREATE INDEX IF NOT EXISTS pull_request_reviews_repository_date_idx ON pull_request_reviews (repository_id, submitted_at)
  `);

  await client.execute(`
    CREATE INDEX IF NOT EXISTS pull_request_reviews_user_idx ON pull_request_reviews (user_id)
  `);

  await client.execute(`
    CREATE INDEX IF NOT EXISTS pull_request_reviews_pr_idx ON pull_request_reviews (pr_number)
  `);

  // Create issues table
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

  await client.execute(`
    CREATE INDEX IF NOT EXISTS issues_repository_date_idx ON issues (repository_id, created_at)
  `);

  await client.execute(`
    CREATE INDEX IF NOT EXISTS issues_user_idx ON issues (user_id)
  `);

  await client.execute(`
    CREATE INDEX IF NOT EXISTS issues_state_idx ON issues (state)
  `);

  await client.execute(`
    CREATE UNIQUE INDEX IF NOT EXISTS issues_repository_issue_number_unique ON issues (repository_id, issue_number)
  `);

  // Create statistics_cache table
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

  await client.execute(`
    CREATE INDEX IF NOT EXISTS statistics_cache_lookup_idx ON statistics_cache (repository_id, start_date, end_date)
  `);

  await client.execute(`
    CREATE UNIQUE INDEX IF NOT EXISTS statistics_cache_repository_user_date_range_unique ON statistics_cache (repository_id, user_id, start_date, end_date)
  `);

  console.log("Database tables created successfully!");
}

initDb().catch(console.error);