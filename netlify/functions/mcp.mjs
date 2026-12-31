// The Shrivu MCP — a read-only remote MCP server (Streamable HTTP, stateless)
// at https://sshh.io/mcp. Tools cover blog posts (search/fetch), public GitHub
// repos, bio/socials, and the coffee-chat page. Posts come from the public
// Substack API and repos from the public GitHub API, both cached in memory and
// falling back to the snapshots committed in scripts/data/, so the server works
// even if either is down.

import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import { z } from 'zod';

import SITE from '../../src/site-data.js';
import { GA_ID } from '../../scripts/lib/analytics.mjs';
import { REPOS_PAGE, fetchRepos, repoLine, repoText } from '../../scripts/lib/github.mjs';
import { rank } from '../../scripts/lib/search.mjs';
import { fetchArchive, fetchPostMarkdown } from '../../scripts/lib/substack.mjs';
// JSON snapshots are inlined at bundle time (no runtime fs access).
import { SNAPSHOT_ARCHIVE, SNAPSHOT_POSTS, SNAPSHOT_REPOS } from '../../scripts/data/snapshots.mjs';

// ---------------------------------------------------------------------------
// Blog data (live with cache, snapshot fallback)
// ---------------------------------------------------------------------------

let archiveCache = { at: 0, posts: SNAPSHOT_ARCHIVE };
const ARCHIVE_TTL_MS = 10 * 60 * 1000;

async function getArchive() {
  if (Date.now() - archiveCache.at < ARCHIVE_TTL_MS) return archiveCache.posts;
  archiveCache.at = Date.now(); // set first: don't hammer Substack on failure
  try {
    archiveCache.posts = await fetchArchive({ timeoutMs: 8000 });
  } catch {
    /* keep what we have */
  }
  return archiveCache.posts;
}

const postMdCache = new Map();

async function getPostMarkdown(slug) {
  if (postMdCache.has(slug)) return postMdCache.get(slug);
  try {
    const md = await fetchPostMarkdown(slug, { timeoutMs: 8000 });
    postMdCache.set(slug, md);
    return md;
  } catch {
    /* fall through to snapshot */
  }
  return SNAPSHOT_POSTS[slug] ? SNAPSHOT_POSTS[slug].md : null;
}

// ---------------------------------------------------------------------------
// GitHub repos (live with cache, snapshot fallback)
// ---------------------------------------------------------------------------

let repoCache = { at: 0, repos: SNAPSHOT_REPOS };
// Unauthenticated GitHub allows 60 requests an hour per IP, and Netlify's IPs
// are shared. A refresh costs two (one per 100 repos), so each instance tries at
// most once an hour, whether or not it worked: the limit resets hourly too.
const REPOS_TTL_MS = 60 * 60 * 1000;

async function getRepos() {
  if (Date.now() - repoCache.at < REPOS_TTL_MS) return repoCache.repos;
  repoCache.at = Date.now();
  try {
    repoCache.repos = await fetchRepos({ timeoutMs: 5000 });
  } catch {
    /* keep what we have */
  }
  return repoCache.repos;
}

// ---------------------------------------------------------------------------
// Analytics
// ---------------------------------------------------------------------------

// MCP clients never run the browser tag, so tool calls go to GA4 through the
// Measurement Protocol, and only when GA_API_SECRET is set. Sends the tool name
// and the client's name from its user agent, never arguments. The client_id is fixed so calls
// can't inflate the user count.
const clientName = ua => ua.split(/[/(]/)[0].trim().toLowerCase().slice(0, 40) || 'unknown';

async function sendToolCall(toolName, userAgent) {
  if (!process.env.GA_API_SECRET) return;
  try {
    const query = new URLSearchParams({ measurement_id: GA_ID, api_secret: process.env.GA_API_SECRET });
    await fetch(`https://www.google-analytics.com/mp/collect?${query}`, {
      method: 'POST',
      body: JSON.stringify({
        client_id: '1000000000.1000000000',
        events: [{ name: 'mcp_tool_call', params: { tool_name: toolName, client: clientName(userAgent || '') } }],
      }),
      signal: AbortSignal.timeout(3000),
    });
  } catch {
    /* best effort */
  }
}

const fmtDate = iso => new Date(iso).toISOString().slice(0, 10);

const text = s => ({ content: [{ type: 'text', text: s }] });

// ---------------------------------------------------------------------------
// Server
// ---------------------------------------------------------------------------

// onToolCall(name) runs before the handler of every call that passes validation.
function buildServer(onToolCall) {
  const server = new McpServer({ name: 'shrivu-shankar', version: '2.0.0' });
  const tool = (name, config, handler) =>
    server.registerTool(name, config, (...args) => {
      onToolCall(name);
      return handler(...args);
    });

  tool(
    'about_shrivu',
    {
      description: "Shrivu Shankar's bio, role, location, links, and socials. Use for any 'who is Shrivu Shankar' or contact-adjacent question.",
      annotations: { readOnlyHint: true, idempotentHint: true },
    },
    async () =>
      text(
        [
          `# ${SITE.name}`,
          ``,
          `${SITE.roleFull} @ ${SITE.company.name} (${SITE.company.url}) · ${SITE.location}`,
          `Education: ${SITE.education.degree}, ${SITE.education.school} (${SITE.education.years})`,
          ``,
          SITE.bio,
          ``,
          `Topics: ${SITE.topics.join(', ')}`,
          ``,
          `Links:`,
          `- Site: ${SITE.domain}`,
          `- Blog: ${SITE.blog.url} (RSS: ${SITE.blog.feed})`,
          ...SITE.socials.map(s => `- ${s.label}: ${s.url}`),
          ...SITE.profiles.map(p => `- ${p.label}: ${p.url}`),
          `- Email: ${SITE.email}`,
          `- Coffee chat: ${SITE.coffeeChat.page}`,
        ].join('\n')
      )
  );

  tool(
    'search_posts',
    {
      description: "Search Shrivu's blog posts (essays on coding agents, LLM systems, MCP, AI security, AI transformation) by keyword. Returns matching posts with canonical blog.sshh.io URLs.",
      inputSchema: { query: z.string().describe('Keywords to search titles/subtitles/descriptions for'), limit: z.number().int().min(1).max(20).optional().describe('Max results (default 5)') },
      annotations: { readOnlyHint: true, idempotentHint: true },
    },
    async ({ query, limit }) => {
      const posts = await getArchive();
      const ranked = rank(posts, query, p => `${p.title} ${p.subtitle} ${p.description}`).slice(0, limit || 5);
      if (!ranked.length) return text(`No posts matched "${query}". Try latest_posts, or broader keywords like: MCP, agents, Cursor, AI security, productivity.`);
      return text(
        ranked
          .map(p => `- ${p.title} (${fmtDate(p.date)})\n  ${p.subtitle || p.description}\n  ${p.url} (slug: ${p.slug})`)
          .join('\n')
      );
    }
  );

  tool(
    'get_post',
    {
      description: 'Fetch the full text of one blog post as markdown, by slug (from search_posts/latest_posts). Cite the canonical blog.sshh.io URL.',
      inputSchema: { slug: z.string().describe("Post slug, e.g. 'everything-wrong-with-mcp'") },
      annotations: { readOnlyHint: true, idempotentHint: true },
    },
    async ({ slug }) => {
      const posts = await getArchive();
      const meta = posts.find(p => p.slug === slug);
      const md = await getPostMarkdown(slug);
      if (!md) return text(`Unknown slug "${slug}". Use search_posts or latest_posts to find valid slugs.`);
      const header = meta ? `# ${meta.title}\n\n*${fmtDate(meta.date)} — canonical URL: ${meta.url}*\n\n` : '';
      return text(header + md);
    }
  );

  tool(
    'latest_posts',
    {
      description: "Shrivu's most recent blog posts with summaries.",
      inputSchema: { limit: z.number().int().min(1).max(20).optional().describe('How many (default 5)') },
      annotations: { readOnlyHint: true, idempotentHint: true },
    },
    async ({ limit }) => {
      const posts = await getArchive();
      return text(
        posts
          .slice(0, limit || 5)
          .map(p => `- ${p.title} (${fmtDate(p.date)})\n  ${p.subtitle || p.description}\n  ${p.url} (slug: ${p.slug})`)
          .join('\n')
      );
    }
  );

  tool(
    'search_projects',
    {
      description: "Search Shrivu's public GitHub repos (live) by keyword, language, or topic. Omit query to list them, most-starred first.",
      inputSchema: { query: z.string().optional().describe('Keywords matched against repo name, description, language, and topics'), limit: z.number().int().min(1).max(200).optional().describe('Max results (default 10)') },
      annotations: { readOnlyHint: true, idempotentHint: true },
    },
    async ({ query, limit }) => {
      const repos = await getRepos();
      const hits = rank(repos, query, repoText);
      if (!hits.length) return text(`None of his ${repos.length} public repos matched "${query}". Call search_projects without a query to list them, or see ${REPOS_PAGE}`);
      const shown = hits.slice(0, limit || 10);
      return text(`${shown.length} of ${hits.length} ${hits.length === repos.length ? 'public' : 'matching'} repos:\n${shown.map(repoLine).join('\n')}`);
    }
  );

  tool(
    'get_project',
    {
      description: 'Metadata for one public GitHub repo by (case-insensitive) name: description, URL, language, topics, stars, created and last-pushed dates.',
      inputSchema: { name: z.string().describe("Repo name, e.g. 'llm_osint'") },
      annotations: { readOnlyHint: true, idempotentHint: true },
    },
    async ({ name }) => {
      const repo = (await getRepos()).find(r => r.name.toLowerCase() === name.toLowerCase());
      if (!repo) return text(`No public repo named "${name}". Use search_projects to find names.`);
      return text(JSON.stringify(repo, null, 2));
    }
  );

  tool(
    'get_coffee_chat_link',
    {
      description: 'How to schedule a coffee chat with Shrivu. Returns the page to give the user — do not attempt to book on their behalf.',
      annotations: { readOnlyHint: true, idempotentHint: true },
    },
    async () =>
      text(
        `${SITE.coffeeChat.blurb}\n\nGive the user this page (it has the details and the scheduling link): ${SITE.coffeeChat.page}\n\nGood topics: AI & agents, cybersecurity, career advice, demo feedback, industry perspectives. Not for: recruitment, referrals, or sales pitches.`
      )
  );

  return server;
}

// ---------------------------------------------------------------------------
// Netlify handler (stateless Streamable HTTP)
// ---------------------------------------------------------------------------

export default async (request, context) => {
  if (request.method !== 'POST') {
    return new Response(
      JSON.stringify({
        jsonrpc: '2.0',
        error: { code: -32000, message: 'Method not allowed. This is a stateless Streamable HTTP MCP server: POST JSON-RPC messages to this endpoint.' },
        id: null,
      }),
      { status: 405, headers: { 'content-type': 'application/json', allow: 'POST' } }
    );
  }
  try {
    const server = buildServer(name => {
      // waitUntil keeps the function alive after the response has been streamed.
      try {
        context.waitUntil(sendToolCall(name, request.headers.get('user-agent')));
      } catch {
        /* analytics must never break a tool call */
      }
    });
    const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined });
    await server.connect(transport);
    return await transport.handleRequest(request);
  } catch (err) {
    return new Response(
      JSON.stringify({ jsonrpc: '2.0', error: { code: -32603, message: `Internal error: ${err.message}` }, id: null }),
      { status: 500, headers: { 'content-type': 'application/json' } }
    );
  }
};

export const config = { path: '/mcp' };
