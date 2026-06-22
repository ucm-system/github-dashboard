import { NextRequest, NextResponse } from "next/server";
import { repositoryManager, userManager, rawDataManager } from "@/storage/database";
import { GitHubService } from "@/lib/github-service";

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const { repositoryId, days = 30, startDate: startDateStr, endDate: endDateStr, fullSync = false } = body;

    if (!repositoryId) {
      return NextResponse.json(
        { error: "Repository ID is required", success: false },
        { status: 400 }
      );
    }

    // Get repository
    const repository = await repositoryManager.getRepositoryById(repositoryId);
    if (!repository) {
      return NextResponse.json(
        { error: "Repository not found", success: false },
        { status: 404 }
      );
    }

    // Check if repository has a token
    if (!repository.githubToken) {
      return NextResponse.json(
        { error: "GitHub Token not configured for this repository", success: false },
        { status: 400 }
      );
    }

    // Parse owner and repo from URL
    const urlParts = repository.url.replace(/\/$/, "").split("/");
    const owner = urlParts[urlParts.length - 2];
    const repo = urlParts[urlParts.length - 1];

    // Calculate date range
    let startDate: Date;
    let endDate: Date;

    if (startDateStr && endDateStr) {
      startDate = new Date(startDateStr);
      endDate = new Date(endDateStr);
    } else if (days === 0 || fullSync) {
      // Full sync - fetch all historical data
      startDate = new Date(0); // Epoch
      endDate = new Date();
    } else {
      endDate = new Date();
      // Use milliseconds for accurate calculation
      startDate = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
    }

    // Initialize GitHub service with repository's token
    const githubService = new GitHubService(repository.githubToken);

    console.log(`Starting full sync for ${owner}/${repo} from ${startDate} to ${endDate}`);

    // Fetch commits
    console.log(`Fetching commits...`);
    const commits = await githubService.getCommits(owner, repo, startDate, endDate);
    console.log(`Found ${commits.length} commits`);

    for (const commit of commits) {
      if (!commit.author) continue;

      // Upsert user
      const user = await userManager.upsertUser(commit.author.login, {
        githubDisplayName: commit.author.name,
        realName: commit.author.name,
        avatarUrl: commit.author.avatar_url,
      });

      // Store commit
      await rawDataManager.upsertCommit({
        repositoryId,
        userId: user.id,
        sha: commit.sha,
        message: commit.commit.message,
        authorName: commit.commit.author.name,
        authorEmail: commit.commit.author.email,
        commitDate: new Date(commit.commit.author.date),
      });
    }

    // Fetch pull requests
    console.log(`Fetching pull requests...`);
    const prs = await githubService.getPullRequests(owner, repo, startDate, endDate, "all");
    console.log(`Found ${prs.length} pull requests`);

    for (const pr of prs) {
      // Upsert user
      const user = await userManager.upsertUser(pr.user.login, {
        githubDisplayName: pr.user.name,
        realName: pr.user.name,
        avatarUrl: pr.user.avatar_url,
      });

      // Get PR details for additions/deletions and the merger (merged_by)
      let additions = 0;
      let deletions = 0;
      let mergedByUser: { id: string } | null = null;
      try {
        const prDetails = await githubService.getPullRequestDetails(owner, repo, pr.number);
        additions = prDetails.additions || 0;
        deletions = prDetails.deletions || 0;
        if (prDetails.merged_by && prDetails.merged_by.login) {
          const merger = await userManager.upsertUser(prDetails.merged_by.login, {
            githubDisplayName: prDetails.merged_by.name || null,
            realName: prDetails.merged_by.name || null,
            avatarUrl: prDetails.merged_by.avatar_url || null,
          });
          mergedByUser = merger;
        }
      } catch (error) {
        console.error(`Error fetching details for PR #${pr.number}:`, error);
      }

      // Store pull request
      // Determine the correct state based on merged_at
      // GitHub API state only returns "open" or "closed", but merged PRs should be stored as "merged"
      const prState = pr.merged_at ? "merged" : pr.state;

      await rawDataManager.upsertPullRequest({
        repositoryId,
        userId: user.id,
        prNumber: pr.number,
        state: prState,
        title: pr.title,
        additions,
        deletions,
        createdAt: new Date(pr.created_at),
        mergedAt: pr.merged_at ? new Date(pr.merged_at) : null,
        mergedByUserId: mergedByUser ? mergedByUser.id : null,
        closedAt: pr.closed_at ? new Date(pr.closed_at) : null,
      });

      // Fetch reviews for this PR
      try {
        // Delete old reviews for this PR to avoid duplicates
        await rawDataManager.deleteReviewsByPR(repositoryId, pr.number);

        const reviews = await githubService.getPullRequestReviews(owner, repo, pr.number);
        for (const review of reviews) {
          const reviewUser = await userManager.upsertUser(review.user.login, {
            githubDisplayName: review.user.name,
            realName: review.user.name,
            avatarUrl: review.user.avatar_url,
          });

          await rawDataManager.createPullRequestReview({
            repositoryId,
            userId: reviewUser.id,
            prNumber: pr.number,
            state: review.state,
            body: review.body,
            submittedAt: new Date(review.submitted_at),
          });
        }
      } catch (error) {
        console.error(`Error fetching reviews for PR #${pr.number}:`, error);
      }

      // Fetch commits belonging to this PR so we can detect modifications made
      // after a review (used for the "valid opinions" metric).
      try {
        const prCommits = await githubService.getPullRequestCommits(owner, repo, pr.number);
        for (const c of prCommits) {
          if (!c.author) continue;
          const cUser = await userManager.upsertUser(c.author.login, {
            githubDisplayName: c.author.name,
            realName: c.author.name,
            avatarUrl: c.author.avatar_url,
          });

          await rawDataManager.upsertCommit({
            repositoryId,
            userId: cUser.id,
            sha: c.sha,
            message: c.commit.message,
            authorName: c.commit.author.name,
            authorEmail: c.commit.author.email,
            commitDate: new Date(c.commit.author.date),
            prNumber: pr.number,
          });
        }
      } catch (error) {
        console.error(`Error fetching commits for PR #${pr.number}:`, error);
      }
    }

    // Fetch issues
    console.log(`Fetching issues...`);
    const issues = await githubService.getIssues(owner, repo, startDate, endDate);
    console.log(`Found ${issues.length} issues`);

    for (const issue of issues) {
      // Upsert user
      const user = await userManager.upsertUser(issue.user.login, {
        githubDisplayName: issue.user.name,
        realName: issue.user.name,
        avatarUrl: issue.user.avatar_url,
      });

      // Store issue
      await rawDataManager.upsertIssue({
        repositoryId,
        userId: user.id,
        issueNumber: issue.number,
        state: issue.state,
        title: issue.title,
        createdAt: new Date(issue.created_at),
        closedAt: issue.closed_at ? new Date(issue.closed_at) : null,
      });
    }

    console.log(`Sync completed for ${owner}/${repo}`);

    return NextResponse.json({
      data: {
        commits: commits.length,
        pullRequests: prs.length,
        issues: issues.length,
        startDate,
        endDate,
      },
      success: true,
    });
  } catch (error) {
    console.error("Error refreshing statistics:", error);
    return NextResponse.json(
      {
        error: error instanceof Error ? error.message : "Failed to refresh statistics",
        success: false,
      },
      { status: 500 }
    );
  }
}