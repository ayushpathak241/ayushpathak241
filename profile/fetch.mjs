// Reads public GitHub data for the configured user into profile/data/github.json.
import { mkdir, readFile, writeFile } from 'node:fs/promises';

const token = process.env.GITHUB_TOKEN;
if (!token) {
  console.log('No GITHUB_TOKEN set: skipping fetch. Cards will use sample data.');
  process.exit(0);
}

const { username } = JSON.parse(await readFile(new URL('config.json', import.meta.url)));

async function graphql(query, variables) {
  const res = await fetch('https://api.github.com/graphql', {
    method: 'POST',
    headers: { authorization: `bearer ${token}`, 'user-agent': 'profile-cards' },
    body: JSON.stringify({ query, variables }),
  });
  const body = await res.json();
  if (!res.ok || body.errors) throw new Error(`GitHub API: ${JSON.stringify(body.errors ?? body)}`);
  return body.data;
}

const { user } = await graphql(
  `query($login: String!) {
    user(login: $login) {
      followers { totalCount }
      pullRequests { totalCount }
      issues { totalCount }
      contributionsCollection {
        totalCommitContributions
        contributionCalendar {
          totalContributions
          weeks { contributionDays { date contributionCount contributionLevel } }
        }
      }
    }
  }`,
  { login: username },
);

const repos = [];
let cursor = null;
let total = 0;
do {
  const data = await graphql(
    `query($login: String!, $cursor: String) {
      user(login: $login) {
        repositories(first: 100, after: $cursor, ownerAffiliations: OWNER, isFork: false, privacy: PUBLIC) {
          totalCount
          pageInfo { hasNextPage endCursor }
          nodes { name stargazerCount languages(first: 20) { edges { size node { name } } } }
        }
      }
    }`,
    { login: username, cursor },
  );
  const page = data.user.repositories;
  repos.push(...page.nodes);
  total = page.totalCount;
  cursor = page.pageInfo.hasNextPage ? page.pageInfo.endCursor : null;
} while (cursor);

const languages = {};
for (const repo of repos) {
  // The profile repo holds this card generator, so it is not counted.
  if (repo.name.toLowerCase() === username.toLowerCase()) continue;
  for (const { size, node } of repo.languages.edges) languages[node.name] = (languages[node.name] ?? 0) + size;
}

const calendar = user.contributionsCollection.contributionCalendar;
const levels = ['NONE', 'FIRST_QUARTILE', 'SECOND_QUARTILE', 'THIRD_QUARTILE', 'FOURTH_QUARTILE'];
const result = {
  stats: {
    commits: user.contributionsCollection.totalCommitContributions,
    prs: user.pullRequests.totalCount,
    issues: user.issues.totalCount,
    stars: repos.reduce((sum, r) => sum + r.stargazerCount, 0),
    repos: total,
    followers: user.followers.totalCount,
  },
  languages,
  totalContributions: calendar.totalContributions,
  days: calendar.weeks.flatMap((w) =>
    w.contributionDays.map((d) => ({ date: d.date, count: d.contributionCount, level: levels.indexOf(d.contributionLevel) })),
  ),
};

await mkdir(new URL('data/', import.meta.url), { recursive: true });
await writeFile(new URL('data/github.json', import.meta.url), JSON.stringify(result, null, 2));
console.log(`Saved data for ${username}.`);
