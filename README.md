# SSHH.IO

Personal website for [Shrivu Shankar](https://sshh.io). Built with Vite + React, hosted on Netlify.

## Development

```bash
npm install
npm run dev       # Start dev server at localhost:5173
npm run build     # Production build → dist/
npm run preview   # Preview production build locally
npm run agent-check -- --base <url>   # Check a deploy (default: https://sshh.io)
```

The build pulls the blog archive from Substack and the repo list from GitHub, and falls back to the snapshots in `scripts/data/` when either is unreachable.

## Pages

- `/` — Landing page (React)
- `/coffee-chat` — Coffee chat scheduling (React)
- `/about`, `/writing`, `/privacy`, `/developers` — static pages written by `scripts/generate-agent-surface.mjs`
- `/mcp` — Read-only MCP server (Netlify Function); see also `/llms.txt`

`/code` redirects to [GitHub](https://github.com/sshh12?tab=repositories), and contact is by email.

The theme follows the system setting. Add `?theme=light` or `?theme=dark` to force one.

See [AGENTS.md](AGENTS.md) for how it all fits together.
