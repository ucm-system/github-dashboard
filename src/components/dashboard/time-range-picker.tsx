"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { CalendarIcon, ChevronDown } from "lucide-react";
import type { DateRange } from "react-day-picker";
import {
  RANGE_PRESETS,
  parseYmd,
  rangeLabel,
  toYmd,
  type RangePreset,
} from "@/lib/time-range-client";

interface TimeRangePickerProps {
  preset: RangePreset;
  from: string;
  to: string;
  onChange: (next: { preset?: RangePreset; from?: string; to?: string }) => void;
}

export function TimeRangePicker({ preset, from, to, onChange }: TimeRangePickerProps) {
  const [open, setOpen] = useState(false);
  const [range, setRange] = useState<DateRange | undefined>(() => {
    const f = parseYmd(from);
    const t = parseYmd(to);
    return f && t ? { from: f, to: t } : undefined;
  });

  const handleSelect = (next: DateRange | undefined) => {
    setRange(next);
    if (next?.from && next?.to) {
      onChange({ preset: "custom", from: toYmd(next.from), to: toYmd(next.to) });
    }
  };

  const handleOpenChange = (next: boolean) => {
    setOpen(next);
    if (next && (!range?.from || !range?.to)) {
      const end = new Date();
      const start = new Date();
      start.setDate(start.getDate() - 30);
      setRange({ from: start, to: end });
    }
  };

  return (
    <Popover open={open} onOpenChange={handleOpenChange}>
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
      <PopoverContent className="w-auto max-w-[95vw] p-0" align="start">
        <Calendar
          mode="range"
          selected={range}
          onSelect={handleSelect}
          numberOfMonths={1}
          captionLayout="dropdown"
          startMonth={new Date(new Date().getFullYear() - 10, 0, 1)}
          endMonth={new Date()}
          defaultMonth={range?.from ?? new Date()}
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
