"use client";

import { useMemo, useState } from "react";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  Table,
  TableBody,
  TableCell,
  TableFooter,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Skeleton } from "@/components/ui/skeleton";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import { ArrowDown, ArrowUp, ArrowUpDown, Columns3, Search, Users } from "lucide-react";
import { formatNumber } from "@/lib/format";
import { METRIC_TOTALS_KEY, USER_METRICS } from "@/lib/metrics/registry";
import type { Totals, UserStatistics } from "@/types/dashboard";

interface UserTableProps {
  users: UserStatistics[];
  totals: Totals;
  loading: boolean;
  sort: string;
  dir: "asc" | "desc";
  onSortChange: (key: string) => void;
  search: string;
  onSearchChange: (value: string) => void;
  includeBots: boolean;
  includeSelfReviews: boolean;
  onToggleBots: (value: boolean) => void;
  onToggleSelfReviews: (value: boolean) => void;
  onSelectUser: (user: UserStatistics) => void;
  emptyReason: "none" | "no-sync" | "no-activity" | "filtered";
}

export function UserTable({
  users,
  totals,
  loading,
  sort,
  dir,
  onSortChange,
  search,
  onSearchChange,
  includeBots,
  includeSelfReviews,
  onToggleBots,
  onToggleSelfReviews,
  onSelectUser,
  emptyReason,
}: UserTableProps) {
  const allColumns = USER_METRICS;
  const [hidden, setHidden] = useState<string[]>(() =>
    USER_METRICS.filter((c) => c.defaultVisible === false).map((c) => c.id)
  );
  const columns = allColumns.filter((c) => !hidden.includes(c.id));

  const sorted = useMemo(() => {
    const key = sort as keyof UserStatistics;
    const list = [...users].sort((a, b) => {
      const av = Number(a[key] ?? 0);
      const bv = Number(b[key] ?? 0);
      if (av === bv) return a.userName.localeCompare(b.userName);
      return dir === "asc" ? av - bv : bv - av;
    });
    return list;
  }, [users, sort, dir]);

  const toggleColumn = (id: string) => {
    setHidden((prev) => (prev.includes(id) ? prev.filter((c) => c !== id) : [...prev, id]));
  };

  const renderSortIcon = (key: string) => {
    if (sort !== key) return <ArrowUpDown className="ml-1 h-3 w-3 opacity-40" />;
    return dir === "asc" ? (
      <ArrowUp className="ml-1 h-3 w-3" />
    ) : (
      <ArrowDown className="ml-1 h-3 w-3" />
    );
  };

  const totalsRecord = totals as unknown as Record<string, number>;

  return (
    <Card>
      <CardHeader className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <CardTitle>贡献者明细</CardTitle>
            <CardDescription>
              共 {users.length} 人 · 点击表头排序 · 点击行查看明细
            </CardDescription>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="relative w-full sm:w-64">
            <Search className="pointer-events-none absolute left-2 top-2.5 h-4 w-4 text-muted-foreground" />
            <Input
              value={search}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder="搜索用户"
              className="pl-8"
              aria-label="搜索用户"
            />
          </div>

          <div className="flex items-center gap-2">
            <Checkbox
              id="include-bots"
              checked={includeBots}
              onCheckedChange={(v) => onToggleBots(v === true)}
            />
            <Label htmlFor="include-bots" className="text-sm font-normal">
              包含 bot
            </Label>
          </div>

          <div className="flex items-center gap-2">
            <Checkbox
              id="include-self"
              checked={includeSelfReviews}
              onCheckedChange={(v) => onToggleSelfReviews(v === true)}
            />
            <Label htmlFor="include-self" className="text-sm font-normal">
              包含自评
            </Label>
          </div>

          <Popover>
            <PopoverTrigger asChild>
              <Button variant="outline" size="sm" className="ml-auto">
                <Columns3 className="mr-2 h-4 w-4" />
                列
              </Button>
            </PopoverTrigger>
            <PopoverContent className="max-h-80 w-56 overflow-y-auto" align="end">
              <div className="space-y-2">
                {allColumns.map((column) => (
                  <div key={column.id} className="flex items-center gap-2">
                    <Checkbox
                      id={`col-${column.id}`}
                      checked={!hidden.includes(column.id)}
                      onCheckedChange={() => toggleColumn(column.id)}
                    />
                    <Label htmlFor={`col-${column.id}`} className="text-sm font-normal">
                      {column.label}
                      {column.heuristic && (
                        <span className="ml-1 text-xs text-muted-foreground">（启发式）</span>
                      )}
                    </Label>
                  </div>
                ))}
              </div>
            </PopoverContent>
          </Popover>
        </div>
      </CardHeader>

      <CardContent>
        {loading ? (
          <div className="space-y-2">
            {Array.from({ length: 6 }).map((_, i) => (
              <Skeleton key={i} className="h-10 w-full" />
            ))}
          </div>
        ) : sorted.length === 0 ? (
          <Empty className="border-0 py-12">
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <Users />
              </EmptyMedia>
              <EmptyTitle>
                {emptyReason === "no-sync" && "还没有同步过数据"}
                {emptyReason === "no-activity" && "该区间内没有活动"}
                {emptyReason === "filtered" && "没有匹配的用户"}
                {emptyReason === "none" && "暂无数据"}
              </EmptyTitle>
              <EmptyDescription>
                {emptyReason === "no-sync" && "到「仓库」页点击同步后再回来看板。"}
                {emptyReason === "no-activity" && "换一个时间范围试试。"}
                {emptyReason === "filtered" && "调整搜索词或筛选条件。"}
              </EmptyDescription>
            </EmptyHeader>
          </Empty>
        ) : (
          <>
            {/* 桌面端表格 */}
            <div className="hidden md:block">
              <Table>
                <caption className="sr-only">贡献者活动量明细</caption>
                <TableHeader>
                  <TableRow>
                    <TableHead className="sticky left-0 z-10 w-10 bg-card">#</TableHead>
                    <TableHead className="sticky left-10 z-10 bg-card">用户</TableHead>
                    {columns.map((column) => (
                      <TableHead
                        key={column.id}
                        className="text-right"
                        aria-sort={
                          sort === column.id ? (dir === "asc" ? "ascending" : "descending") : "none"
                        }
                      >
                        <Tooltip>
                          <TooltipTrigger asChild>
                            <button
                              type="button"
                              className="inline-flex items-center whitespace-nowrap hover:text-foreground"
                              onClick={() => onSortChange(column.id)}
                            >
                              {column.label}
                              {renderSortIcon(column.id)}
                            </button>
                          </TooltipTrigger>
                          <TooltipContent className="max-w-xs text-xs">
                            <p className="font-medium">{column.formula}</p>
                            <p className="mt-1 text-muted-foreground">归属：{column.attribution}</p>
                            {column.excludes.length > 0 && (
                              <p className="mt-1 text-muted-foreground">
                                排除：{column.excludes.join("；")}
                              </p>
                            )}
                          </TooltipContent>
                        </Tooltip>
                      </TableHead>
                    ))}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {sorted.map((user, index) => (
                    <TableRow
                      key={user.userId}
                      className="cursor-pointer"
                      onClick={() => onSelectUser(user)}
                      tabIndex={0}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          onSelectUser(user);
                        }
                      }}
                    >
                      <TableCell className="sticky left-0 z-10 bg-card text-muted-foreground">
                        {index + 1}
                      </TableCell>
                      <TableCell className="sticky left-10 z-10 bg-card">
                        <div className="flex items-center gap-3">
                          <Avatar className="h-8 w-8">
                            <AvatarImage src={user.userAvatar ?? undefined} alt="" />
                            <AvatarFallback>{user.userName.charAt(0).toUpperCase()}</AvatarFallback>
                          </Avatar>
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 font-medium">
                              <span className="truncate">{user.userName}</span>
                              {user.isBot && <Badge variant="secondary">bot</Badge>}
                            </div>
                            {user.userRealName && (
                              <div className="truncate text-sm text-muted-foreground">
                                {user.userRealName}
                              </div>
                            )}
                          </div>
                        </div>
                      </TableCell>
                      {columns.map((column) => {
                        const value = (user as unknown as Record<string, number>)[column.id] ?? 0;
                        const isCode = column.id === "additions" || column.id === "deletions";
                        return (
                          <TableCell
                            key={column.id}
                            className={`text-right tabular-nums ${
                              column.id === "additions"
                                ? "text-positive"
                                : column.id === "deletions"
                                  ? "text-negative"
                                  : ""
                            }`}
                          >
                            {isCode
                              ? `${column.id === "additions" ? "+" : "-"}${formatNumber(value)}`
                              : formatNumber(value)}
                          </TableCell>
                        );
                      })}
                    </TableRow>
                  ))}
                </TableBody>
                <TableFooter>
                  <TableRow>
                    <TableCell className="sticky left-0 z-10 bg-muted" />
                    <TableCell className="sticky left-10 z-10 bg-muted font-medium">
                      合计（{totals.users} 人）
                    </TableCell>
                    {columns.map((column) => {
                      const value = totalsRecord[METRIC_TOTALS_KEY[column.id] ?? column.id] ?? 0;
                      return (
                        <TableCell key={column.id} className="text-right font-medium tabular-nums">
                          {column.id === "additions"
                            ? `+${formatNumber(value)}`
                            : column.id === "deletions"
                              ? `-${formatNumber(value)}`
                              : formatNumber(value)}
                        </TableCell>
                      );
                    })}
                  </TableRow>
                </TableFooter>
              </Table>
            </div>

            {/* 移动端卡片 */}
            <div className="space-y-3 md:hidden">
              {sorted.map((user, index) => (
                <button
                  key={user.userId}
                  type="button"
                  onClick={() => onSelectUser(user)}
                  className="w-full rounded-lg border p-3 text-left"
                >
                  <div className="flex items-center gap-2">
                    <span className="text-sm text-muted-foreground">{index + 1}</span>
                    <Avatar className="h-8 w-8">
                      <AvatarImage src={user.userAvatar ?? undefined} alt="" />
                      <AvatarFallback>{user.userName.charAt(0).toUpperCase()}</AvatarFallback>
                    </Avatar>
                    <span className="truncate font-medium">{user.userName}</span>
                    {user.isBot && <Badge variant="secondary">bot</Badge>}
                  </div>
                  <div className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1 text-sm">
                    {columns.slice(0, 6).map((column) => (
                      <div key={column.id} className="flex justify-between">
                        <span className="text-muted-foreground">{column.label}</span>
                        <span className="tabular-nums">
                          {formatNumber(
                            (user as unknown as Record<string, number>)[column.id] ?? 0
                          )}
                        </span>
                      </div>
                    ))}
                  </div>
                </button>
              ))}
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
}
