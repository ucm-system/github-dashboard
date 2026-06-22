import { ProxyAgent, setGlobalDispatcher } from "undici";

// Setup global proxy agent from environment variables (runs once at import)
const httpsProxy = process.env.HTTPS_PROXY || process.env.https_proxy;
const httpProxy = process.env.HTTP_PROXY || process.env.http_proxy;
const proxyUrl = httpsProxy || httpProxy;

// Check if SSL verification should be disabled (for self-signed certs)
const sslVerify = process.env.SSL_VERIFY !== "false";

if (proxyUrl) {
  console.log(`[Proxy] Using proxy: ${proxyUrl}`);
  console.log(`[Proxy] SSL verify: ${sslVerify}`);
  setGlobalDispatcher(new ProxyAgent({
    uri: proxyUrl,
    requestTls: {
      rejectUnauthorized: sslVerify,
    },
  }));
}

interface GitHubUser {
  login: string;
  avatar_url: string;
  name?: string;
  html_url: string;
}

interface GitHubCommit {
  sha: string;
  commit: {
    message: string;
    author: {
      name: string;
      email: string;
      date: string;
    };
  };
  author: GitHubUser | null;
}

interface GitHubPR {
  id: number;
  number: number;
  state: string;
  user: GitHubUser;
  created_at: string;
  merged_at: string | null;
  closed_at: string | null;
  title: string;
  additions: number;
  deletions: number;
}

interface GitHubReview {
  id: number;
  user: GitHubUser;
  state: string;
  submitted_at: string;
  body: string;
}

interface GitHubIssue {
  id: number;
  number: number;
  user: GitHubUser;
  state: string;
  created_at: string;
  closed_at: string | null;
  title: string;
}

interface RepositoryStats {
  users: Map<
    string,
    {
      login: string;
      displayName?: string;
      avatarUrl: string;
      realName?: string;
      commitCount: number;
      prOpenCount: number;
      prMergedCount: number;
      prClosedCount: number;
      reviewCount: number;
      issueCount: number;
      issueCommentsCount: number;
      additions: number;
      deletions: number;
    }
  >;
}

export class GitHubService {
  private token: string;

  constructor(token: string) {
    this.token = token;
  }

  private async fetchGitHubAPI(url: string): Promise<Response> {
    const response = await fetch(url, {
      headers: {
        Authorization: `Bearer ${this.token}`,
        Accept: "application/vnd.github.v3+json",
      },
    });

    if (!response.ok) {
      const errorText = await response.text();
      throw new Error(
        `GitHub API error: ${response.status} ${response.statusText} - ${errorText}`
      );
    }

    return response;
  }

  private async fetchAllPages<T>(url: string): Promise<T[]> {
    const items: T[] = [];
    let nextUrl: string | null = url;

    while (nextUrl) {
      const response = await this.fetchGitHubAPI(nextUrl);
      const data: T[] = await response.json();
      items.push(...data);

      // Check for pagination
      const linkHeader = response.headers.get("link");
      nextUrl = null;

      if (linkHeader) {
        const nextLink = linkHeader
          .split(",")
          .find((link) => link.includes('rel="next"'));
        if (nextLink) {
          const match = nextLink.match(/<([^>]+)>/);
          if (match) {
            nextUrl = match[1];
          }
        }
      }
    }

    return items;
  }

  async getRepositoryInfo(owner: string, repo: string): Promise<any> {
    const url = `https://api.github.com/repos/${owner}/${repo}`;
    const response = await this.fetchGitHubAPI(url);
    return response.json();
  }

  async getCommits(
    owner: string,
    repo: string,
    since?: Date,
    until?: Date
  ): Promise<GitHubCommit[]> {
    let url = `https://api.github.com/repos/${owner}/${repo}/commits?per_page=100`;

    // Only add date parameters if they're not epoch (all time)
    if (since && since.getTime() !== 0) {
      url += `&since=${since.toISOString()}`;
    }
    if (until) {
      url += `&until=${until.toISOString()}`;
    }

    return this.fetchAllPages<GitHubCommit>(url);
  }

  async getPullRequests(
    owner: string,
    repo: string,
    since?: Date,
    until?: Date,
    state: "all" | "open" | "closed" = "all"
  ): Promise<GitHubPR[]> {
    let url = `https://api.github.com/repos/${owner}/${repo}/pulls?state=${state}&per_page=100`;

    // GitHub doesn't support date filtering for PRs in the same way
    // We'll filter manually after fetching

    const prs = await this.fetchAllPages<GitHubPR>(url);

    // Only filter if we have a valid date range (not epoch for since)
    return prs.filter((pr) => {
      const prDate = new Date(pr.created_at);
      if (since && since.getTime() !== 0 && prDate < since) return false;
      if (until && prDate > until) return false;
      return true;
    });
  }

  async getPullRequestDetails(
    owner: string,
    repo: string,
    prNumber: number
  ): Promise<any> {
    const url = `https://api.github.com/repos/${owner}/${repo}/pulls/${prNumber}`;
    const response = await this.fetchGitHubAPI(url);
    return response.json();
  }

  async getPullRequestReviews(
    owner: string,
    repo: string,
    prNumber: number
  ): Promise<GitHubReview[]> {
    const url = `https://api.github.com/repos/${owner}/${repo}/pulls/${prNumber}/reviews?per_page=100`;
    return this.fetchAllPages<GitHubReview>(url);
  }

  async getPullRequestCommits(
    owner: string,
    repo: string,
    prNumber: number
  ): Promise<GitHubCommit[]> {
    const url = `https://api.github.com/repos/${owner}/${repo}/pulls/${prNumber}/commits?per_page=100`;
    return this.fetchAllPages<GitHubCommit>(url);
  }

  async getIssues(
    owner: string,
    repo: string,
    since?: Date,
    until?: Date
  ): Promise<GitHubIssue[]> {
    let url = `https://api.github.com/repos/${owner}/${repo}/issues?state=all&per_page=100`;

    // GitHub doesn't support date filtering for issues in the same way
    // We'll filter manually after fetching

    const issues = await this.fetchAllPages<GitHubIssue>(url);

    // Filter out pull requests (GitHub returns them as issues)
    const filteredIssues = issues.filter((issue) => !("pull_request" in issue));

    // Only filter if we have a valid date range (not epoch for since)
    return filteredIssues.filter((issue) => {
      const issueDate = new Date(issue.created_at);
      if (since && since.getTime() !== 0 && issueDate < since) return false;
      if (until && issueDate > until) return false;
      return true;
    });
  }

  async getIssueComments(
    owner: string,
    repo: string,
    issueNumber: number
  ): Promise<any[]> {
    const url = `https://api.github.com/repos/${owner}/${repo}/issues/${issueNumber}/comments?per_page=100`;
    return this.fetchAllPages(url);
  }

  async calculateStats(
    owner: string,
    repo: string,
    since?: Date,
    until?: Date
  ): Promise<RepositoryStats> {
    const stats: RepositoryStats = {
      users: new Map(),
    };

    // Get commits
    console.log(`[GitHub] Fetching commits (${since ? `since ${since.toISOString()}` : 'all time'}${until ? ` until ${until.toISOString()}` : ''})...`);
    const commits = await this.getCommits(owner, repo, since, until);
    console.log(`[GitHub] Found ${commits.length} commits`);
    for (const commit of commits) {
      if (!commit.author) continue;

      const login = commit.author.login;
      if (!stats.users.has(login)) {
        stats.users.set(login, {
          login,
          displayName: commit.author.name,
          avatarUrl: commit.author.avatar_url,
          realName: commit.author.name,
          commitCount: 0,
          prOpenCount: 0,
          prMergedCount: 0,
          prClosedCount: 0,
          reviewCount: 0,
          issueCount: 0,
          issueCommentsCount: 0,
          additions: 0,
          deletions: 0,
        });
      }

      const user = stats.users.get(login)!;
      user.commitCount++;
    }

    // Get PRs
    console.log(`[GitHub] Fetching PRs (${since ? `since ${since.toISOString()}` : 'all time'}${until ? ` until ${until.toISOString()}` : ''})...`);
    const prs = await this.getPullRequests(owner, repo, since, until, "all");
    console.log(`[GitHub] Found ${prs.length} PRs`);
    let totalAdditions = 0;
    let totalDeletions = 0;

    for (const pr of prs) {
      const login = pr.user.login;

      // Get PR details to fetch additions and deletions
      let additions = 0;
      let deletions = 0;
      try {
        console.log(`[GitHub] Fetching details for PR #${pr.number}...`);
        const prDetails = await this.getPullRequestDetails(owner, repo, pr.number);
        console.log(`[GitHub] PR #${pr.number} details:`, JSON.stringify({ number: pr.number, additions: prDetails.additions, deletions: prDetails.deletions }));
        additions = prDetails.additions || 0;
        deletions = prDetails.deletions || 0;
        totalAdditions += additions;
        totalDeletions += deletions;
      } catch (error) {
        console.error(`[GitHub] Error fetching details for PR ${pr.number}:`, error);
      }

      if (!stats.users.has(login)) {
        stats.users.set(login, {
          login,
          displayName: pr.user.name,
          avatarUrl: pr.user.avatar_url,
          realName: pr.user.name,
          commitCount: 0,
          prOpenCount: 0,
          prMergedCount: 0,
          prClosedCount: 0,
          reviewCount: 0,
          issueCount: 0,
          issueCommentsCount: 0,
          additions: 0,
          deletions: 0,
        });
      }

      const user = stats.users.get(login)!;
      if (pr.state === "open") {
        user.prOpenCount++;
      } else if (pr.merged_at) {
        user.prMergedCount++;
      } else if (pr.state === "closed") {
        user.prClosedCount++;
      }

      // Track additions and deletions
      user.additions += additions;
      user.deletions += deletions;
      console.log(`[GitHub] User ${login} accumulated: +${user.additions} -${user.deletions}`);
    }

    console.log(`[GitHub] Total PR additions: ${totalAdditions}, Total PR deletions: ${totalDeletions}`);

    // Get PR reviews
    console.log(`[GitHub] Fetching PR reviews for ${prs.length} PRs...`);
    let reviewCount = 0;
    for (const pr of prs) {
      try {
        const reviews = await this.getPullRequestReviews(owner, repo, pr.number);
        reviewCount += reviews.length;
        for (const review of reviews) {
          const login = review.user.login;
          if (!stats.users.has(login)) {
            stats.users.set(login, {
              login,
              displayName: review.user.name,
              avatarUrl: review.user.avatar_url,
              realName: review.user.name,
              commitCount: 0,
              prOpenCount: 0,
              prMergedCount: 0,
              prClosedCount: 0,
              reviewCount: 0,
              issueCount: 0,
              issueCommentsCount: 0,
              additions: 0,
              deletions: 0,
            });
          }

          const user = stats.users.get(login)!;
          // Count only APPROVED, CHANGES_REQUESTED, and COMMENTED
          if (
            ["APPROVED", "CHANGES_REQUESTED", "COMMENTED"].includes(
              review.state
            )
          ) {
            user.reviewCount++;
          }
        }
      } catch (error) {
        console.error(`[GitHub] Error fetching reviews for PR ${pr.number}:`, error);
      }
    }
    console.log(`[GitHub] Found ${reviewCount} total reviews`);

    // Get issues and issue comments
    console.log(`[GitHub] Fetching issues (${since ? `since ${since.toISOString()}` : 'all time'}${until ? ` until ${until.toISOString()}` : ''})...`);
    const issues = await this.getIssues(owner, repo, since, until);
    console.log(`[GitHub] Found ${issues.length} issues`);
    for (const issue of issues) {
      const login = issue.user.login;
      if (!stats.users.has(login)) {
        stats.users.set(login, {
          login,
          displayName: issue.user.name,
          avatarUrl: issue.user.avatar_url,
          realName: issue.user.name,
          commitCount: 0,
          prOpenCount: 0,
          prMergedCount: 0,
          prClosedCount: 0,
          reviewCount: 0,
          issueCount: 0,
          issueCommentsCount: 0,
          additions: 0,
          deletions: 0,
        });
      }

      const user = stats.users.get(login)!;
      if (issue.state === "open") {
        user.issueCount++;
      }

      // Get issue comments
      try {
        const comments = await this.getIssueComments(owner, repo, issue.number);
        for (const comment of comments) {
          const commentLogin = comment.user.login;
          if (!stats.users.has(commentLogin)) {
            stats.users.set(commentLogin, {
              login: commentLogin,
              displayName: comment.user.name,
              avatarUrl: comment.user.avatar_url,
              realName: comment.user.name,
              commitCount: 0,
              prOpenCount: 0,
              prMergedCount: 0,
              prClosedCount: 0,
              reviewCount: 0,
              issueCount: 0,
              issueCommentsCount: 0,
              additions: 0,
              deletions: 0,
            });
          }

          const commentUser = stats.users.get(commentLogin)!;
          commentUser.issueCommentsCount++;
        }
      } catch (error) {
        console.error(`[GitHub] Error fetching comments for issue ${issue.number}:`, error);
      }
    }

    console.log(`[GitHub] Total unique users: ${stats.users.size}`);
    return stats;
  }
}