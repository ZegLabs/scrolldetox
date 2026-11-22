/**
 * Builds dist/ for scrolldetox.zeglabs.com:
 *  - the static pages from src/ (features list generated from the platform modules)
 *  - /rules/v1/<platform>.json, copied from packages/platforms/<platform>/rules/rules.json
 *    (what every installed extension downloads; validated by the platform tests in CI before deploy)
 */
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const REPO = resolve(ROOT, '..', '..');
const SRC = join(ROOT, 'src');
const DIST = join(ROOT, 'dist');
const SITE = 'https://scrolldetox.zeglabs.com';
/** Bump when the privacy policy text changes (not on every build). */
const PRIVACY_UPDATED = '23 November 2026';

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

// ---- platform modules -------------------------------------------------------------------------
const PLATFORMS_DIR = join(REPO, 'packages', 'platforms');
const platforms = [];
for (const id of readdirSync(PLATFORMS_DIR).sort()) {
  const dir = join(PLATFORMS_DIR, id);
  const rulesPath = join(dir, 'rules', 'rules.json');
  if (!existsSync(rulesPath)) continue;
  const pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'));
  const rules = JSON.parse(readFileSync(rulesPath, 'utf8'));
  if (rules.platform !== id) throw new Error(`${rulesPath}: "platform" is ${rules.platform}, expected ${id}`);
  // features.ts only has a type import, which Node's type stripping removes.
  const { FEATURES } = await import(pathToFileURL(join(dir, 'src', 'features.ts')).href);
  platforms.push({ id, name: pkg.displayName ?? id, rules, features: FEATURES });
}
if (!platforms.length) throw new Error('no platform modules found');

// ---- pages ------------------------------------------------------------------------------------
rmSync(DIST, { recursive: true, force: true });
cpSync(SRC, DIST, { recursive: true });

const featuresHtml = platforms
  .map(
    (p) => `<p class="platform-name">${esc(p.name)}</p>
      <div class="cards">
        ${p.features
          .map((f) => `<article class="card"><span class="tag">${esc(f.group)}</span><h3>${esc(f.label)}</h3><p>${esc(f.hint)}.</p></article>`)
          .join('\n        ')}
      </div>`,
  )
  .join('\n');
const platformsHtml = platforms.map((p) => `<li class="live">${esc(p.name)} <span>Available</span></li>`).join('\n        ');

const fill = (file, vars) => {
  const path = join(DIST, file);
  let html = readFileSync(path, 'utf8');
  for (const [k, v] of Object.entries(vars)) html = html.replaceAll(`{{${k}}}`, v);
  writeFileSync(path, html);
};
fill('index.html', { FEATURES: featuresHtml, PLATFORMS: platformsHtml });
fill('privacy/index.html', { UPDATED: PRIVACY_UPDATED });

// ---- published rules ---------------------------------------------------------------------------
const RULES_OUT = join(DIST, 'rules', 'v1');
mkdirSync(RULES_OUT, { recursive: true });
for (const p of platforms) writeFileSync(join(RULES_OUT, `${p.id}.json`), JSON.stringify(p.rules));
writeFileSync(
  join(RULES_OUT, 'index.json'),
  JSON.stringify({ platforms: Object.fromEntries(platforms.map((p) => [p.id, { version: p.rules.version }])) }, null, 2),
);

// ---- headers, robots, sitemap -----------------------------------------------------------------
writeFileSync(
  join(DIST, '_headers'),
  `/*
  X-Content-Type-Options: nosniff
  Referrer-Policy: strict-origin-when-cross-origin
  Content-Security-Policy: default-src 'self'; script-src https://static.cloudflareinsights.com; connect-src 'self' https://cloudflareinsights.com; object-src 'none'; base-uri 'none'; frame-ancestors 'none'
/sitemap.xml
  ! Content-Security-Policy
${['/favicon.ico', '/favicon-32.png', '/icon-128.png', '/og.png', '/img/*'].map((p) => `${p}
  ! Content-Security-Policy
`).join('')}/rules/*
  Cache-Control: no-cache
  Access-Control-Allow-Origin: *
`,
);
writeFileSync(join(DIST, 'robots.txt'), `User-agent: *\nAllow: /\nDisallow: /rules/\nSitemap: ${SITE}/sitemap.xml\n`);
// <lastmod> = last commit that touched the page's source (today if it has uncommitted changes or git is unavailable).
const lastmod = (srcFile) => {
  const today = new Date().toISOString().slice(0, 10);
  try {
    const opts = { cwd: SRC, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] };
    if (execFileSync('git', ['status', '--porcelain', '--', srcFile], opts).trim()) return today;
    return execFileSync('git', ['log', '-1', '--format=%cs', '--', srcFile], opts).trim() || today;
  } catch {
    return today;
  }
};
const pages = [
  ['/', 'index.html'],
  ['/privacy/', 'privacy/index.html'],
  ['/support/', 'support/index.html'],
];
writeFileSync(
  join(DIST, 'sitemap.xml'),
  `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${pages.map(([path, file]) => `  <url>
    <loc>${SITE}${path}</loc>
    <lastmod>${lastmod(file)}</lastmod>
  </url>`).join('\n')}
</urlset>
`,
);

console.log(`Built dist/ with ${platforms.length} platform(s): ${platforms.map((p) => `${p.id} (rules v${p.rules.version})`).join(', ')}`);
