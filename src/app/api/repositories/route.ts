import { NextRequest, NextResponse } from "next/server";
import { repositoryManager } from "@/storage/database";
import { insertRepositorySchema } from "@/storage/database";

export async function GET(request: NextRequest) {
  try {
    const searchParams = request.nextUrl.searchParams;
    const onlyActive = searchParams.get("active") === "true";

    const repositories = await repositoryManager.getRepositories({
      onlyActive,
    });

    // Remove token from response for security
    const safeRepositories = repositories.map((repo) => {
      const { githubToken, ...safeRepo } = repo;
      return { ...safeRepo, hasToken: !!githubToken };
    });

    return NextResponse.json({ data: safeRepositories, success: true });
  } catch (error) {
    console.error("Error fetching repositories:", error);
    return NextResponse.json(
      { error: "Failed to fetch repositories", success: false },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();

    // Validate the request body
    const validatedData = insertRepositorySchema.parse(body);

    // Check if repository URL already exists
    const existing = await repositoryManager.getRepositoryByUrl(
      validatedData.url
    );
    if (existing) {
      return NextResponse.json(
        { error: "Repository URL already exists", success: false },
        { status: 400 }
      );
    }

    const repository = await repositoryManager.createRepository(validatedData);

    // Remove token from response for security
    const { githubToken, ...safeRepository } = repository;

    return NextResponse.json({ data: { ...safeRepository, hasToken: !!githubToken }, success: true });
  } catch (error) {
    console.error("Error creating repository:", error);
    return NextResponse.json(
      { error: "Failed to create repository", success: false },
      { status: 500 }
    );
  }
}