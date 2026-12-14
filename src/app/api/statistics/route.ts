import { NextRequest, NextResponse } from "next/server";
import { aggregateRepositoryStats } from "@/storage/database/statistics";
import { TimeRangeError } from "@/lib/time-range";

/**
 * 区间统计（口径 v2）。
 *
 * 参数：
 *   repositoryId  必填
 *   from / to     仓库时区下的日历日 YYYY-MM-DD，区间为 [from, to] 含两端整天
 *                 （兼容旧参数名 startDate / endDate）
 *   days          滚动窗口；days=0 表示全量。from/to 优先
 *   includeBots / includeSelfReviews  默认 false
 *   trends / previous  默认 true（传 "0" 关闭）
 */
export async function GET(request: NextRequest) {
  const searchParams = request.nextUrl.searchParams;
  const repositoryId = searchParams.get("repositoryId");

  if (!repositoryId) {
    return NextResponse.json(
      { error: "repositoryId 不能为空", success: false },
      { status: 400 }
    );
  }

  const flag = (name: string, fallback: boolean) => {
    const raw = searchParams.get(name);
    if (raw === null) return fallback;
    return raw !== "0" && raw !== "false";
  };

  try {
    const data = await aggregateRepositoryStats(
      repositoryId,
      {
        from: searchParams.get("from") ?? searchParams.get("startDate"),
        to: searchParams.get("to") ?? searchParams.get("endDate"),
        days: searchParams.get("days"),
      },
      {
        includeBots: flag("includeBots", false),
        includeSelfReviews: flag("includeSelfReviews", false),
        withTrends: flag("trends", true),
        withPrevious: flag("previous", true),
      }
    );

    return NextResponse.json({ data, success: true });
  } catch (error) {
    if (error instanceof TimeRangeError) {
      return NextResponse.json({ error: error.message, success: false }, { status: 400 });
    }
    if (error instanceof Error && error.message === "仓库不存在") {
      return NextResponse.json({ error: error.message, success: false }, { status: 404 });
    }
    console.error("Error fetching statistics:", error);
    return NextResponse.json(
      { error: "统计失败", success: false },
      { status: 500 }
    );
  }
}
