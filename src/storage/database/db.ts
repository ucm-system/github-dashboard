import { drizzle } from "drizzle-orm/libsql/node";
import { createClient } from "@libsql/client";
import * as schema from "./shared/schema";
import { runMigrations } from "./migrations";

// Database path - ensure it has file: prefix for libsql
const rawDbPath = process.env.DB_PATH || "github-dashboard.db";
const dbUrl = rawDbPath.startsWith("file:") ? rawDbPath : `file:${rawDbPath}`;

// Create libsql client
const client = createClient({
  url: dbUrl,
});

/**
 * 建表/迁移只在第一次访问时执行一次。
 * 用 promise 缓存而不是布尔标记：并发的首批请求会等待同一个 promise，
 * 不会各自跑一遍 DDL。
 */
let initPromise: Promise<void> | null = null;

async function initTables(): Promise<void> {
  // WAL + NORMAL：同步任务批量写库时，页面读请求不会被 SQLITE_BUSY 挡住。
  await client.execute("PRAGMA journal_mode = WAL");
  await client.execute("PRAGMA synchronous = NORMAL");
  await client.execute("PRAGMA busy_timeout = 5000");

  const result = await runMigrations(client);
  if (result.applied.length > 0) {
    console.log(
      `[DB] Migrated schema ${result.from} -> ${result.to} (${result.applied.join(", ")})`
    );
  }
}

function ensureInitialized(): Promise<void> {
  if (!initPromise) {
    initPromise = initTables().catch((error) => {
      // 失败后允许下次重试，而不是把 rejected promise 永久缓存住。
      initPromise = null;
      throw error;
    });
  }
  return initPromise;
}

// Drizzle ORM instance
export const db = drizzle(client, { schema });

// Export getDb with initialization check
export async function getDb() {
  await ensureInitialized();
  return db;
}

// 同步/回填等需要直接用 libsql client 做批量事务的地方使用
export async function getClient() {
  await ensureInitialized();
  return client;
}

// Export initialization function for explicit calls
export { initTables };
