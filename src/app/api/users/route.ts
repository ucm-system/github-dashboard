import { NextRequest, NextResponse } from "next/server";
import { userManager } from "@/storage/database";

export async function GET(request: NextRequest) {
  try {
    const searchParams = request.nextUrl.searchParams;
    const search = searchParams.get("search") || undefined;
    const limit = Math.min(Number(searchParams.get("limit") ?? 100) || 100, 1000);
    const skip = Math.max(Number(searchParams.get("skip") ?? 0) || 0, 0);

    const users = await userManager.getUsers({ search, limit, skip });

    return NextResponse.json({ data: users, success: true });
  } catch (error) {
    console.error("Error fetching users:", error);
    return NextResponse.json(
      { error: "Failed to fetch users", success: false },
      { status: 500 }
    );
  }
}