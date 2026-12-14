import { ProxyAgent, setGlobalDispatcher } from "undici";
import { getClient } from "@/storage/database/db";

/**
 * GitHub API 客户端：REST + GraphQL 共用一套限流、重试、并发与条件请求逻辑。
 *
 * 之前 `GitHubService` 的问题是：没有超时、没有 403/429 退避、没有 ETag、
 * 所有请求全串行。现在：
 *   - 每次响应都更新 `x-ratelimit-*`（GraphQL 用 `rateLimit` 字段）；
 *   - 403/429 按 `retry-after` 或指数退避重试，主限流耗尽时等到 reset；
 *   - 列表类 GET 走 ETag + `If-None-Match`，304 不计入主限流，结果从库里取；
 *   - 并发通过信号量限制（默认 4）。
 */

const API_BASE = "https://api.github.com";
const MAX_RETRIES = 4;
const MAX_RATE_LIMIT_WAIT_MS = 15 * 60 * 1000;

// —— 代理（保持原有行为）——
const httpsProxy = process.env.HTTPS_PROXY || process.env.https_proxy;
const httpProxy = process.env.HTTP_PROXY || process.env.http_proxy;
const proxyUrl = httpsProxy || httpProxy;
const sslVerify = process.env.SSL_VERIFY !== "false";

if (proxyUrl) {
  setGlobalDispatcher(
    new ProxyAgent({
      uri: proxyUrl,
      requestTls: { rejectUnauthorized: sslVerify },
    })
  );
}

export interface RateLimitSnapshot {
  remaining: number | null;
  limit: number | null;
  resetAt: number | null; // unix 秒
  cost: number | null;
}

export class GitHubApiError extends Error {
  readonly status: number;
  readonly body: string;

  constructor(message: string, status: number, body: string) {
    super(message);
    this.name = "GitHubApiError";
    this.status = status;
    this.body = body;
  }
}

class Semaphore {
  private active = 0;
  private queue: Array<() => void> = [];
  private readonly limit: number;

  constructor(limit: number) {
    this.limit = limit;
  }

  async acquire(): Promise<void> {
    if (this.active < this.limit) {
      this.active += 1;
      return;
    }
    await new Promise<void>((resolve) => this.queue.push(resolve));
    this.active += 1;
  }

  release(): void {
    this.active -= 1;
    const next = this.queue.shift();
    if (next) next();
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export interface RestOptions {
  params?: Record<string, string | number | boolean | undefined | null>;
  /** 是否使用 ETag 条件请求（只对幂等的列表 GET 有意义） */
  cache?: boolean;
  /** 单次请求超时 */
  timeoutMs?: number;
}

export class GitHubClient {
  readonly rateLimit: RateLimitSnapshot = {
    remaining: null,
    limit: null,
    resetAt: null,
    cost: null,
  };

  /** 实际发出的 HTTP 请求数（304 也算一次网络往返，但不计限额） */
  requestCount = 0;
  /** 命中 304 的次数 */
  notModifiedCount = 0;

  private readonly semaphore: Semaphore;
  private readonly token: string;

  constructor(token: string, options: { concurrency?: number } = {}) {
    this.token = token;
    this.semaphore = new Semaphore(options.concurrency ?? 4);
  }

  private headers(extra?: Record<string, string>): Record<string, string> {
    return {
      Authorization: `Bearer ${this.token}`,
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      "User-Agent": "github-dashboard-sync",
      ...extra,
    };
  }

  private updateRateLimitFromHeaders(res: Response): void {
    const remaining = res.headers.get("x-ratelimit-remaining");
    const limit = res.headers.get("x-ratelimit-limit");
    const reset = res.headers.get("x-ratelimit-reset");
    if (remaining !== null) this.rateLimit.remaining = Number(remaining);
    if (limit !== null) this.rateLimit.limit = Number(limit);
    if (reset !== null) this.rateLimit.resetAt = Number(reset);
  }

  private async waitForRateLimit(res: Response, attempt: number): Promise<void> {
    const retryAfter = res.headers.get("retry-after");
    let waitMs: number;

    if (this.rateLimit.remaining === 0 && this.rateLimit.resetAt) {
      // 主限流耗尽：等到 reset。
      waitMs = this.rateLimit.resetAt * 1000 - Date.now() + 1000;
    } else if (retryAfter) {
      waitMs = Number(retryAfter) * 1000;
    } else {
      // 二级限流：至少等 1 分钟，再指数退避。
      waitMs = Math.max(60_000, 2 ** attempt * 1000);
    }

    if (waitMs > MAX_RATE_LIMIT_WAIT_MS) {
      throw new GitHubApiError(
        `GitHub 限流需要等待 ${Math.round(waitMs / 1000)}s，超过上限，已中止`,
        res.status,
        ""
      );
    }
    await sleep(Math.max(waitMs, 1000));
  }

  private async fetchWithRetry(url: string, init: RequestInit): Promise<Response> {
    let lastError: unknown;

    for (let attempt = 0; attempt <= MAX_RETRIES; attempt += 1) {
      await this.semaphore.acquire();
      let res: Response;
      try {
        this.requestCount += 1;
        res = await fetch(url, {
          ...init,
          headers: this.headers(init.headers as Record<string, string> | undefined),
          signal: AbortSignal.timeout(60_000),
        });
      } catch (error) {
        lastError = error;
        res = undefined as unknown as Response;
      } finally {
        this.semaphore.release();
      }

      if (!res) {
        if (attempt === MAX_RETRIES) break;
        await sleep(2 ** attempt * 1000);
        continue;
      }

      this.updateRateLimitFromHeaders(res);

      if (res.ok || res.status === 304) return res;

      const body = await res.text().catch(() => "");

      if (res.status === 403 || res.status === 429) {
        if (attempt === MAX_RETRIES) {
          throw new GitHubApiError(`GitHub API ${res.status}: ${body.slice(0, 300)}`, res.status, body);
        }
        await this.waitForRateLimit(res, attempt);
        continue;
      }

      if (res.status >= 500) {
        if (attempt === MAX_RETRIES) {
          throw new GitHubApiError(`GitHub API ${res.status}: ${body.slice(0, 300)}`, res.status, body);
        }
        await sleep(2 ** attempt * 1000);
        continue;
      }

      throw new GitHubApiError(`GitHub API ${res.status}: ${body.slice(0, 300)}`, res.status, body);
    }

    throw lastError instanceof Error ? lastError : new Error("GitHub 请求失败");
  }

  /** 单页 REST GET。cache=true 时使用 ETag 条件请求。 */
  async rest<T>(path: string, options: RestOptions = {}): Promise<T> {
    const url = new URL(path.startsWith("http") ? path : `${API_BASE}${path}`);
    for (const [key, value] of Object.entries(options.params ?? {})) {
      if (value !== undefined && value !== null && value !== "") {
        url.searchParams.set(key, String(value));
      }
    }
    const urlStr = url.toString();

    let etag: string | null = null;
    if (options.cache) {
      const client = await getClient();
      const rs = await client.execute({
        sql: "SELECT etag FROM http_cache WHERE url = ?",
        args: [urlStr],
      });
      etag = (rs.rows[0]?.etag as string | null) ?? null;
    }

    const res = await this.fetchWithRetry(urlStr, {
      headers: etag ? { "If-None-Match": etag } : undefined,
    });

    if (res.status === 304) {
      this.notModifiedCount += 1;
      const client = await getClient();
      const rs = await client.execute({
        sql: "SELECT body FROM http_cache WHERE url = ?",
        args: [urlStr],
      });
      const body = rs.rows[0]?.body as string | undefined;
      return (body ? JSON.parse(body) : []) as T;
    }

    const data = (await res.json()) as T;

    if (options.cache && Array.isArray(data)) {
      const newEtag = res.headers.get("etag");
      const body = JSON.stringify(data);
      // 只缓存体积合理的响应，避免把大列表塞进库。
      if (newEtag && body.length < 2_000_000) {
        const client = await getClient();
        await client.execute({
          sql: `INSERT INTO http_cache (url, etag, body, updated_at)
                VALUES (?, ?, ?, strftime('%s','now'))
                ON CONFLICT(url) DO UPDATE SET etag = excluded.etag, body = excluded.body, updated_at = excluded.updated_at`,
          args: [urlStr, newEtag, body],
        });
      }
    }

    return data;
  }

  /** 跟随分页拉全量。rest() 不暴露响应头，这里按"满页即可能还有下一页"翻页，
   *  最后一页恰好满页时只会多发一次（会被 ETag 命中或返回空）请求。 */
  async restAllPages<T>(path: string, options: RestOptions = {}): Promise<T[]> {
    const items: T[] = [];
    let nextPath: string | null = path;
    let params = options.params;

    while (nextPath) {
      const page = await this.rest<T[]>(nextPath, {
        params,
        cache: options.cache,
      });
      items.push(...page);

      if (page.length === 0) break;
      const perPage = Number(options.params?.per_page ?? 100);
      if (page.length < perPage) break;

      const url: URL = new URL(nextPath.startsWith("http") ? nextPath : `${API_BASE}${nextPath}`);
      const pageNum = Number(url.searchParams.get("page") ?? "1");
      url.searchParams.set("page", String(pageNum + 1));
      nextPath = url.pathname + url.search;
      params = undefined;
    }

    return items;
  }

  /** GraphQL 查询。带 rateLimit 字段，失败时抛出带 errors 的异常。 */
  async graphql<T>(query: string, variables: Record<string, unknown> = {}): Promise<T> {
    const res = await this.fetchWithRetry(`${API_BASE}/graphql`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ query, variables }),
    });

    const payload = (await res.json()) as {
      data?: T & { rateLimit?: { cost: number; remaining: number; limit: number; resetAt: string } };
      errors?: Array<{ message: string }>;
    };

    const rl = payload.data?.rateLimit;
    if (rl) {
      this.rateLimit.cost = rl.cost;
      this.rateLimit.remaining = rl.remaining;
      this.rateLimit.limit = rl.limit;
      this.rateLimit.resetAt = Math.floor(new Date(rl.resetAt).getTime() / 1000);
    }

    if (payload.errors?.length && !payload.data) {
      throw new GitHubApiError(
        `GraphQL 错误: ${payload.errors.map((e) => e.message).join("; ")}`,
        200,
        JSON.stringify(payload.errors)
      );
    }

    return payload.data as T;
  }
}
