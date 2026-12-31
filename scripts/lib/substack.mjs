// The blog, from Substack's public API. Shared by the generator and the MCP
// function. Both calls throw on any failure; callers own the fallback.

import SITE from '../../src/site-data.js';
import { htmlToMd } from './html-to-md.mjs';

// Metadata for every public post, newest first. Substack paginates by cursor;
// the old offset parameter now gets a 400.
export async function fetchArchive({ timeoutMs = 15000 } = {}) {
  const signal = AbortSignal.timeout(timeoutMs);
  const all = [];
  let cursor = '';
  for (let page = 0; page < 20; page++) {
    const query = new URLSearchParams({ sort: 'new', limit: '20', ...(cursor && { cursor }) });
    const res = await fetch(`${SITE.blog.archiveApi}?${query}`, { signal });
    if (!res.ok) throw new Error(`archive API ${res.status}`);
    const { posts, nextCursor } = await res.json();
    all.push(...posts);
    if (!nextCursor) break;
    cursor = nextCursor;
  }
  if (!all.length) throw new Error('archive API returned no posts');
  return all
    .filter(p => p.audience === 'everyone')
    .map(p => ({
      slug: p.slug,
      title: p.title,
      subtitle: p.subtitle || '',
      date: p.post_date,
      url: p.canonical_url,
      description: (p.description || '').slice(0, 300),
    }));
}

// One post's full text as markdown.
export async function fetchPostMarkdown(slug, { timeoutMs = 15000 } = {}) {
  const res = await fetch(`${SITE.blog.url}api/v1/posts/${encodeURIComponent(slug)}`, { signal: AbortSignal.timeout(timeoutMs) });
  if (!res.ok) throw new Error(`posts API ${res.status}`);
  const md = htmlToMd((await res.json()).body_html || '');
  if (!md) throw new Error('posts API returned no body');
  return md;
}
