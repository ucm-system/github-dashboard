/** 展示用的格式化工具。 */

export function formatNumber(value: number | null | undefined): string {
  if (value === null || value === undefined) return "-";
  return value.toLocaleString("zh-CN");
}

/** 秒 → 人类可读时长（保留一位小数）。 */
export function formatDuration(seconds: number | null | undefined): string {
  if (seconds === null || seconds === undefined) return "-";
  if (seconds < 60) return `${Math.round(seconds)} 秒`;
  if (seconds < 3600) return `${(seconds / 60).toFixed(1)} 分钟`;
  if (seconds < 86400) return `${(seconds / 3600).toFixed(1)} 小时`;
  return `${(seconds / 86400).toFixed(1)} 天`;
}

/** ISO 时间 → "2 小时前"。 */
export function formatRelativeTime(iso: string | null | undefined, now = Date.now()): string {
  if (!iso) return "从未";
  const diff = Math.floor((now - new Date(iso).getTime()) / 1000);
  if (!Number.isFinite(diff)) return "-";
  if (diff < 0) return "刚刚";
  if (diff < 60) return "刚刚";
  if (diff < 3600) return `${Math.floor(diff / 60)} 分钟前`;
  if (diff < 86400) return `${Math.floor(diff / 3600)} 小时前`;
  if (diff < 86400 * 30) return `${Math.floor(diff / 86400)} 天前`;
  return new Date(iso).toLocaleDateString("zh-CN");
}

export function formatDate(iso: string | null | undefined): string {
  if (!iso) return "-";
  return new Date(iso).toLocaleString("zh-CN", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function formatDateOnly(iso: string | null | undefined): string {
  if (!iso) return "-";
  return new Date(iso).toLocaleDateString("zh-CN");
}

/** 环比变化：返回百分比与方向。 */
export function delta(current: number, previous: number | null | undefined): {
  text: string;
  direction: "up" | "down" | "flat";
} | null {
  if (previous === null || previous === undefined) return null;
  if (previous === 0) {
    if (current === 0) return { text: "0%", direction: "flat" };
    return { text: "新增", direction: "up" };
  }
  const pct = ((current - previous) / previous) * 100;
  if (Math.abs(pct) < 0.5) return { text: "持平", direction: "flat" };
  return {
    text: `${pct > 0 ? "+" : ""}${pct.toFixed(0)}%`,
    direction: pct > 0 ? "up" : "down",
  };
}
