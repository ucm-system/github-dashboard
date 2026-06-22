import { NextRequest, NextResponse } from "next/server";
import { repositoryManager } from "@/storage/database";
import { updateRepositorySchema } from "@/storage/database";

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const repository = await repositoryManager.getRepositoryById(id);

    if (!repository) {
      return NextResponse.json(
        { error: "Repository not found", success: false },
        { status: 404 }
      );
    }

    // Remove token from response for security
    const { githubToken, ...safeRepository } = repository;

    return NextResponse.json({ data: { ...safeRepository, hasToken: !!githubToken }, success: true });
  } catch (error) {
    console.error("Error fetching repository:", error);
    return NextResponse.json(
      { error: "Failed to fetch repository", success: false },
      { status: 500 }
    );
  }
}

export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const body = await request.json();

    // Validate the request body
    const validatedData = updateRepositorySchema.parse(body);

    const updated = await repositoryManager.updateRepository(id, validatedData);

    if (!updated) {
      return NextResponse.json(
        { error: "Repository not found", success: false },
        { status: 404 }
      );
    }

    // Remove token from response for security
    const { githubToken, ...safeRepository } = updated;

    return NextResponse.json({ data: { ...safeRepository, hasToken: !!githubToken }, success: true });
  } catch (error) {
    console.error("Error updating repository:", error);
    return NextResponse.json(
      { error: "Failed to update repository", success: false },
      { status: 500 }
    );
  }
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const success = await repositoryManager.deleteRepository(id);

    if (!success) {
      return NextResponse.json(
        { error: "Repository not found", success: false },
        { status: 404 }
      );
    }

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("Error deleting repository:", error);
    return NextResponse.json(
      { error: "Failed to delete repository", success: false },
      { status: 500 }
    );
  }
}