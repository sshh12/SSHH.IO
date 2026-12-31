// WebMCP (W3C WebML CG draft, Chrome origin trial): expose in-page tools to
// browser-embedded AI agents. Feature-detected — a no-op in browsers without
// the API (it shipped as navigator.modelContext, renamed document.modelContext
// mid-trial; register on whichever exists). Posts come from /posts.json, repos
// straight from the GitHub API (CORS is open, limits are per visitor IP).

import SITE from './site-data';
import { REPOS_PAGE, fetchRepos, repoLine, repoText } from '../scripts/lib/github.mjs';
import { rank } from '../scripts/lib/search.mjs';

function modelContext() {
  try {
    if (typeof navigator !== 'undefined' && navigator.modelContext) return navigator.modelContext;
    if (typeof document !== 'undefined' && document.modelContext) return document.modelContext;
  } catch (e) { /* ignore */ }
  return null;
}

const text = t => ({ content: [{ type: 'text', text: t }] });

let repos; // fetched on first use, once per page load

const TOOLS = [
  {
    name: 'search_projects',
    description: "Search Shrivu Shankar's public GitHub repos by keyword, language, or topic. Omit query to list them, most-starred first.",
    inputSchema: {
      type: 'object',
      properties: { query: { type: 'string', description: 'Keywords matched against repo name, description, language, and topics' } },
    },
    async execute({ query } = {}) {
      try {
        repos = repos || await fetchRepos();
      } catch (e) {
        return text(`GitHub is unavailable (${e.message}). His repos: ${REPOS_PAGE}`);
      }
      const hits = rank(repos, query, repoText).slice(0, 10);
      if (!hits.length) return text(`No repos matched "${query}". Full list: ${REPOS_PAGE}`);
      return text(hits.map(repoLine).join('\n'));
    },
  },
  {
    name: 'search_posts',
    description: "Search Shrivu Shankar's blog posts (coding agents, LLM systems, MCP, AI security, AI transformation). Returns canonical blog.sshh.io URLs.",
    inputSchema: {
      type: 'object',
      properties: { query: { type: 'string', description: 'Keywords matched against titles and summaries' } },
      required: ['query'],
    },
    async execute({ query }) {
      const posts = await (await fetch('/posts.json')).json();
      const hits = rank(posts, query, p => `${p.title} ${p.subtitle} ${p.description}`).slice(0, 6);
      if (!hits.length) return text(`No posts matched "${query}". Index: ${SITE.domain}/writing`);
      return text(hits.map(p => `- ${p.title} (${p.date.slice(0, 10)})\n  ${p.url}`).join('\n'));
    },
  },
  {
    name: 'get_coffee_chat_link',
    description: 'How to schedule a coffee chat with Shrivu Shankar. Returns the page to give the user; do not book on their behalf.',
    inputSchema: { type: 'object', properties: {} },
    async execute() {
      return text(`${SITE.coffeeChat.blurb}\n\nDetails and scheduling link: ${SITE.coffeeChat.page}`);
    },
  },
];

export function registerWebMcpTools() {
  const mc = modelContext();
  if (!mc) return;
  try {
    if (typeof mc.provideContext === 'function') {
      mc.provideContext({ tools: TOOLS });
    } else if (typeof mc.registerTool === 'function') {
      TOOLS.forEach(t => mc.registerTool(t));
    }
  } catch (e) { /* never break the site over an experimental API */ }
}
