import { NextRequest, NextResponse } from "next/server";
import { rawDataManager } from "@/storage/database";

export async function GET(request: NextRequest) {
  try {
    const searchParams = request.nextUrl.searchParams;
    const repositoryId = searchParams.get("repositoryId");
    const format = searchParams.get("format") || "csv";
    const days = searchParams.get("days");
    const startDateStr = searchParams.get("startDate");
    const endDateStr = searchParams.get("endDate");

    if (!repositoryId) {
      return NextResponse.json(
        { error: "Repository ID is required", success: false },
        { status: 400 }
      );
    }

    // Parse time range parameters
    let startDate: Date | undefined;
    let endDate: Date | undefined;

    if (startDateStr && endDateStr) {
      startDate = new Date(startDateStr);
      endDate = new Date(endDateStr);
    } else if (days) {
      const dayCount = parseInt(days, 10);
      if (!isNaN(dayCount)) {
        endDate = new Date();
        if (dayCount === 0) {
          startDate = new Date(0);
        } else {
          startDate = new Date(Date.now() - dayCount * 24 * 60 * 60 * 1000);
        }
      }
    }

    const statistics = await rawDataManager.calculateStatistics(
      repositoryId,
      { startDate, endDate }
    );

    if (format === "csv") {
      // Generate CSV
      const headers = [
        "User",
        "Display Name",
        "Real Name",
        "Commits",
        "PR Open",
        "PR Merged",
        "PR Closed",
        "Reviews",
        "Valid Reviews",
        "Approvals",
        "Merges",
        "Issues",
        "Additions",
        "Deletions",
      ];

      const rows = statistics.map((stat) => [
        stat.userName,
        stat.userRealName || stat.userName || "",
        stat.userRealName || "",
        stat.commitCount,
        stat.prOpenCount,
        stat.prMergedCount,
        stat.prClosedCount,
        stat.reviewCount,
        stat.validReviewCount,
        stat.approvalCount,
        stat.mergeCount,
        stat.issueCount,
        stat.additions,
        stat.deletions,
      ]);

      // Add UTF-8 BOM for Excel compatibility with Chinese characters
      const BOM = "\uFEFF";
      const csvContent = BOM + [headers, ...rows]
        .map((row) => row.map((cell) => `"${cell}"`).join(","))
        .join("\n");

      return new NextResponse(csvContent, {
        headers: {
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": `attachment; filename="statistics-${repositoryId}-${Date.now()}.csv"`,
        },
      });
    }

    return NextResponse.json(
      { error: "Unsupported format", success: false },
      { status: 400 }
    );
  } catch (error) {
    console.error("Error exporting statistics:", error);
    return NextResponse.json(
      { error: "Failed to export statistics", success: false },
      { status: 500 }
    );
  }
}