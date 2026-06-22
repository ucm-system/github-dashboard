import { NextRequest, NextResponse } from "next/server";
import { rawDataManager } from "@/storage/database";

export async function GET(request: NextRequest) {
  try {
    const searchParams = request.nextUrl.searchParams;
    const repositoryId = searchParams.get("repositoryId");
    const days = searchParams.get("days");
    const startDateStr = searchParams.get("startDate");
    const endDateStr = searchParams.get("endDate");

    if (!repositoryId) {
      return NextResponse.json(
        { error: "Repository ID is required", success: false },
        { status: 400 }
      );
    }

    let startDate: Date | undefined;
    let endDate: Date | undefined;

    // Use custom date range if provided
    if (startDateStr && endDateStr) {
      startDate = new Date(startDateStr);
      endDate = new Date(endDateStr);
    }
    // Otherwise use days parameter
    else if (days) {
      const dayCount = parseInt(days, 10);
      if (!isNaN(dayCount)) {
        endDate = new Date();
        if (dayCount === 0) {
          // All Time: start from epoch
          startDate = new Date(0);
        } else {
          // Use milliseconds for accurate calculation
          startDate = new Date(Date.now() - dayCount * 24 * 60 * 60 * 1000);
        }
      }
    }

    // Calculate statistics from raw data
    const statistics = await rawDataManager.calculateStatistics(
      repositoryId,
      { startDate, endDate }
    );

    return NextResponse.json({ data: statistics, success: true });
  } catch (error) {
    console.error("Error fetching statistics:", error);
    return NextResponse.json(
      { error: "Failed to fetch statistics", success: false },
      { status: 500 }
    );
  }
}