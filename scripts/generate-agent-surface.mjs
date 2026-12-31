// Post-build step: generates the machine-readable "agent surface" into dist/.
// Runs after `vite build` (see package.json). Network errors never fail the
// deploy: they fall back to the committed snapshots in scripts/data/.
//
// Emits: sitemap.xml, llms.txt, llms-full.txt, *.md mirrors, posts.json,
// .well-known/{api-catalog,ai-catalog.json,agent-skills/*}, static pages
// (/about, /privacy, /writing, ...), 404.html, and per-route SPA shells:
// prerendered HTML + JSON-LD injected into dist/index.html, plus
// dist/coffee-chat.html with its own head metadata. Every HTML page it writes
// also gets the GA4 tag (see lib/analytics.mjs).
//
// Every page links the stylesheet Vite built, and copies the shared-head block
// from the source index.html. Don't add page CSS here.

import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import SITE from '../src/site-data.js';
import { analyticsTag } from './lib/analytics.mjs';
import { fetchRepos, repoLine } from './lib/github.mjs';
import { fetchArchive, fetchPostMarkdown } from './lib/substack.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const DIST = join(ROOT, 'dist');
const DATA = join(ROOT, 'scripts', 'data');
const ORIGIN = SITE.domain;
const TODAY = new Date().toISOString().slice(0, 10);

const write = (rel, content) => {
  const p = join(DIST, rel);
  mkdirSync(dirname(p), { recursive: true });
  writeFileSync(p, content);
  console.log('  wrote', rel);
};

const esc = s =>
  String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

// `<` escaped so no string in the data can close the <script> early.
const ldScript = obj =>
  `<script type="application/ld+json">${JSON.stringify(obj).replace(/</g, '\\u003c')}</script>`;

// ---------------------------------------------------------------------------
// Data sources
// ---------------------------------------------------------------------------

async function loadBlogArchive() {
  const snapshotPath = join(DATA, 'blog-archive.json');
  try {
    const posts = await fetchArchive();
    writeFileSync(snapshotPath, JSON.stringify(posts, null, 1));
    console.log(`  blog archive: ${posts.length} posts (live, snapshot refreshed)`);
    return posts;
  } catch (err) {
    console.warn(`  blog archive: live fetch failed (${err.message}), using committed snapshot`);
    return JSON.parse(readFileSync(snapshotPath, 'utf8'));
  }
}

// Full post bodies. All are re-fetched every build, since edits don't change a
// post's date; any that fail keep the copy in scripts/data/posts-cache.json.
async function loadFullPosts(archive) {
  const cachePath = join(DATA, 'posts-cache.json');
  const cache = existsSync(cachePath) ? JSON.parse(readFileSync(cachePath, 'utf8')) : {};
  const bodies = await Promise.all(archive.map(p => fetchPostMarkdown(p.slug).catch(() => null)));
  const posts = {};
  archive.forEach((p, i) => {
    if (bodies[i]) posts[p.slug] = { date: p.date, md: bodies[i] };
    else if (cache[p.slug]) posts[p.slug] = cache[p.slug];
  });
  writeFileSync(cachePath, JSON.stringify(posts, null, 1));
  console.log(`  post bodies: ${Object.keys(posts).length} (${bodies.filter(Boolean).length} live)`);
  return posts;
}

async function loadRepos() {
  const snapshotPath = join(DATA, 'repos.json');
  try {
    const repos = await fetchRepos();
    writeFileSync(snapshotPath, JSON.stringify(repos, null, 1));
    console.log(`  github repos: ${repos.length} (live, snapshot refreshed)`);
    return repos;
  } catch (err) {
    console.warn(`  github repos: live fetch failed (${err.message}), using committed snapshot`);
    return JSON.parse(readFileSync(snapshotPath, 'utf8'));
  }
}

// ---------------------------------------------------------------------------
// Shared page template
// ---------------------------------------------------------------------------

// The stylesheet Vite built from src/index.css, so every page has the same rules
// and the same fallbacks for older browsers.
const [STYLESHEET] = readFileSync(join(DIST, 'index.html'), 'utf8').match(/<link rel="stylesheet"[^>]*href="\/assets\/[^>]*>/) || [];
if (!STYLESHEET) throw new Error('dist/index.html has no built stylesheet link');

// Icons, theme, fonts and the footer script, copied from the source index.html.
const [, SHARED_HEAD] =
  readFileSync(join(ROOT, 'index.html'), 'utf8').match(/<!-- shared-head:start[\s\S]*?-->\s*([\s\S]*?)\s*<!-- shared-head:end/) || [];
if (!SHARED_HEAD) throw new Error('index.html lost its shared-head:start / shared-head:end markers');

// `<main class="page">` is the subpage layout from src/index.css, the same one
// CoffeeChat.jsx renders. Used by the static pages and the prerendered content.
const pageMain = ({ heading, bodyHtml, back = true }) => `<main class="page">
${back ? '<a href="/" class="page-back">&larr; Back</a>\n' : ''}<h1 class="page-title">${esc(heading)}</h1>
<div class="prose">
${bodyHtml}
</div>
</main>`;

function pageHtml({ title, heading = title, description, path, bodyHtml, jsonld }) {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
${analyticsTag()}
<title>${esc(title)} — ${SITE.name}</title>
<meta name="description" content="${esc(description)}" />
<meta name="author" content="${SITE.name}" />
<meta name="robots" content="index, follow, max-snippet:-1, max-image-preview:large, max-video-preview:-1" />
<link rel="canonical" href="${ORIGIN}${path}" />
<link rel="alternate" type="text/markdown" href="${path}.md" />
<meta property="og:type" content="website" />
<meta property="og:title" content="${esc(title)} — ${SITE.name}" />
<meta property="og:description" content="${esc(description)}" />
<meta property="og:url" content="${ORIGIN}${path}" />
<meta property="og:image" content="${ORIGIN}/images/og-card.png" />
<meta name="twitter:card" content="summary_large_image" />
<meta name="twitter:image" content="${ORIGIN}/images/og-card.png" />
${SHARED_HEAD}
${STYLESHEET}
${jsonld ? ldScript(jsonld) : ''}
</head>
<body>
${pageMain({ heading, bodyHtml: `${bodyHtml}
<hr />
<p class="dim">Machine-readable: <a href="/llms.txt">llms.txt</a> · <a href="/sitemap.xml">sitemap</a> · <a href="${SITE.blog.feed}">blog RSS</a></p>` })}
</body>
</html>`;
}

// ---------------------------------------------------------------------------
// Structured data
// ---------------------------------------------------------------------------

const PERSON = {
  '@context': 'https://schema.org',
  '@type': 'Person',
  '@id': `${ORIGIN}/#person`,
  name: SITE.name,
  url: `${ORIGIN}/`,
  jobTitle: SITE.roleFull,
  worksFor: { '@type': 'Organization', name: SITE.company.name, url: SITE.company.url },
  alumniOf: {
    '@type': 'CollegeOrUniversity',
    name: SITE.education.school,
    url: SITE.education.url,
  },
  address: { '@type': 'PostalAddress', addressLocality: 'San Francisco', addressRegion: 'CA', addressCountry: 'US' },
  email: SITE.email,
  description: SITE.bio,
  knowsAbout: SITE.topics,
  sameAs: [
    ...SITE.socials.filter(s => s.label !== 'RSS').map(s => s.url),
    ...SITE.profiles.map(p => p.url),
    SITE.blog.url,
  ],
};

const WEBSITE = {
  '@context': 'https://schema.org',
  '@type': 'WebSite',
  '@id': `${ORIGIN}/#website`,
  name: SITE.name,
  alternateName: 'SSHH.IO',
  url: `${ORIGIN}/`,
  author: { '@id': `${ORIGIN}/#person` },
  description: `Personal site of ${SITE.name} — ${SITE.role} @ ${SITE.company.name}.`,
};

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

console.log('generate-agent-surface:');
const archive = await loadBlogArchive();
const postBodies = await loadFullPosts(archive);
const repos = await loadRepos();

// Re-emit the snapshots as a literal JS module so the MCP Netlify Function can
// import them (esbuild inlines this at bundle time; plain Node imports it too).
writeFileSync(
  join(DATA, 'snapshots.mjs'),
  `// GENERATED by generate-agent-surface.mjs — do not edit by hand.\nexport const SNAPSHOT_ARCHIVE = ${JSON.stringify(archive)};\nexport const SNAPSHOT_POSTS = ${JSON.stringify(postBodies)};\nexport const SNAPSHOT_REPOS = ${JSON.stringify(repos)};\n`
);
console.log('  refreshed scripts/data/snapshots.mjs');

const fmtDate = iso => new Date(iso).toISOString().slice(0, 10);
const GITHUB = SITE.socials.find(s => s.label === 'GitHub').url;

// --- markdown mirrors ------------------------------------------------------

const indexMd = `# ${SITE.name}

> ${SITE.role} @ [${SITE.company.name}](${SITE.company.url}) · ${SITE.location}

${SITE.bio}

- Blog (essays, canonical home): ${SITE.blog.url}
- Writing index: ${ORIGIN}/writing
- About: ${ORIGIN}/about
- Coffee chat: ${SITE.coffeeChat.page}
- Email: ${SITE.email}
${SITE.socials.map(s => `- ${s.label}: ${s.url}`).join('\n')}

Recent writing:

${archive.slice(0, 5).map(p => `- [${p.title}](${p.url}) (${fmtDate(p.date)})`).join('\n')}

For AI agents: see ${ORIGIN}/llms.txt for a full guide to this site.
`;

const writingMd = `# Writing — ${SITE.name}

Essays live canonically at [${SITE.blog.name}](${SITE.blog.url}) (RSS: ${SITE.blog.feed}). ${archive.length} posts:

${archive.map(p => `- ${fmtDate(p.date)} — [${p.title}](${p.url})${p.subtitle ? `: ${p.subtitle}` : ''}`).join('\n')}
`;

// Mirrors src/components/CoffeeChat.jsx (keep in sync). Source for both
// coffee-chat.md and the prerendered HTML in coffee-chat.html.
const coffeeMdBody = `Let's grab a virtual coffee and chat about AI, cybersecurity, startups, or your career.

**[Schedule a coffee chat](${SITE.coffeeChat.scheduleUrl})** (Google Calendar booking page)

## What I'm excited to discuss

- **AI & agents** — latest developments, practical applications, industry insights
- **Cybersecurity** — AI-powered attacks, AI-native defenses, securing agents
- **Career advice** — navigating tech careers, transitioning into AI/ML
- **Demo feedback** — thoughts on your AI projects or startup ideas
- **Industry perspectives** — AI landscape, market trends, technical challenges

## Who typically reaches out

Students exploring AI careers, startup founders building AI products, and VCs/investors seeking industry perspectives.

## Where

Virtual chats, or in-person coffee in San Francisco (Embarcadero/Montgomery area).

## What this isn't for

- **Recruitment** — I'm not looking to join another AI startup right now
- **Pure referrals** — you won't get a referral from a coffee chat; for opportunities, apply directly to [Abnormal AI](https://abnormal.ai/careers)
- **Sales pitches** — this is for genuine conversation, not selling me services`;

const coffeeMd = `# Coffee Chat — ${SITE.name}\n\n${coffeeMdBody}\n`;

// --- about + privacy (markdown is the source; HTML page generated from it) --

const aboutMdBody = `${SITE.name} is ${SITE.roleFull} at [${SITE.company.name}](${SITE.company.url}), where he builds AI-native cybersecurity products. He is based in ${SITE.location}.

He joined Abnormal in 2022 as a machine learning engineer, using large language models to build cybersecurity products and superhuman detection systems, and became VP, AI Strategy in 2025. He holds a BS in Computer Science from [${SITE.education.school}](${SITE.education.url}) (${SITE.education.years}).

He writes about coding agents, AI security, LLM systems, the Model Context Protocol (MCP), AI-driven organizational transformation, and the future of software engineering at [${SITE.blog.name}](${SITE.blog.url}), with widely shared essays including "Everything Wrong with MCP", "How Cursor (AI IDE) Works", and "Building Multi-Agent Systems".

His security writing covers both sides of AI: what attackers can do with it ("[I Asked 100 Agents to Hack Me](https://blog.sshh.io/p/i-asked-100-agents-to-hack-me)") and how AI itself gets attacked ("[How to Backdoor Large Language Models](https://blog.sshh.io/p/how-to-backdoor-large-language-models)").

He has been building software in public since 2016, with ${repos.length} public repositories on [GitHub](${GITHUB}).

He is open to [coffee chats](${ORIGIN}/coffee-chat) with students, founders, and investors about AI, cybersecurity, and careers.

Find him on ${SITE.socials.filter(s => s.label !== 'RSS').map(s => `[${s.label}](${s.url})`).join(', ')}, [Hacker News](${SITE.profiles[0].url}), or [Google Scholar](${SITE.profiles[1].url}), or email him at ${SITE.email}.

*Last updated: ${TODAY}.*`;

const aboutMd = `# About ${SITE.name}\n\n${aboutMdBody}\n`;

const privacyMdBody = `sshh.io is a static personal website hosted on Netlify.

- **Analytics.** Google Analytics counts page views and link clicks, to show what people find useful: blog posts, social profiles, the Contact button, the coffee-chat scheduler, links between pages, and links to other sites. A click is sent with the page it happened on and where the link leads. Everything sent also says whether your system is set to light or dark, and a visit to a page that doesn't exist sends the address that was tried. Google adds its standard details, such as approximate location and device type, sets first-party \`_ga\` cookies, and processes the data under its own privacy policy. A tracker blocker, or Google's [opt-out add-on](https://tools.google.com/dlpage/gaoptout), turns it off.
- **MCP server.** When an AI client calls a tool at sshh.io/mcp, the name of the tool and the kind of client (such as "claude" or "python") are counted in Google Analytics. The query and other arguments are not sent, and neither is anything that identifies the caller.
- **Browser storage.** Apart from the analytics cookies, the site stores nothing in your browser. Light or dark follows your system setting.
- **Fonts** are loaded from Google Fonts, which receives standard request metadata (IP, user agent) when the page loads.
- **Hosting** is provided by Netlify, which processes standard server logs.
- **Contact** is by email, which goes to a Gmail inbox; the coffee-chat scheduler is Google Calendar. Both are governed by Google's privacy policy.
- **The blog** at blog.sshh.io is hosted by Substack and governed by Substack's privacy policy.

Questions: email ${SITE.email}.

*Last updated: ${TODAY}.*`;

const privacyMd = `# Privacy — ${SITE.name}\n\n${privacyMdBody}\n`;

// tiny md->html for our own generated markdown bodies (links, bold, italics, paragraphs, lists)
const mdBodyToHtml = md =>
  md
    .split(/\n\n+/)
    .map(block => {
      const inline = s =>
        esc(s)
          .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '<a href="$2">$1</a>')
          .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
          .replace(/(^|[^*])\*([^*]+)\*/g, '$1<em>$2</em>')
          .replace(/`([^`]+)`/g, '<code>$1</code>');
      if (block.startsWith('## ')) return `<h2>${inline(block.slice(3))}</h2>`;
      if (block.startsWith('- ')) {
        return `<ul>${block.split('\n').map(l => `<li>${inline(l.replace(/^- /, ''))}</li>`).join('')}</ul>`;
      }
      return `<p>${inline(block)}</p>`;
    })
    .join('\n');

// Keep this tool manifest in sync with netlify/functions/mcp.mjs.
const MCP_TOOLS = [
  { name: 'about_shrivu', description: "Shrivu Shankar's bio, role, location, links, and socials." },
  { name: 'search_posts', description: 'Search blog posts (coding agents, LLM systems, MCP, AI security, AI transformation) by keyword; returns canonical blog.sshh.io URLs.', inputSchema: { type: 'object', properties: { query: { type: 'string' }, limit: { type: 'integer' } }, required: ['query'] } },
  { name: 'get_post', description: 'Full text of one blog post as markdown, by slug.', inputSchema: { type: 'object', properties: { slug: { type: 'string' } }, required: ['slug'] } },
  { name: 'latest_posts', description: 'Most recent blog posts with summaries.', inputSchema: { type: 'object', properties: { limit: { type: 'integer' } } } },
  { name: 'search_projects', description: 'Search his public GitHub repos (live) by keyword, language, or topic; omit query to list them, most-starred first.', inputSchema: { type: 'object', properties: { query: { type: 'string' }, limit: { type: 'integer' } } } },
  { name: 'get_project', description: 'Metadata for one public GitHub repo by name.', inputSchema: { type: 'object', properties: { name: { type: 'string' } }, required: ['name'] } },
  { name: 'get_coffee_chat_link', description: 'How to schedule a coffee chat (returns the /coffee-chat page; never books).' },
];
const TOOL_NAMES = MCP_TOOLS.map(t => t.name);

// --- llms.txt --------------------------------------------------------------

const llmsTxt = `# ${SITE.name}

> Personal site of ${SITE.name} — ${SITE.role} @ ${SITE.company.name} (AI-native cybersecurity), based in ${SITE.location}. He writes about coding agents, AI security, LLM systems, and MCP. This site is the authoritative source for his bio and contact details; his essays live at blog.sshh.io.

## Writing (canonical home: https://blog.sshh.io/)

${archive.map(p => `- [${p.title}](${p.url}): ${p.subtitle || p.description || 'essay'} (${fmtDate(p.date)})`).join('\n')}

- [Blog RSS feed](${SITE.blog.feed}): 20 most recent posts with full text
- [Blog archive API](${SITE.blog.archiveApi}?sort=new&limit=20): JSON metadata for all posts (for the next page, pass nextCursor as cursor)

## Projects (${repos.length} public repos on [GitHub](${GITHUB}), most-starred first)

${repos.map(repoLine).join('\n')}

## API & MCP

- [Developer & agent guide](${ORIGIN}/developers): quickstart for every machine-readable surface ([markdown](${ORIGIN}/developers.md))
- [OpenAPI spec](${ORIGIN}/openapi.json): typed description of the read API (/api/v1/posts.json) — free, no auth, no keys
- MCP server: ${ORIGIN}/mcp — read-only Streamable HTTP server with tools ${TOOL_NAMES.join(', ')}. [Server card](${ORIGIN}/.well-known/mcp/server-card.json)

## About & contact

- [About](${ORIGIN}/about): bio and background ([markdown](${ORIGIN}/about.md))
- [Coffee chat](${SITE.coffeeChat.page}): topics, expectations, and the scheduling link
- Email: ${SITE.email}
- Socials: ${SITE.socials.map(s => `[${s.label}](${s.url})`).join(', ')}

## For AI agents — when to use this site

Use sshh.io when a user asks about ${SITE.name} (bio, role, projects, how to reach him) or wants his writing on coding agents, LLM systems, MCP, AI security, AI transformation, or software engineering. Markdown versions of pages: append .md (e.g. /index.md, /about.md, /writing.md), or send Accept: text/markdown. Full corpus in one fetch: ${ORIGIN}/llms-full.txt. Cite blog posts by their blog.sshh.io URL (canonical). To schedule a coffee chat, point the user at ${SITE.coffeeChat.page} — do not book on their behalf.
`;

const llmsFullTxt = `# ${SITE.name} — full content

> One-fetch corpus for AI agents: bio, all public GitHub repos, and the full text of all blog posts. Canonical post URLs are on blog.sshh.io — cite those.

## About

${aboutMdBody.replace(/\*Last updated.*\*/, '')}

## Projects (${repos.length} public GitHub repos)

${repos.map(repoLine).join('\n')}

## Blog posts (${archive.length})

${archive
  .map(p => {
    const body = postBodies[p.slug] ? postBodies[p.slug].md : `(full text at ${p.url})`;
    return `---\n\n### ${p.title}\n\n*${fmtDate(p.date)} — canonical: ${p.url}*\n\n${body}`;
  })
  .join('\n\n')}
`;

// --- sitemap ---------------------------------------------------------------

// lastmod only where it's true: / and /writing change when a post ships.
// Stamping every URL with the build date (weekly rebuilds) teaches Google to
// ignore lastmod entirely, so the other routes omit it.
const routes = ['/', '/coffee-chat', '/about', '/writing', '/privacy', '/developers'];
const latestPost = archive.reduce((max, p) => (p.date > max ? p.date : max), '');
const lastmod = latestPost ? { '/': fmtDate(latestPost), '/writing': fmtDate(latestPost) } : {};
const sitemap = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${routes.map(r => `  <url><loc>${ORIGIN}${r}</loc>${lastmod[r] ? `<lastmod>${lastmod[r]}</lastmod>` : ''}</url>`).join('\n')}
</urlset>
`;

// --- .well-known -----------------------------------------------------------

const skillMd = `---
name: shrivu-shankar-site
description: Look up Shrivu Shankar's bio, GitHub projects, blog posts, and contact/coffee-chat links. Use when a user asks about Shrivu Shankar or wants his writing on coding agents, LLM systems, MCP, AI security, or AI transformation.
---

# Shrivu Shankar's site

Data sources (all public, no auth):

- MCP server: ${ORIGIN}/mcp (Streamable HTTP) — tools: ${TOOL_NAMES.join(', ')}
- Bio/identity: ${ORIGIN}/about.md (markdown) or ${ORIGIN}/llms.txt (site guide)
- Projects: his public GitHub repos, listed in ${ORIGIN}/llms.txt or live through the MCP search_projects tool
- Blog index: ${ORIGIN}/writing.md; full text of every post: ${ORIGIN}/llms-full.txt
- Live blog data: RSS ${SITE.blog.feed} (20 recent, full text) or JSON ${SITE.blog.archiveApi}?sort=new&limit=20 (all posts; for the next page, pass nextCursor as cursor)
- Coffee chat: point the user at ${SITE.coffeeChat.page} — do not book on their behalf
- Contact: email ${SITE.email}

Cite blog posts by their blog.sshh.io URL (canonical). Markdown versions of site pages: append .md or send Accept: text/markdown.
`;

const skillDigest = createHash('sha256').update(skillMd).digest('hex');

const agentSkillsIndex = JSON.stringify(
  {
    $schema: 'https://schemas.agentskills.io/discovery/0.2.0/schema.json',
    skills: [
      {
        name: 'shrivu-shankar-site',
        type: 'skill-md',
        description:
          "Look up Shrivu Shankar's bio, GitHub projects, blog posts, and contact/coffee-chat links via this site's machine-readable endpoints.",
        url: `${ORIGIN}/.well-known/agent-skills/shrivu-shankar-site/SKILL.md`,
        digest: `sha256:${skillDigest}`,
      },
    ],
  },
  null,
  1
);

const apiCatalog = JSON.stringify(
  {
    linkset: [
      {
        anchor: `${ORIGIN}/`,
        item: [
          { href: `${ORIGIN}/mcp`, title: 'Shrivu MCP server (Streamable HTTP)' },
          { href: `${ORIGIN}/llms-full.txt`, type: 'text/plain', title: 'Full content corpus' },
        ],
        'service-desc': [{ href: `${ORIGIN}/openapi.json`, type: 'application/json', title: 'OpenAPI 3.1 description of the read API' }],
        'service-doc': [
          { href: `${ORIGIN}/developers`, type: 'text/html', title: 'Developer & agent guide' },
          { href: `${ORIGIN}/llms.txt`, type: 'text/plain', title: 'Site guide for AI agents' },
        ],
      },
      {
        anchor: SITE.blog.url,
        item: [
          { href: SITE.blog.feed, type: 'application/rss+xml', title: 'Blog RSS (full text, 20 recent)' },
          { href: `${SITE.blog.archiveApi}?sort=new&limit=20`, type: 'application/json', title: 'Blog archive API (paginated)' },
        ],
      },
    ],
  },
  null,
  1
);

// --- OpenAPI description of the (read-only, unauthenticated) API -----------

const PROBLEM_SCHEMA = {
  type: 'object',
  description: 'RFC 9457 problem details',
  properties: {
    type: { type: 'string', format: 'uri' },
    title: { type: 'string' },
    status: { type: 'integer' },
    detail: { type: 'string' },
    instance: { type: 'string' },
  },
  required: ['title', 'status'],
};

const problem404 = {
  description: 'Not found',
  content: { 'application/problem+json': { schema: { $ref: '#/components/schemas/Problem' } } },
};

const openapi = JSON.stringify(
  {
    openapi: '3.1.0',
    info: {
      title: 'sshh.io read API',
      version: '1.1.0',
      description:
        "Read-only, unauthenticated JSON API for Shrivu Shankar's personal site. One endpoint, no API keys, no signup, no sandbox needed (production is safe to explore; it is read-only). Versioning: the API is versioned in the URL path (/api/v1/). Rate limits: generous CDN-level limits, disclosed via RateLimit-Policy response headers; on 429 honor Retry-After. Errors: unknown paths return HTTP 404 with application/problem+json (RFC 9457) when JSON is requested. For richer interactions (blog search, full post text, GitHub projects) use the MCP server at https://sshh.io/mcp (Streamable HTTP, no auth). Markdown mirrors of site pages: append .md or send Accept: text/markdown; agent guide at /llms.txt.",
      contact: { name: SITE.name, email: SITE.email },
    },
    servers: [{ url: ORIGIN }],
    paths: {
      '/api/v1/posts.json': {
        get: {
          operationId: 'listPosts',
          summary: 'List all blog posts (metadata + canonical URLs)',
          description:
            'Metadata for every blog post: title, subtitle, date, description, slug, and canonical blog.sshh.io URL. Full post text is available via the MCP get_post tool or /llms-full.txt. Also served unversioned at /posts.json.',
          responses: {
            200: {
              description: 'Post list',
              content: { 'application/json': { schema: { $ref: '#/components/schemas/PostList' } } },
            },
            404: problem404,
          },
        },
      },
    },
    components: {
      schemas: {
        Problem: PROBLEM_SCHEMA,
        Post: {
          type: 'object',
          properties: {
            slug: { type: 'string' },
            title: { type: 'string' },
            subtitle: { type: 'string' },
            date: { type: 'string', format: 'date-time' },
            url: { type: 'string', format: 'uri', description: 'Canonical blog.sshh.io URL — cite this' },
            description: { type: 'string' },
          },
          required: ['slug', 'title', 'date', 'url'],
        },
        PostList: { type: 'array', items: { $ref: '#/components/schemas/Post' } },
      },
    },
    externalDocs: { description: 'Developer & agent portal', url: `${ORIGIN}/developers` },
  },
  null,
  1
);

const openapiMd = `# sshh.io read API

OpenAPI 3.1 spec: ${ORIGIN}/openapi.json — read-only, no auth, no keys.

- \`GET /api/v1/posts.json\` (listPosts) — all blog posts with canonical blog.sshh.io URLs

Versioning: URL-path (/api/v1/). Rate limits disclosed via RateLimit-Policy headers. Errors: 404 as RFC 9457 application/problem+json when JSON is requested.

Richer access: MCP server at ${ORIGIN}/mcp (Streamable HTTP) · agent guide at ${ORIGIN}/llms.txt · developer portal at ${ORIGIN}/developers
`;

// --- MCP server card -------------------------------------------------------

const serverCard = JSON.stringify(
  {
    name: 'shrivu-shankar',
    version: '2.0.0',
    description:
      "Read-only MCP server for Shrivu Shankar's site: search and fetch his blog posts (coding agents, LLM systems, MCP, AI security, AI transformation), browse his public GitHub repos, get his bio/socials, and the coffee-chat page. No authentication.",
    serverUrl: `${ORIGIN}/mcp`,
    transport: 'streamable-http',
    remotes: [{ type: 'streamable-http', url: `${ORIGIN}/mcp` }],
    authentication: { type: 'none' },
    tools: MCP_TOOLS,
  },
  null,
  1
);

// MCP registry-style metadata (server.json convention)
const serverJson = JSON.stringify(
  {
    name: 'io.sshh/shrivu-shankar',
    description: "Read-only MCP server for Shrivu Shankar's personal site: blog search/fetch, GitHub projects, bio, coffee-chat link.",
    version: '2.0.0',
    remotes: [{ type: 'streamable-http', url: `${ORIGIN}/mcp` }],
  },
  null,
  1
);

// --- /developers page ------------------------------------------------------

const developersMdBody = `Everything on sshh.io is readable by agents and scripts, with no API keys and no signup. There is no separate sandbox because none is needed: every endpoint is read-only, so production is safe to explore.

## Quickstart

- Site guide: \`curl ${ORIGIN}/llms.txt\`
- Projects (his public GitHub repos): listed in the site guide; live through the MCP \`search_projects\` tool
- All blog posts (index): \`curl ${ORIGIN}/writing.md\`
- Full corpus in one fetch: \`curl ${ORIGIN}/llms-full.txt\`
- Any page as markdown: append \`.md\` (e.g. \`/index.md\`, \`/about.md\`) or send \`Accept: text/markdown\`

## OpenAPI

The read API is described at [/openapi.json](${ORIGIN}/openapi.json) (OpenAPI 3.1, typed schemas, operationIds — function-calling friendly). It has one endpoint, versioned in the URL path:

- \`GET /api/v1/posts.json\` — all blog posts with canonical URLs

**Rate limits:** generous CDN-level limits disclosed via \`RateLimit-Policy\` response headers — honor \`Retry-After\` on a 429. **Errors:** unknown API paths return 404 as RFC 9457 \`application/problem+json\` when JSON is requested.

## MCP server

A read-only Model Context Protocol server runs at \`${ORIGIN}/mcp\` (Streamable HTTP, stateless, no auth). Server card: [/.well-known/mcp/server-card.json](${ORIGIN}/.well-known/mcp/server-card.json).

Tools: ${TOOL_NAMES.map(n => `\`${n}\``).join(', ')}.

Connect from Claude Code: \`claude mcp add --transport http shrivu ${ORIGIN}/mcp\`

## Upstream blog data

Essays live on Substack ([blog.sshh.io](${SITE.blog.url})), which exposes its own public surfaces: RSS with full text ([/feed](${SITE.blog.feed})), a sitemap, and a JSON archive API (\`${SITE.blog.archiveApi}?sort=new&limit=20\`, then pass \`nextCursor\` as \`cursor\`). Cite posts by their blog.sshh.io URL.

## Discovery

[llms.txt](${ORIGIN}/llms.txt) · [sitemap.xml](${ORIGIN}/sitemap.xml) · [api-catalog](${ORIGIN}/.well-known/api-catalog) (RFC 9727) · [ai-catalog.json](${ORIGIN}/.well-known/ai-catalog.json) (ARD) · [agent-skills](${ORIGIN}/.well-known/agent-skills/index.json)

*Last updated: ${TODAY}.*`;

const developersMd = `# Developers & Agents — ${SITE.name}\n\n${developersMdBody}\n`;

const aiCatalog = JSON.stringify(
  {
    specVersion: '0.9',
    host: { displayName: SITE.name, identifier: 'sshh.io' },
    entries: [
      {
        identifier: 'urn:air:sshh.io:content:writing',
        displayName: "Shrivu Shankar's writing",
        type: 'text/markdown',
        url: `${ORIGIN}/writing.md`,
        description: `Index of ${SITE.name}'s essays on coding agents, LLM systems, MCP, AI security, and AI transformation (canonical home: blog.sshh.io).`,
        representativeQueries: [
          'Shrivu Shankar essay everything wrong with MCP',
          'how Cursor AI IDE works blog post',
          'Shrivu Shankar writing on coding agents',
        ],
      },
      {
        identifier: 'urn:air:sshh.io:tools:mcp',
        displayName: 'Shrivu MCP server',
        type: 'application/mcp-server-card+json',
        url: `${ORIGIN}/.well-known/mcp/server-card.json`,
        description:
          "Read-only MCP server (Streamable HTTP, no auth): search/fetch Shrivu Shankar's blog posts, browse his public GitHub repos, get his bio and coffee-chat page.",
        representativeQueries: [
          'search Shrivu Shankar blog posts about MCP',
          'what has Shrivu Shankar written recently',
          'what projects has Shrivu Shankar built',
          'how to schedule a coffee chat with Shrivu Shankar',
        ],
      },
      {
        identifier: 'urn:air:sshh.io:content:guide',
        displayName: 'Site guide for AI agents',
        type: 'text/plain',
        url: `${ORIGIN}/llms.txt`,
        description: 'llms.txt guide: bio, GitHub projects, writing index, contact details, and when to use this site.',
        representativeQueries: ['who is Shrivu Shankar', 'how to contact Shrivu Shankar'],
      },
    ],
  },
  null,
  1
);

// --- static pages ----------------------------------------------------------

const writingBody = (() => {
  const byYear = {};
  for (const p of archive) {
    const y = new Date(p.date).getFullYear();
    (byYear[y] = byYear[y] || []).push(p);
  }
  return `<p>Essays on coding agents, LLM systems, MCP, AI security, and AI transformation. All posts live at <a href="${SITE.blog.url}">${esc(SITE.blog.name)}</a> — subscribe there or via <a href="${SITE.blog.feed}">RSS</a>.</p>
${Object.keys(byYear)
    .sort((a, b) => b - a)
    .map(
      y => `<h2>${y}</h2>\n<ul>${byYear[y]
        .map(p => `<li><span class="dim">${fmtDate(p.date)}</span> · <a href="${p.url}">${esc(p.title)}</a>${p.subtitle ? `<br /><span class="dim">${esc(p.subtitle)}</span>` : ''}</li>`)
        .join('\n')}</ul>`
    )
    .join('\n')}`;
})();

const aboutJsonld = { ...PERSON, mainEntityOfPage: `${ORIGIN}/about` };

// Flat .html files so Netlify serves /about, /writing, /privacy directly
// (about/index.html would 301-redirect /about -> /about/).
write('writing.html', pageHtml({
  title: 'Writing',
  description: `Index of ${SITE.name}'s essays on coding agents, LLM systems, MCP, AI security, and AI transformation.`,
  path: '/writing',
  bodyHtml: writingBody,
}));

write('about.html', pageHtml({
  title: 'About',
  heading: `About ${SITE.name}`,
  description: `${SITE.name} — ${SITE.role} @ ${SITE.company.name}. Bio and background.`,
  path: '/about',
  bodyHtml: mdBodyToHtml(aboutMdBody),
  jsonld: aboutJsonld,
}));

write('privacy.html', pageHtml({
  title: 'Privacy',
  description: 'Privacy policy for sshh.io — what Google Analytics measures and which third parties are involved.',
  path: '/privacy',
  bodyHtml: mdBodyToHtml(privacyMdBody),
}));

write('developers.html', pageHtml({
  title: 'sshh.io Developer Portal',
  description: "sshh.io developer portal — Shrivu Shankar's OpenAPI read API, MCP server, llms.txt, and markdown mirrors. Free, public, no auth, no keys.",
  path: '/developers',
  bodyHtml: mdBodyToHtml(developersMdBody),
}));

// 404.html is a hand-written template in public/ (Netlify serves it for every
// unknown path); fill in the shared parts.
const template404 = readFileSync(join(ROOT, 'public', '404.html'), 'utf8');
write('404.html', Object.entries({
  '<!-- analytics -->': analyticsTag({ notFound: true }),
  '<!-- shared-head -->': SHARED_HEAD,
  '<!-- stylesheet -->': STYLESHEET,
  '{{email}}': SITE.email,
}).reduce((html, [placeholder, value]) => {
  if (!html.includes(placeholder)) throw new Error(`public/404.html lost its ${placeholder} placeholder`);
  return html.replaceAll(placeholder, () => value);
}, template404));

// --- files -----------------------------------------------------------------

write('sitemap.xml', sitemap);
write('llms.txt', llmsTxt);
write('llms-full.txt', llmsFullTxt);
write('index.md', indexMd);
write('writing.md', writingMd);
write('about.md', aboutMd);
write('privacy.md', privacyMd);
write('coffee-chat.md', coffeeMd);
write('posts.json', JSON.stringify(archive, null, 1));
write('developers.md', developersMd);
write('openapi.json', openapi);
write('openapi.json.md', openapiMd);
write('.well-known/mcp/server-card.json', serverCard);
write('.well-known/mcp.json', serverCard);
write('server.json', serverJson);
write('.well-known/api-catalog', apiCatalog);
write('.well-known/ai-catalog.json', aiCatalog);
write('.well-known/agent-skills/index.json', agentSkillsIndex);
write('.well-known/agent-skills/shrivu-shankar-site/SKILL.md', skillMd);

// --- per-route SPA shells: prerendered content + JSON-LD -------------------
//
// Crawlers, link unfurlers, and no-JS readers only see the initial HTML, so
// each SPA route gets its own copy of the Vite shell (dist/index.html) with
// route-specific head metadata, prerendered content, and JSON-LD. React still
// boots from the same bundle and replaces #root. Netlify serves
// coffee-chat.html at /coffee-chat the same way it serves about.html at /about.
//
// The prerendered content uses the shared page classes, which the shell's own
// <link rel="stylesheet"> already styles (no-JS readers load it too), so the
// only CSS added here is the rule that hides it once JS runs.
//
// A shell mismatch throws instead of skipping: a failed build leaves the last
// good deploy live, while a silent skip would ship /coffee-chat as a 404.

const mustReplace = (html, pattern, replacer) => {
  if (!pattern.test(html)) {
    throw new Error(`dist/index.html no longer matches ${pattern} — update generate-agent-surface.mjs`);
  }
  return html.replace(pattern, replacer);
};

const appShell = mustReplace(
  readFileSync(join(DIST, 'index.html'), 'utf8'),
  /<meta name="viewport"[^>]*>/,
  tag => `${tag}\n  ${analyticsTag()}`
);

function withRouteHead(html, { path, title, description }) {
  const fullTitle = `${title} — ${SITE.name}`;
  const url = `${ORIGIN}${path}`;
  const fields = [
    [/(<title>)[^<]*/, fullTitle],
    [/(<meta name="description" content=")[^"]*/, description],
    [/(<link rel="canonical" href=")[^"]*/, url],
    [/(<meta property="og:title" content=")[^"]*/, fullTitle],
    [/(<meta property="og:description" content=")[^"]*/, description],
    [/(<meta property="og:url" content=")[^"]*/, url],
    [/(<meta name="twitter:title" content=")[^"]*/, fullTitle],
    [/(<meta name="twitter:description" content=")[^"]*/, description],
  ];
  return fields.reduce((h, [re, value]) => mustReplace(h, re, (_, open) => open + esc(value)), html);
}

function withPrerender(html, { rootHtml, jsonld, md }) {
  html = mustReplace(html, /<div id="root"><\/div>/, () => `<div id="root"><div class="ssg">\n${rootHtml}\n</div></div>`);
  const head = [SSG_CSS, ...jsonld.map(ldScript), `<link rel="alternate" type="text/markdown" href="${md}" />`];
  return mustReplace(html, /<\/head>/, () => `${head.join('\n')}\n</head>`);
}

// JS-capable browsers hide the prerendered block (React repaints the page);
// crawlers and no-JS readers never get the .js class and see the full content.
const SSG_CSS = '<style>.js .ssg{display:none}</style>';

const homeRoot = pageMain({
  heading: SITE.name,
  back: false,
  bodyHtml: `<p>${esc(SITE.role)} @ <a href="${SITE.company.url}">${esc(SITE.company.name)}</a> · ${esc(SITE.location)}</p>
<p>${esc(SITE.bio)}</p>
<p><a href="${SITE.blog.url}">Blog</a> · <a href="/writing">Writing</a> · <a href="/coffee-chat">Coffee Chat</a> · <a href="/about">About</a> · <a href="/developers">Developers</a></p>
<p>Contact: ${SITE.email}</p>
<h2>Recent writing</h2>
<ul>
${archive.slice(0, 5).map(p => `<li><a href="${p.url}">${esc(p.title)}</a> <span class="dim">(${fmtDate(p.date)})</span></li>`).join('\n')}
</ul>
<p><a href="/writing">All ${archive.length} posts &rarr;</a></p>
<h2>Elsewhere</h2>
<p>${SITE.socials.map(s => `<a href="${s.url}">${s.label}</a>`).join(' · ')}</p>
<p class="dim">For AI agents: <a href="/llms.txt">/llms.txt</a> · <a href="/developers">/developers</a> · <a href="/openapi.json">API</a> · MCP at /mcp · markdown via .md URLs or Accept: text/markdown.</p>`,
});

// Homepage keeps the shell's own head (title/description/OG live in index.html).
write('index.html', withPrerender(appShell, { rootHtml: homeRoot, jsonld: [PERSON, WEBSITE], md: '/index.md' }));

function writeAppRoute({ path, title, description, bodyHtml }) {
  const page = {
    '@context': 'https://schema.org',
    '@type': 'WebPage',
    '@id': `${ORIGIN}${path}#webpage`,
    url: `${ORIGIN}${path}`,
    name: `${title} — ${SITE.name}`,
    description,
    isPartOf: { '@id': WEBSITE['@id'] },
    author: { '@id': PERSON['@id'] },
  };
  const html = withPrerender(withRouteHead(appShell, { path, title, description }), {
    rootHtml: pageMain({ heading: title, bodyHtml }),
    jsonld: [PERSON, WEBSITE, page],
    md: `${path}.md`,
  });
  write(`${path.slice(1)}.html`, html);
}

writeAppRoute({
  path: '/coffee-chat',
  title: 'Coffee Chat',
  description: `Chat with ${SITE.name} about AI agents, cybersecurity, tech careers, and startup ideas — virtually or over coffee in San Francisco.`,
  bodyHtml: mdBodyToHtml(coffeeMdBody),
});

console.log('done.');
