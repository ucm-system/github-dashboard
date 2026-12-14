import { NextResponse } from "next/server";
import { getClient } from "@/storage/database/db";
import { LATEST_VERSION, getSchemaVersion } from "@/storage/database/migrations";

/**
 * 健康检查：探针用，不受鉴权保护（见 src/middleware.ts）。
 */
export async function GET() {
  try {
    const client = await getClient();
    const version = await getSchemaVersion(client);
    return NextResponse.json({
      status: version >= LATEST_VERSION ? "ok" : "migrating",
      schemaVersion: version,
      success: true,
    });
  } catch (error) {
    return NextResponse.json(
      { status: "error", error: error instanceof Error ? error.message : "unknown", success: false },
      { status: 500 }
    );
  }
}
