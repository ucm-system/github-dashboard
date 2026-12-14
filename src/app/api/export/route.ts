import { NextRequest, NextResponse } from "next/server";
import { aggregateRepositoryStats } from "@/storage/database/statistics";
import { USER_METRICS, METRIC_TOTALS_KEY } from "@/lib/metrics/registry";
import { TimeRangeError } from "@/lib/time-range";

/**
 * CSV 导出。列直接取自指标注册表，和页面表格、Methodology 是同一份口径。
 */
export async function GET(request: NextRequest) {
  const searchParams = request.nextUrl.searchParams;
  const repositoryId = searchParams.get("repositoryId");
  const format = searchParams.get("format") || "csv";

  if (!repositoryId) {
    return NextResponse.json(
      { error: "repositoryId 不能为空", success: false },
      { status: 400 }
    );
  }
  if (format !== "csv") {
    return NextResponse.json(
      { error: "仅支持 csv", success: false },
      { status: 400 }
    );
  }

  const flag = (name: string, fallback: boolean) => {
    const raw = searchParams.get(name);
    if (raw === null) return fallback;
    return raw !== "0" && raw !== "false";
  };

  try {
    const stats = await aggregateRepositoryStats(
      repositoryId,
      {
        from: searchParams.get("from") ?? searchParams.get("startDate"),
        to: searchParams.get("to") ?? searchParams.get("endDate"),
        days: searchParams.get("days"),
      },
      {
        includeBots: flag("includeBots", false),
        includeSelfReviews: flag("includeSelfReviews", false),
        withTrends: false,
        withPrevious: false,
      }
    );

    const columns = USER_METRICS.filter((m) => m.defaultVisible !== false);
    const headers = ["用户", "姓名", ...columns.map((m) => m.label)];

    const rows = stats.users.map((user) => [
      user.userName,
      user.userRealName || "",
      ...columns.map((m) => (user as unknown as Record<string, number>)[m.id] ?? 0),
    ]);

    const totalsRow = [
      "合计",
      `${stats.totals.users} 人`,
      ...columns.map((m) => {
        const totals = stats.totals as unknown as Record<string, number>;
        return totals[METRIC_TOTALS_KEY[m.id] ?? m.id] ?? 0;
      }),
    ];

    const escapeCell = (cell: unknown) => `"${String(cell).replace(/"/g, '""')}"`;
    // UTF-8 BOM，避免 Excel 打开中文乱码
    const csv =
      "\uFEFF" +
      [headers, ...rows, totalsRow].map((row) => row.map(escapeCell).join(",")).join("\n");

    const rangeSlug =
      stats.meta.mode === "all" ? "all" : `${stats.meta.from}_${stats.meta.to}`;

    return new NextResponse(csv, {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="statistics-${rangeSlug}.csv"`,
      },
    });
  } catch (error) {
    if (error instanceof TimeRangeError) {
      return NextResponse.json({ error: error.message, success: false }, { status: 400 });
    }
    console.error("Error exporting statistics:", error);
    return NextResponse.json(
      { error: "导出失败", success: false },
      { status: 500 }
    );
  }
}
