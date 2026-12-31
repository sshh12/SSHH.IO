// Public GitHub repos: the only "projects" data this site has. Shared by the
// generator (llms.txt + the committed snapshot), the MCP function, and WebMCP
// in the browser, so it can't assume Node.

const USER = 'sshh12';
export const REPOS_PAGE = `https://github.com/${USER}?tab=repositories`;
export const REPOS_API = `https://api.github.com/users/${USER}/repos`;

// All public, non-fork, non-archived repos, most-starred first (ties: most
// recently pushed). Throws on any failure; callers own the fallback.
export async function fetchRepos({ timeoutMs = 15000 } = {}) {
  const headers = { accept: 'application/vnd.github+json' };
  if (typeof process !== 'undefined') {
    headers['user-agent'] = 'agent-surface';
    if (process.env.GITHUB_TOKEN) headers.authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  }
  const signal = AbortSignal.timeout(timeoutMs);
  const all = [];
  for (let page = 1; page <= 10; page++) {
    const res = await fetch(`${REPOS_API}?per_page=100&page=${page}`, { headers, signal });
    if (!res.ok) throw new Error(`GitHub API ${res.status}`);
    const batch = await res.json();
    all.push(...batch);
    if (batch.length < 100) break;
  }
  const repos = all
    .filter(r => !r.private && !r.fork && !r.archived)
    .map(r => ({
      name: r.name,
      description: (r.description || '').replace(/\s+/g, ' ').trim(),
      url: r.html_url,
      language: r.language || '',
      topics: r.topics || [],
      stars: r.stargazers_count,
      created: r.created_at,
      pushed: r.pushed_at,
    }))
    .sort((a, b) => b.stars - a.stars || b.pushed.localeCompare(a.pushed));
  if (!repos.length) throw new Error('GitHub API returned no repos');
  return repos;
}

// Text searched by the MCP and WebMCP search_projects tools.
export const repoText = r => `${r.name} ${r.description} ${r.language} ${r.topics.join(' ')}`;

// One markdown list item per repo.
// GitHub's homepage field is left out: most of his point to demos that are gone,
// and one domain now belongs to someone else.
export const repoLine = r => {
  const facts = [r.language, r.stars && `${r.stars} star${r.stars === 1 ? '' : 's'}`].filter(Boolean);
  return `- [${r.name}](${r.url})${r.description ? `: ${r.description}` : ''}${facts.length ? ` (${facts.join(', ')})` : ''}`;
};
