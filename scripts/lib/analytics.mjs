// Google Analytics 4. generate-agent-surface.mjs injects analyticsTag() into
// every HTML page it writes (the SPA shells, the static pages, 404.html), never
// into the source index.html, so `npm run dev` stays untracked. The hostname
// guard also skips `vite preview` and Netlify deploy previews (www.sshh.io 301s
// to the apex). netlify/functions/mcp.mjs reports tool calls to the same GA_ID.
//
// Page views: the default config sends one page_view per document, which is
// one per route because every route is a full page load (no client-side
// router). Back/Forward restores from the bfcache re-run nothing and gtag
// sends nothing for them, so pageshow sends that page_view. The stream has
// history-based page views enabled; if you add pushState routing, check for
// duplicate page_views. color_scheme is set on the config, so it goes out with
// every event.
//
// Clicks: one delegated listener classifies any link by its URL, so pages need
// no markup and a new link is tracked by existing. The listener only observes;
// navigation never depends on gtag. auxclick covers middle-click, which opens a
// tab without firing click. The Contact button sends its own
// contact_click (src/components/Index.jsx).

import SITE from '../../src/site-data.js';

export const GA_ID = 'G-V2W5KN91T9';

const host = url => new URL(url).hostname;

// { 'https://github.com/sshh12': 'github', ... }; includes the blog feed (RSS).
const NETWORKS = Object.fromEntries(
  [...SITE.socials, ...SITE.profiles].map(s => [s.url.replace(/\/$/, ''), s.label.toLowerCase().replace(/\W+/g, '_')])
);

export const analyticsTag = ({ notFound = false } = {}) => String.raw`<script>
if (location.hostname === 'sshh.io') {
  const slug = path => path.replace(/^\/|\/$/g, '').replace(/\W/g, '_') || 'home';
  const scheme = () => ({ color_scheme: matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light' });
  const networks = ${JSON.stringify(NETWORKS)};
  window.dataLayer = window.dataLayer || [];
  window.gtag = function () { dataLayer.push(arguments); };
  gtag('js', new Date());
  gtag('config', '${GA_ID}', scheme());
  const ga = document.createElement('script');
  ga.async = true;
  ga.src = 'https://www.googletagmanager.com/gtag/js?id=${GA_ID}';
  document.head.appendChild(ga);
  addEventListener('pageshow', e => { if (e.persisted) gtag('event', 'page_view', scheme()); });${
    notFound ? `\n  gtag('event', 'page_not_found', { missing_path: location.pathname });` : ''
  }
  const onClick = e => {
    const a = e.target.closest && e.target.closest('a[href]');
    if (!a || (e.type === 'auxclick' && e.button !== 1)) return;
    const p = { placement: ${notFound ? `'not_found'` : 'slug(location.pathname)'} + '_page' };
    let name;
    if (a.hostname === location.hostname) {
      if (a.hash && a.pathname === location.pathname) return;
      name = 'navigation_click';
      p.navigation_target = slug(a.pathname);
    } else if (/^https?:$/.test(a.protocol)) {
      p.destination_host = a.hostname;
      p.link_url = a.href;
      const network = networks[a.href.replace(/\/$/, '')];
      const post = a.pathname.match(/^\/p\/([^/]+)/);
      if (network) {
        name = 'social_click';
        p.network = network;
      } else if (a.hostname === '${host(SITE.coffeeChat.scheduleUrl)}') {
        name = 'booking_click';
      } else if (a.hostname !== '${host(SITE.blog.url)}') {
        name = 'outbound_click';
      } else if (post) {
        name = 'post_click';
        p.post_slug = post[1];
      } else {
        name = 'navigation_click';
        p.navigation_target = 'blog';
      }
    } else return;
    gtag('event', name, p);
  };
  document.addEventListener('click', onClick);
  document.addEventListener('auxclick', onClick);
}
</script>`;
