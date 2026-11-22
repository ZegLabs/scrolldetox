/**
 * Checks dist/ before every deploy: pages have SEO basics, internal links resolve, no unfilled
 * placeholders or third-party resources, and every published rules file is well-formed.
 * (Whether the rules are *correct* is decided by the platform tests, which run first in CI.)
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const DIST = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'dist');
const errors = [];
const err = (m) => errors.push(m);

const walk = (d) => readdirSync(d).flatMap((f) => (statSync(join(d, f)).isDirectory() ? walk(join(d, f)) : [join(d, f)]));
const files = walk(DIST);
const rel = (f) => f.slice(DIST.length).replace(/\\/g, '/');

for (const need of ['/index.html', '/privacy/index.html', '/support/index.html', '/404.html', '/styles.css', '/favicon.svg', '/favicon.ico', '/og.png', '/robots.txt', '/sitemap.xml', '/_headers', '/rules/v1/index.json']) {
  if (!existsSync(join(DIST, need))) err(`missing ${need}`);
}

for (const f of files.filter((x) => x.endsWith('.html'))) {
  const html = readFileSync(f, 'utf8');
  const name = rel(f);
  if (/\{\{[A-Z_]+\}\}/.test(html)) err(`${name}: unfilled placeholder`);
  if (!/<title>[^<]{10,70}<\/title>/.test(html)) err(`${name}: missing or odd-length <title>`);
  if (!name.endsWith('404.html')) {
    if (!/<meta name="description" content="[^"]{50,170}"/.test(html)) err(`${name}: meta description missing or not 50–170 chars`);
    if (!/<link rel="canonical" href="https:\/\/scrolldetox\.zeglabs\.com\//.test(html)) err(`${name}: canonical missing`);
  }
  // Only executable scripts are banned (JSON-LD is data). Third-party resources would break the
  // "no tracking" promise and the CSP.
  for (const m of html.matchAll(/<script(?![^>]*application\/ld\+json)[^>]*>/g)) err(`${name}: executable <script> found: ${m[0]}`);
  for (const m of html.matchAll(/(?:src|href)="(https?:\/\/[^"]+)"/g)) {
    if (/^https:\/\/(scrolldetox\.zeglabs\.com|zeglabs\.com)\//.test(m[1])) continue;
    // Plain <a> links (not loaded resources) to the extension's store listing are fine.
    if (/^https:\/\/chromewebstore\.google\.com\/detail\/jmpagibjgeamnebabojabeecaocajehi$/.test(m[1]) && /<a\s[^>]*$/.test(html.slice(0, m.index))) continue;
    err(`${name}: external resource ${m[1]}`);
  }
  for (const m of html.matchAll(/href="(\/[^"#]*)(#[^"]*)?"/g)) {
    const path = m[1];
    const target = path.endsWith('/') ? join(DIST, path, 'index.html') : join(DIST, path);
    if (!existsSync(target)) err(`${name}: broken internal link ${path}`);
  }
}

// Published rules: parseable, platform matches the file name, version positive.
const index = JSON.parse(readFileSync(join(DIST, 'rules', 'v1', 'index.json'), 'utf8'));
for (const [id, meta] of Object.entries(index.platforms)) {
  const p = join(DIST, 'rules', 'v1', `${id}.json`);
  if (!existsSync(p)) {
    err(`rules/v1/${id}.json missing`);
    continue;
  }
  const r = JSON.parse(readFileSync(p, 'utf8'));
  if (r.platform !== id) err(`rules/v1/${id}.json: platform is ${r.platform}`);
  if (!Number.isInteger(r.version) || r.version < 1 || r.version !== meta.version) err(`rules/v1/${id}.json: bad version`);
}

if (errors.length) {
  console.error(`✗ ${errors.length} problem(s):\n  - ${errors.join('\n  - ')}`);
  process.exit(1);
}
console.log(`✓ dist/ OK (${files.length} files, ${Object.keys(index.platforms).length} rules file(s))`);
