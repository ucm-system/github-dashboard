import { format } from "date-fns";

/**
 * 前端的区间选择 → API 参数。
 *
 * 注意：日期字符串只是「日历日」，具体边界由服务端按仓库时区解析成
 * [from 00:00, to+1 00:00)，前端不再自己 new Date() 拼时间戳。
 */

export type RangePreset = "0" | "7" | "30" | "90" | "month" | "year" | "custom";

export const RANGE_PRESETS: Array<{ value: RangePreset; label: string }> = [
  { value: "0", label: "全部时间" },
  { value: "month", label: "本月" },
  { value: "year", label: "本年" },
  { value: "7", label: "近 7 天" },
  { value: "30", label: "近 30 天" },
  { value: "90", label: "近 90 天" },
  { value: "custom", label: "自定义" },
];

export function toYmd(date: Date): string {
  return format(date, "yyyy-MM-dd");
}

export function parseYmd(value: string): Date | undefined {
  if (!value) return undefined;
  const [y, m, d] = value.split("-").map(Number);
  if (!y || !m || !d) return undefined;
  return new Date(y, m - 1, d);
}

export function thisMonthRange(): { from: string; to: string } {
  const now = new Date();
  return { from: toYmd(new Date(now.getFullYear(), now.getMonth(), 1)), to: toYmd(now) };
}

export function thisYearRange(): { from: string; to: string } {
  const now = new Date();
  return { from: toYmd(new Date(now.getFullYear(), 0, 1)), to: toYmd(now) };
}

export interface RangeParams {
  days?: number;
  from?: string;
  to?: string;
}

export function resolveRangeParams(
  preset: RangePreset,
  customFrom: string,
  customTo: string
): RangeParams | null {
  if (preset === "custom") {
    if (!customFrom || !customTo) return null;
    return { from: customFrom, to: customTo };
  }
  if (preset === "month") return thisMonthRange();
  if (preset === "year") return thisYearRange();
  return { days: Number(preset) };
}

export function rangeLabel(preset: RangePreset, customFrom: string, customTo: string): string {
  if (preset === "custom") {
    if (!customFrom || !customTo) return "选择日期范围";
    return `${customFrom} ~ ${customTo}`;
  }
  return RANGE_PRESETS.find((p) => p.value === preset)?.label ?? "近 30 天";
}

export function rangeQuery(params: RangeParams): string {
  if (params.days !== undefined) return `days=${params.days}`;
  return `from=${params.from}&to=${params.to}`;
}
