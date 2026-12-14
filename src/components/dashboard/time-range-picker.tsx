"use client";

import { useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { CalendarIcon, ChevronDown } from "lucide-react";
import type { DateRange } from "react-day-picker";
import {
  RANGE_PRESETS,
  parseYmd,
  rangeLabel,
  thisMonthRange,
  thisYearRange,
  toYmd,
  type RangePreset,
} from "@/lib/time-range-client";

interface TimeRangePickerProps {
  preset: RangePreset;
  from: string;
  to: string;
  onChange: (next: { preset?: RangePreset; from?: string; to?: string }) => void;
}

/** 把当前选择（预设或自定义）换算成日历上的区间，快捷按钮与日历因此保持联动。 */
function rangeFromSelection(preset: RangePreset, from: string, to: string): DateRange | undefined {
  if (preset === "custom") {
    const start = parseYmd(from);
    const end = parseYmd(to);
    return start && end ? { from: start, to: end } : undefined;
  }
  if (preset === "month" || preset === "year") {
    const r = preset === "month" ? thisMonthRange() : thisYearRange();
    return { from: parseYmd(r.from), to: parseYmd(r.to) };
  }
  const days = Number(preset);
  if (!Number.isFinite(days) || days <= 0) return undefined; // 全部时间：不选中任何区间
  const end = new Date();
  const start = new Date();
  start.setDate(start.getDate() - days);
  return { from: start, to: end };
}

export function TimeRangePicker({ preset, from, to, onChange }: TimeRangePickerProps) {
  const [open, setOpen] = useState(false);
  const selected = useMemo(() => rangeFromSelection(preset, from, to), [preset, from, to]);
  // 草稿：用户正在日历上拖选的区间；外部选择变化时重置为它
  const [draft, setDraft] = useState<DateRange | undefined>(selected);

  useEffect(() => {
    setDraft(selected);
  }, [selected]);

  const handleSelect = (next: DateRange | undefined) => {
    setDraft(next);
    if (next?.from && next?.to) {
      onChange({ preset: "custom", from: toYmd(next.from), to: toYmd(next.to) });
    }
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          variant="outline"
          className="w-full justify-between font-normal sm:w-[220px]"
          aria-label="选择时间范围"
        >
          <span className="flex items-center truncate">
            <CalendarIcon className="mr-2 h-4 w-4 shrink-0 text-muted-foreground" />
            {rangeLabel(preset, from, to)}
          </span>
          <ChevronDown className="ml-2 h-4 w-4 shrink-0 text-muted-foreground" />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-auto max-w-[96vw] overflow-x-auto p-0" align="start">
        <Calendar
          // 选择变化时重新挂载，保证两个日历定位到所选区间所在的月份（快捷按钮与日历联动）
          key={`${preset}-${from}-${to}`}
          mode="range"
          selected={draft}
          onSelect={handleSelect}
          numberOfMonths={2}
          captionLayout="dropdown"
          startMonth={new Date(new Date().getFullYear() - 10, 0, 1)}
          endMonth={new Date()}
          defaultMonth={draft?.from ?? new Date()}
          disabled={{ after: new Date() }}
        />
        <div className="flex flex-wrap items-center gap-1.5 border-t p-2">
          <span className="px-1 text-xs font-medium text-muted-foreground">快捷：</span>
          {RANGE_PRESETS.filter((p) => p.value !== "custom").map((p) => (
            <Button
              key={p.value}
              variant={preset === p.value ? "secondary" : "outline"}
              size="sm"
              className="h-7 px-2 text-xs"
              onClick={() => {
                onChange({ preset: p.value as RangePreset });
                setOpen(false);
              }}
            >
              {p.label}
            </Button>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  );
}
