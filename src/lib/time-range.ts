/**
 * 统计区间的统一解析。
 *
 * 之前的实现直接 `new Date("YYYY-MM-DD")`（按 UTC 零点解析），并且把结束日期当成
 * `<= 当天 00:00`，导致：
 *   - 单日区间宽度为 0，永远查不到数据；
 *   - 容器时区是 Asia/Shanghai 时，整个窗口偏移 8 小时；
 *   - 任何区间的"最后一天"都被丢掉。
 *
 * 现在所有入口（/api/statistics、/api/export、同步）都走这里：
 *   - `from`/`to` 是仓库时区下的日历日，区间为半开区间 [from 00:00, to+1 00:00)；
 *   - `days` 是滚动窗口 [now - N 天, now]；`days=0` 表示全量（from = epoch）。
 * 所有时间戳都是 unix 秒。
 */

export const DEFAULT_TIMEZONE = process.env.DASHBOARD_TZ || "Asia/Shanghai";

export interface TimeRange {
  /** 区间起点的 unix 秒（含） */
  fromTs: number;
  /** 区间终点的 unix 秒（不含） */
  toExclusiveTs: number;
  /** 展示用的起止日期（仓库时区下的 YYYY-MM-DD） */
  from: string;
  to: string;
  timezone: string;
  /** days 模式下是滚动窗口；from/to 模式是日历日 */
  mode: "calendar" | "rolling" | "all";
  /** 区间跨度（秒） */
  spanSeconds: number;
}

const YMD_RE = /^\d{4}-\d{2}-\d{2}$/;

export function isValidTimeZone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

export function normalizeTimeZone(tz?: string | null): string {
  if (tz && isValidTimeZone(tz)) return tz;
  return DEFAULT_TIMEZONE;
}

function getParts(date: Date, tz: string): Record<string, string> {
  const dtf = new Intl.DateTimeFormat("en-US", {
    timeZone: tz,
    hour12: false,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
  const map: Record<string, string> = {};
  for (const part of dtf.formatToParts(date)) {
    if (part.type !== "literal") map[part.type] = part.value;
  }
  return map;
}

/** 某一时刻在指定时区的 UTC 偏移（毫秒）。 */
function getOffsetMs(date: Date, tz: string): number {
  const p = getParts(date, tz);
  const asUtc = Date.UTC(
    Number(p.year),
    Number(p.month) - 1,
    Number(p.day),
    Number(p.hour) % 24,
    Number(p.minute),
    Number(p.second)
  );
  return asUtc - date.getTime();
}

/** 仓库时区下某个日历日 00:00:00 对应的 unix 秒。 */
export function zonedStartOfDay(ymd: string, tz: string): number {
  const [y, m, d] = ymd.split("-").map(Number);
  const guess = Date.UTC(y, m - 1, d, 0, 0, 0);
  // 两轮计算：第二遍用第一遍算出的时刻再取偏移，处理夏令时切换。
  let ts = guess - getOffsetMs(new Date(guess), tz);
  ts = guess - getOffsetMs(new Date(ts), tz);
  return Math.floor(ts / 1000);
}

/** 仓库时区下某一时刻对应的日历日（YYYY-MM-DD）。 */
export function ymdInZone(epochSeconds: number, tz: string): string {
  const p = getParts(new Date(epochSeconds * 1000), tz);
  return `${p.year}-${p.month}-${p.day}`;
}

/** 仓库时区下某一时刻相对 UTC 的偏移（秒），用于 SQL 里按本地日分桶。 */
export function zoneOffsetSeconds(epochSeconds: number, tz: string): number {
  return Math.round(getOffsetMs(new Date(epochSeconds * 1000), tz) / 1000);
}

export interface TimeRangeInput {
  from?: string | null;
  to?: string | null;
  days?: string | number | null;
}

export class TimeRangeError extends Error {}

export function resolveTimeRange(
  input: TimeRangeInput,
  timezone?: string | null,
  now: Date = new Date()
): TimeRange {
  const tz = normalizeTimeZone(timezone);
  const nowTs = Math.floor(now.getTime() / 1000);

  const from = input.from?.trim() || null;
  const to = input.to?.trim() || null;

  if (from || to) {
    if (!from || !to) {
      throw new TimeRangeError("from 和 to 必须同时提供");
    }
    if (!YMD_RE.test(from) || !YMD_RE.test(to)) {
      throw new TimeRangeError("from / to 必须是 YYYY-MM-DD");
    }
    const fromTs = zonedStartOfDay(from, tz);
    // 结束日包含整天：终点是 to 的次日 00:00。
    const nextDay = new Date(Date.UTC(
      Number(to.slice(0, 4)),
      Number(to.slice(5, 7)) - 1,
      Number(to.slice(8, 10)) + 1
    ));
    const nextYmd = nextDay.toISOString().slice(0, 10);
    const toExclusiveTs = zonedStartOfDay(nextYmd, tz);
    if (toExclusiveTs <= fromTs) {
      throw new TimeRangeError("to 不能早于 from");
    }
    return {
      fromTs,
      toExclusiveTs,
      from,
      to,
      timezone: tz,
      mode: "calendar",
      spanSeconds: toExclusiveTs - fromTs,
    };
  }

  const daysRaw = input.days;
  const days = daysRaw === null || daysRaw === undefined || daysRaw === "" ? 30 : Number(daysRaw);
  if (!Number.isFinite(days) || days < 0) {
    throw new TimeRangeError("days 必须是非负数字");
  }

  if (days === 0) {
    return {
      fromTs: 0,
      toExclusiveTs: nowTs,
      from: ymdInZone(0, tz),
      to: ymdInZone(nowTs, tz),
      timezone: tz,
      mode: "all",
      spanSeconds: nowTs,
    };
  }

  const fromTs = nowTs - Math.round(days * 86400);
  return {
    fromTs,
    toExclusiveTs: nowTs,
    from: ymdInZone(fromTs, tz),
    to: ymdInZone(nowTs, tz),
    timezone: tz,
    mode: "rolling",
    spanSeconds: nowTs - fromTs,
  };
}

/** 上一个等长区间（用于 KPI 环比）。 */
export function previousRange(range: TimeRange): TimeRange {
  const span = range.toExclusiveTs - range.fromTs;
  const fromTs = range.fromTs - span;
  const toExclusiveTs = range.fromTs;
  return {
    fromTs,
    toExclusiveTs,
    from: ymdInZone(fromTs, range.timezone),
    to: ymdInZone(toExclusiveTs - 1, range.timezone),
    timezone: range.timezone,
    mode: range.mode,
    spanSeconds: span,
  };
}

/** 趋势图分桶粒度：区间越长，桶越粗。 */
export function trendBucket(range: TimeRange): "day" | "week" | "month" {
  const days = range.spanSeconds / 86400;
  if (days <= 180) return "day";
  if (days <= 730) return "week";
  return "month";
}
