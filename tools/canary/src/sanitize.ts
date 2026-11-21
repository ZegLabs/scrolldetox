/**
 * Turns the live page into an anonymized fixture. Runs INSIDE the page via page.evaluate, so it
 * must be self-contained (no imports, no outer variables).
 *
 * Keeps everything the engine reads: element order, tags (incl. img/video), role, aria-label
 * shape, href shape, presence of time[datetime], and label texts from an allowlist.
 * Drops everything personal: names, captions, image URLs, alt texts, comments, counts.
 * The live verdict (data-sd-hide) is kept as data-expect-hide so tests can compare.
 */
export interface SanitizeArgs {
  keepTexts: string[];
  /** aria-label prefixes whose shape is kept (names stripped), e.g. "Story by". */
  ariaPrefixes: string[];
  /** Keep at most this many feed items (article elements). */
  maxItems: number;
}

export function sanitizePage(args: SanitizeArgs): string {
  const keep = new Set(args.keepTexts);
  const EXACT_HREFS = new Set([
    '/', '#', '/reels/', '/explore/', '/explore/people/', '/direct/inbox/', '/legal/privacy/', '/legal/terms/',
  ]);
  const GENERIC_ARIA = new Set([
    'Home', 'Reels', 'Messages', 'Search', 'Explore', 'Notifications', 'New post', 'Create', 'Profile', 'Settings',
    'Like', 'Unlike', 'Comment', 'Share', 'Share Post', 'Save', 'Remove', 'More options', 'Verified', 'Next', 'Go back',
    'Audio is muted', 'Toggle audio', 'Play', 'Pause', 'Close', 'Instagram', 'Tags', 'Clip', 'Carousel',
  ]);
  const KEEP_ATTRS = new Set(['role', 'aria-label', 'href', 'datetime', 'placeholder', 'type', 'tabindex', 'aria-hidden']);
  const DROP_TAGS = new Set(['SCRIPT', 'STYLE', 'LINK', 'META', 'NOSCRIPT', 'IFRAME', 'TEMPLATE', 'OBJECT', 'EMBED']);

  const href = (h: string): string => {
    if (EXACT_HREFS.has(h)) return h;
    if (/^https?:/i.test(h)) return 'https://external.example/';
    const m = h.match(/^\/(p|reel|reels|stories|explore\/tags|explore\/locations|explore\/search)\//);
    if (m) return `/${m[1]}/X/`;
    if (/^\/[^/?#]+\/?$/.test(h)) return '/user/';
    return '/other/';
  };
  const aria = (a: string): string => {
    for (const p of args.ariaPrefixes) if (a.startsWith(p)) return `${p} user, not seen`;
    if (GENERIC_ARIA.has(a) || keep.has(a)) return a;
    return 'label';
  };
  const text = (t: string): string => {
    const s = t.trim();
    if (!s) return t;
    if (keep.has(s) || s === '•' || /^\d+[smhdw]$/.test(s)) return t;
    return 'x'.repeat(Math.min(s.length, 6));
  };

  const root = document.body.cloneNode(true) as HTMLElement;

  // Keep the first N posts only (fixtures stay small; virtualization keeps ~20 anyway).
  root.querySelectorAll('article').forEach((a, i) => {
    if (i >= args.maxItems) a.remove();
  });

  const walk = (el: Element) => {
    for (const child of Array.from(el.children)) {
      if (DROP_TAGS.has(child.tagName)) {
        child.remove();
        continue;
      }
      walk(child);
    }
    const verdict = el.getAttribute('data-sd-hide');
    // (data-sd-kind is engine bookkeeping and is dropped with the other attributes.)
    for (const attr of Array.from(el.attributes)) {
      if (!KEEP_ATTRS.has(attr.name)) el.removeAttribute(attr.name);
    }
    if (verdict) el.setAttribute('data-expect-hide', verdict);
    const h = el.getAttribute('href');
    if (h !== null) el.setAttribute('href', href(h));
    const a = el.getAttribute('aria-label');
    if (a !== null) el.setAttribute('aria-label', aria(a));
    if (el.hasAttribute('datetime')) el.setAttribute('datetime', '2026-01-01T00:00:00Z');
    if (el.tagName.toLowerCase() === 'svg') el.replaceChildren(); // icons: keep the tag, drop the paths
    for (const n of Array.from(el.childNodes)) {
      if (n.nodeType === Node.TEXT_NODE) n.textContent = text(n.textContent ?? '');
      else if (n.nodeType === Node.COMMENT_NODE) n.remove();
    }
  };
  walk(root);

  // Collapse empty wrapper noise a little: drop whitespace-only text nodes.
  const tw = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const empty: Node[] = [];
  while (tw.nextNode()) if (!tw.currentNode.textContent?.trim()) empty.push(tw.currentNode);
  empty.forEach((n) => n.parentNode?.removeChild(n));

  return root.innerHTML;
}
