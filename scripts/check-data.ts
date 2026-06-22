import { createClient } from "@libsql/client";

const client = createClient({ url: "file:github-dashboard.db" });

async function checkData() {
  // Check commits with user_id
  const commitsWithUser = await client.execute("SELECT user_id, sha FROM commits LIMIT 5");
  console.log("Commits with user_id:", commitsWithUser.rows);

  // Check PRs with user_id
  const prsWithUser = await client.execute("SELECT user_id, pr_number, state FROM pull_requests LIMIT 5");
  console.log("PRs with user_id:", prsWithUser.rows);

  // Check if user_id is null
  const nullUserCommits = await client.execute("SELECT COUNT(*) as count FROM commits WHERE user_id IS NULL");
  console.log("Commits with NULL user_id:", nullUserCommits.rows[0].count);

  const nullUserPRs = await client.execute("SELECT COUNT(*) as count FROM pull_requests WHERE user_id IS NULL");
  console.log("PRs with NULL user_id:", nullUserPRs.rows[0].count);

  // Check commit dates (they are stored as unix timestamps)
  const commitDates = await client.execute("SELECT commit_date, datetime(commit_date, 'unixepoch') as date_str FROM commits LIMIT 3");
  console.log("Commit dates (raw and converted):", commitDates.rows);
}

checkData().catch(console.error);