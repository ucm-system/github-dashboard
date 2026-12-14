import type { GitHubClient } from "./github-client";

/**
 * GraphQL 批量查询。
 *
 * REST 的老做法是每个 PR 发 3 个请求（详情 / reviews / commits），237 个 PR 就是 ~711 次串行请求。
 * GraphQL 一次可以取 50–100 个 PR 的全部字段，实测一页 100 个 PR（含 reviews + commits）成本约 2 点，
 * 远低于 5000 点/小时的限额。
 */

export interface GqlActor {
  login: string;
  avatarUrl: string | null;
  __typename: string; // User | Bot | Organization | Mannequin | EnterpriseUserAccount
  databaseId: number | null;
}

export interface GqlReview {
  databaseId: number | null;
  state: string;
  submittedAt: string | null;
  body: string | null;
  author: GqlActor | null;
}

export interface GqlCommit {
  oid: string;
  messageHeadline: string;
  committedDate: string;
  author: {
    name: string | null;
    email: string | null;
    date: string | null;
    user: GqlActor | null;
  } | null;
  parents: { totalCount: number };
}

export interface GqlPullRequest {
  id: string;
  number: number;
  state: "OPEN" | "CLOSED" | "MERGED";
  title: string | null;
  createdAt: string;
  updatedAt: string;
  mergedAt: string | null;
  closedAt: string | null;
  additions: number;
  deletions: number;
  changedFiles: number;
  isDraft: boolean;
  author: GqlActor | null;
  mergedBy: GqlActor | null;
  reviews: {
    totalCount: number;
    pageInfo: { hasNextPage: boolean; endCursor: string | null };
    nodes: GqlReview[];
  };
  commits: {
    totalCount: number;
    pageInfo: { hasNextPage: boolean; endCursor: string | null };
    nodes: Array<{ commit: GqlCommit }>;
  };
}

interface PageInfo {
  hasNextPage: boolean;
  endCursor: string | null;
}

// Actor 是接口，databaseId 只存在于具体类型上，必须用 inline fragment 取。
const ACTOR_FIELDS = `
  login
  avatarUrl
  __typename
  ... on User { databaseId }
  ... on Bot { databaseId }
  ... on Organization { databaseId }
`;

// commit.author.user 是具体的 User 类型，可以直接取 databaseId。
const USER_FIELDS = `
  login
  avatarUrl
  __typename
  databaseId
`;

const PR_FIELDS = `
  id
  number
  state
  title
  createdAt
  updatedAt
  mergedAt
  closedAt
  additions
  deletions
  changedFiles
  isDraft
  author { ${ACTOR_FIELDS} }
  mergedBy { ${ACTOR_FIELDS} }
  reviews(first: 100) {
    totalCount
    pageInfo { hasNextPage endCursor }
    nodes {
      databaseId
      state
      submittedAt
      body
      author { ${ACTOR_FIELDS} }
    }
  }
  commits(first: 100) {
    totalCount
    pageInfo { hasNextPage endCursor }
    nodes {
      commit {
        oid
        messageHeadline
        committedDate
        author {
          name
          email
          date
          user { ${USER_FIELDS} }
        }
        parents { totalCount }
      }
    }
  }
`;

const PULL_REQUESTS_QUERY = `
query RepoPullRequests($owner: String!, $name: String!, $first: Int!, $cursor: String, $states: [PullRequestState!]) {
  repository(owner: $owner, name: $name) {
    pullRequests(first: $first, after: $cursor, states: $states, orderBy: { field: UPDATED_AT, direction: DESC }) {
      pageInfo { hasNextPage endCursor }
      nodes { ${PR_FIELDS} }
    }
  }
  rateLimit { cost remaining limit resetAt }
}
`;

const PR_REVIEWS_PAGE_QUERY = `
query PullRequestReviews($id: ID!, $cursor: String) {
  node(id: $id) {
    ... on PullRequest {
      reviews(first: 100, after: $cursor) {
        pageInfo { hasNextPage endCursor }
        nodes {
          databaseId
          state
          submittedAt
          body
          author { ${ACTOR_FIELDS} }
        }
      }
    }
  }
  rateLimit { cost remaining limit resetAt }
}
`;

const PR_COMMITS_PAGE_QUERY = `
query PullRequestCommits($id: ID!, $cursor: String) {
  node(id: $id) {
    ... on PullRequest {
      commits(first: 100, after: $cursor) {
        pageInfo { hasNextPage endCursor }
        nodes {
          commit {
            oid
            messageHeadline
            committedDate
            author {
              name
              email
              date
              user { ${USER_FIELDS} }
            }
            parents { totalCount }
          }
        }
      }
    }
  }
  rateLimit { cost remaining limit resetAt }
}
`;

export interface PullRequestPage {
  pullRequests: GqlPullRequest[];
  pageInfo: PageInfo;
}

export async function fetchPullRequestsPage(
  client: GitHubClient,
  owner: string,
  name: string,
  options: { cursor?: string | null; first?: number; states?: Array<"OPEN" | "CLOSED" | "MERGED"> } = {}
): Promise<PullRequestPage> {
  const data = await client.graphql<{
    repository: {
      pullRequests: { pageInfo: PageInfo; nodes: GqlPullRequest[] };
    };
  }>(PULL_REQUESTS_QUERY, {
    owner,
    name,
    first: options.first ?? 50,
    cursor: options.cursor ?? null,
    states: options.states ?? null,
  });

  return {
    pullRequests: data.repository.pullRequests.nodes,
    pageInfo: data.repository.pullRequests.pageInfo,
  };
}

/** 补齐超过 100 条的 reviews。 */
export async function fetchRemainingReviews(
  client: GitHubClient,
  pr: GqlPullRequest
): Promise<GqlReview[]> {
  const extra: GqlReview[] = [];
  let cursor = pr.reviews.pageInfo.endCursor;
  let hasNext = pr.reviews.pageInfo.hasNextPage;

  while (hasNext && cursor) {
    const data = await client.graphql<{
      node: { reviews: { pageInfo: PageInfo; nodes: GqlReview[] } };
    }>(PR_REVIEWS_PAGE_QUERY, { id: pr.id, cursor });

    extra.push(...data.node.reviews.nodes);
    hasNext = data.node.reviews.pageInfo.hasNextPage;
    cursor = data.node.reviews.pageInfo.endCursor;
  }

  return extra;
}

/** 补齐超过 100 个的 PR commits。 */
export async function fetchRemainingCommits(
  client: GitHubClient,
  pr: GqlPullRequest
): Promise<GqlCommit[]> {
  const extra: GqlCommit[] = [];
  let cursor = pr.commits.pageInfo.endCursor;
  let hasNext = pr.commits.pageInfo.hasNextPage;

  while (hasNext && cursor) {
    const data = await client.graphql<{
      node: { commits: { pageInfo: PageInfo; nodes: Array<{ commit: GqlCommit }> } };
    }>(PR_COMMITS_PAGE_QUERY, { id: pr.id, cursor });

    extra.push(...data.node.commits.nodes.map((n) => n.commit));
    hasNext = data.node.commits.pageInfo.hasNextPage;
    cursor = data.node.commits.pageInfo.endCursor;
  }

  return extra;
}

export function isBotActor(actor: GqlActor | null | undefined): boolean {
  return actor?.__typename === "Bot";
}
