# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Development Commands

- `npm run dev` - Start Vite development server (the two React routes only; the static pages exist after a build)
- `npm run build` - Build for production: Vite, then `scripts/generate-agent-surface.mjs` (outputs to `dist/`)
- `npm run preview` - Preview production build locally
- `npm run agent-check -- --base <url>` - Check a deploy's pages, redirects, headers, and MCP server (default: https://sshh.io)

## Project Architecture

This is a personal website for Shrivu Shankar built with Vite + React. Hosted on Netlify.

### Routes

| Path | Source |
|------|--------|
| `/` | React: `src/components/Index.jsx` |
| `/coffee-chat` | React: `src/components/CoffeeChat.jsx`. Its copy is mirrored in `coffeeMdBody` in the generator; keep them in sync |
| `/about`, `/writing`, `/privacy`, `/developers` | Static HTML written by the generator from markdown bodies |
| any unknown path | `public/404.html`, a template the generator fills |
| `/mcp` | `netlify/functions/mcp.mjs`, a read-only MCP server |
| `/code`, `/code.md`, `/projects.json`, `/api/v1/projects.json` | Retired: redirect to GitHub (`netlify.toml`) |
| `/contact`, `/contact.md` | Retired: redirect to `/`. Contact is a button on the homepage that copies `SITE.email` and shows it in a popup |

`src/App.jsx` picks the React view from the path. There is no client-side router: every route is a full page load.

### Where data comes from

- **Identity, links, email**: `src/site-data.js`, the single source for the app, the generator, and the MCP server. Don't hardcode these elsewhere. The exceptions, to update by hand: the title and description tags in `index.html`, `scripts/og-card.html`, and the career sentence in `aboutMdBody`.
- **Projects**: there is no project list in this repo. "Projects" means the public, non-fork, non-archived repos of GitHub user `sshh12`, most-starred first. `scripts/lib/github.mjs` fetches them for the generator (`llms.txt`, `llms-full.txt`), the MCP server, and WebMCP. No page shows them.
- **Blog posts**: the Substack archive API, through `scripts/lib/substack.mjs`.
- **Snapshots**: each build refreshes `scripts/data/` (`blog-archive.json`, `posts-cache.json`, `repos.json`, and `snapshots.mjs`, the same data as a module for the MCP function). They are committed, and used whenever a live fetch fails, so a network error never fails the build. The build log says `using committed snapshot` when that happens; if it persists, an upstream API has changed.
- `GITHUB_TOKEN` (optional env var) raises the GitHub rate limit.

### Build & Deploy

- `scripts/generate-agent-surface.mjs` runs after `vite build`. It emits the agent surface (`llms.txt`, sitemap, `.md` mirrors, `posts.json`, OpenAPI, `.well-known/*`), the static pages, `404.html`, and the per-route SPA shells (`index.html`, `coffee-chat.html`), each with its own title, canonical, OG tags, prerendered content, and JSON-LD.
- Netlify serves `coffee-chat.html` at `/coffee-chat` (pretty URLs), so there are no SPA rewrites in `netlify.toml`; a new SPA route needs a `writeAppRoute()` call in the generator.
- `netlify/edge-functions/markdown.js` serves the `.md` mirror for `Accept: text/markdown` (add new pages to its two lists); `notfound.js` answers 404s in markdown or JSON when asked. Edge functions run before redirects.
- `src/webmcp.js` registers in-page tools for browsers with the experimental WebMCP API.
- The MCP tools are described twice: in `netlify/functions/mcp.mjs` and in `MCP_TOOLS` in the generator (the server card). Keep them in sync.

### Analytics (GA4 `G-V2W5KN91T9`)

- The tag is `analyticsTag()` in `scripts/lib/analytics.mjs`, injected into every HTML page the generator writes, including `404.html`. It is not in the source `index.html`, so `npm run dev` is untracked, and it only runs when `location.hostname === 'sshh.io'` (skips `vite preview` and Netlify deploy previews).
- One `page_view` per document plus one on bfcache Back/Forward restores. Don't add manual `page_view` calls. `color_scheme` (`light`/`dark`, the system setting) is sent with every event.
- One delegated listener classifies every link by URL, on click and middle-click. Pages need no markup, and a new link is tracked automatically:

| Event | When | Parameters |
|-------|------|------------|
| `contact_click` | the homepage Contact button, sent by `Index.jsx` | `contact_method: 'copy_email'` (never the address) |
| `booking_click` | the scheduler host in `SITE.coffeeChat.scheduleUrl` | |
| `post_click` | `blog.sshh.io/p/<slug>` | `post_slug` |
| `social_click` | a URL in `SITE.socials` or `SITE.profiles` (includes the RSS feed) | `network` |
| `navigation_click` | a page on this site, or the blog | `navigation_target` (`home`, `coffee_chat`, `blog`, ...) |
| `outbound_click` | any other external link | |
| `page_not_found` | the 404 page loads | `missing_path` |
| `mcp_tool_call` | an MCP tool runs (server side) | `tool_name`, `client` |

- Click events carry `placement` (`<path>_page`: `home_page`, `about_page`, ...; `not_found_page` on 404s), and external ones add `destination_host` and `link_url`.
- `mcp_tool_call` goes through the GA4 Measurement Protocol and is sent only when the `GA_API_SECRET` env var is set in Netlify. It never includes queries or other arguments.
- GA4 reports only show custom parameters that are registered as custom dimensions in the GA admin.
- The privacy page copy (`privacyMdBody` in the generator) describes all this; keep it accurate if tracking changes.

### Design System

`src/index.css` is the only source for tokens (colors, fonts, easing), the reset, and the page and prose styles. Read the values there; they are deliberately not repeated here. The background and accent are also typed into the theme-color tags in `index.html`, `public/manifest.json`, and `public/favicon.svg`.

**How styles reach every page.** `index.html` links `src/index.css`, and the generator links the stylesheet Vite built from the static pages and `404.html`. The block between `shared-head:start` and `shared-head:end` in `index.html` (icons, theme, fonts, footer script) is copied into those pages too. So a change to either reaches the whole site after a build. Never put page CSS in the generator or in `404.html`.

- **Subpage layout**: `<main class="page">` with `.page-back`, `.page-title`, then `.prose` around the content. The React coffee chat page, the static pages, and the prerendered content all use it.
- `src/components/Index.css` holds only the landing page and coffee chat extras.
- **Theme**: follows the system through `color-scheme` and `light-dark()` tokens. `?theme=light` or `?theme=dark` overrides it for that page load. There is no toggle, and nothing is stored in the browser.
- **Footer**: `public/shear.js` mounts the decorative canvas at the end of `<body>` on every page. Its colors are the `--shear-*` tokens. While an element with `data-excite="<mood>"` is hovered or focused, the water reacts and comes up into view. Each home page link and the Schedule button has its own mood, listed in `MOODS`.

**Fonts**: Plus Jakarta Sans for headings (`--font-display`), Schibsted Grotesk for body text (`--font-body`).

**Conventions**:
- Transitions use `var(--ease)`
- Icons are inline SVGs using `currentColor`; no icon libraries
- Spacing uses `clamp()` for responsive padding
