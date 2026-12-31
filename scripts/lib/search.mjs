// Keyword ranking shared by the MCP function and WebMCP. Terms over three
// letters count double, ties keep the input order, and an empty query returns
// everything.
export function rank(items, query, textOf) {
  const terms = String(query || '').toLowerCase().split(/\s+/).filter(Boolean);
  if (!terms.length) return items;
  const score = text => terms.reduce((s, t) => s + (text.includes(t) ? (t.length > 3 ? 2 : 1) : 0), 0);
  return items
    .map(item => ({ item, s: score(textOf(item).toLowerCase()) }))
    .filter(r => r.s > 0)
    .sort((a, b) => b.s - a.s)
    .map(r => r.item);
}
