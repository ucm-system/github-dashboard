import { NextRequest, NextResponse } from "next/server";
import { repositoryManager, userManager, rawDataManager } from "@/storage/database";
import { GitHubService } from "@/lib/github-service";

/**
 * Sync all active repositories
 * Called by CronJob or manual trigger
 */
export async function POST(request: NextRequest) {
  const startTime = Date.now();
  console.log(`[${new Date().toISOString()}] Starting sync all job...`);

  try {
    const body = await request.json().catch(() => ({}));
    const { days = 30, fullSync = false } = body;

    // Get all active repositories with tokens
    const repositories = await repositoryManager.getRepositories({ onlyActive: true });
    const activeRepos = repositories.filter(r => r.githubToken);

    if (activeRepos.length === 0) {
      return NextResponse.json({
        message: "No active repositories with tokens configured",
        synced: 0,
        success: true,
      });
    }

    const results: Array<{
      repository: string;
      commits?: number;
      prs?: number;
      issues?: number;
      error?: string;
      success: boolean;
    }> = [];

    for (const repo of activeRepos) {
      try {
        // Parse owner and repo from stored data
        const owner = repo.owner;
        const repoName = repo.name;

        // Calculate date range
        const startDate = fullSync ? new Date(0) : new Date(Date.now() - days * 24 * 60 * 60 * 1000);
        const endDate = new Date();

        // Initialize GitHub service
        const githubService = new GitHubService(repo.githubToken!);

        console.log(`[${new Date().toISOString()}] Syncing ${owner}/${repoName}...`);

        // Fetch commits
        const commits = await githubService.getCommits(owner, repoName, startDate, endDate);
        for (const commit of commits) {
          if (!commit.author) continue;

          const user = await userManager.upsertUser(commit.author.login, {
            githubDisplayName: commit.author.name || null,
            avatarUrl: commit.author.avatar_url || null,
          });

          await rawDataManager.upsertCommit({
            repositoryId: repo.id,
            userId: user.id,
            sha: commit.sha,
            message: commit.commit.message,
            authorName: commit.commit.author.name,
            authorEmail: commit.commit.author.email,
            commitDate: new Date(commit.commit.author.date),
          });
        }

        // Fetch pull requests
        const prs = await githubService.getPullRequests(owner, repoName, startDate, endDate, "all");
        for (const pr of prs) {
          const user = await userManager.upsertUser(pr.user.login, {
            githubDisplayName: pr.user.name || null,
            avatarUrl: pr.user.avatar_url || null,
          });

          let additions = 0, deletions = 0;
          let mergedByUserId: string | null = null;
          try {
            const prDetails = await githubService.getPullRequestDetails(owner, repoName, pr.number);
            additions = prDetails.additions || 0;
            deletions = prDetails.deletions || 0;
            if (prDetails.merged_by && prDetails.merged_by.login) {
              const merger = await userManager.upsertUser(prDetails.merged_by.login, {
                githubDisplayName: prDetails.merged_by.name || null,
                avatarUrl: prDetails.merged_by.avatar_url || null,
              });
              mergedByUserId = merger.id;
            }
          } catch {}

          const prState = pr.merged_at ? "merged" : pr.state;
          await rawDataManager.upsertPullRequest({
            repositoryId: repo.id,
            userId: user.id,
            prNumber: pr.number,
            state: prState,
            title: pr.title,
            additions,
            deletions,
            createdAt: new Date(pr.created_at),
            mergedAt: pr.merged_at ? new Date(pr.merged_at) : null,
            mergedByUserId,
            closedAt: pr.closed_at ? new Date(pr.closed_at) : null,
          });

          // Fetch reviews for this PR
          try {
            await rawDataManager.deleteReviewsByPR(repo.id, pr.number);
            const reviews = await githubService.getPullRequestReviews(owner, repoName, pr.number);
            for (const review of reviews) {
              const reviewUser = await userManager.upsertUser(review.user.login, {
                githubDisplayName: review.user.name || null,
                avatarUrl: review.user.avatar_url || null,
              });
              await rawDataManager.createPullRequestReview({
                repositoryId: repo.id,
                userId: reviewUser.id,
                prNumber: pr.number,
                state: review.state,
                body: review.body || null,
                submittedAt: new Date(review.submitted_at),
              });
            }
          } catch {}

          // Fetch commits belonging to this PR so we can detect modifications
          // made after a review (used for the "valid opinions" metric).
          try {
            const prCommits = await githubService.getPullRequestCommits(owner, repoName, pr.number);
            for (const c of prCommits) {
              if (!c.author) continue;
              const cUser = await userManager.upsertUser(c.author.login, {
                githubDisplayName: c.author.name || null,
                avatarUrl: c.author.avatar_url || null,
              });
              await rawDataManager.upsertCommit({
                repositoryId: repo.id,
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
            console.error(`[Sync] Error fetching commits for PR ${pr.number}:`, error);
          }
        }

        // Fetch issues
        const issues = await githubService.getIssues(owner, repoName, startDate, endDate);
        for (const issue of issues) {
          const user = await userManager.upsertUser(issue.user.login, {
            githubDisplayName: issue.user.name || null,
            avatarUrl: issue.user.avatar_url || null,
          });
          await rawDataManager.upsertIssue({
            repositoryId: repo.id,
            userId: user.id,
            issueNumber: issue.number,
            state: issue.state,
            title: issue.title,
            createdAt: new Date(issue.created_at),
            closedAt: issue.closed_at ? new Date(issue.closed_at) : null,
          });
        }

        results.push({
          repository: `${owner}/${repoName}`,
          commits: commits.length,
          prs: prs.length,
          issues: issues.length,
          success: true,
        });

        console.log(`[${new Date().toISOString()}] Completed ${owner}/${repoName}: ${commits.length} commits, ${prs.length} PRs, ${issues.length} issues`);
      } catch (error) {
        results.push({
          repository: `${repo.owner}/${repo.name}`,
          error: error instanceof Error ? error.message : "Unknown error",
          success: false,
        });
        console.error(`[${new Date().toISOString()}] Failed ${repo.owner}/${repo.name}:`, error);
      }
    }

    const duration = (Date.now() - startTime) / 1000;
    const successCount = results.filter(r => r.success).length;

    console.log(`[${new Date().toISOString()}] Sync completed: ${successCount}/${activeRepos.length} repos in ${duration}s`);

    return NextResponse.json({
      message: `Synced ${successCount}/${activeRepos.length} repositories in ${duration}s`,
      results,
      syncedAt: new Date().toISOString(),
      duration,
      success: true,
    });
  } catch (error) {
    console.error(`[${new Date().toISOString()}] Sync all failed:`, error);
    return NextResponse.json({
      error: error instanceof Error ? error.message : "Sync failed",
      success: false,
    }, { status: 500 });
  }
}