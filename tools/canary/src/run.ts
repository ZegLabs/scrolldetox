/**
 * Daily canary: checks the CURRENT working tree's extension + rules against live Instagram.
 *
 *   pnpm canary               headed run (default)
 *   pnpm canary --headless    no window
 *   pnpm canary --no-fixtures don't refresh test fixtures on success
 *
 * Writes tools/canary/out/<timestamp>/{report.json,summary.md,*.png,fixtures/} and exits with
 * EXIT.PASS / BREAKAGE / AUTH / INFRA (see config.ts) so the daily job knows what to do.
 */
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Page } from 'playwright';
import { goto, launch, loginState, setRemoteRules, setSettings, type Session } from './browser.ts';
import { SCENARIOS, type Check, type ScenarioResult } from './checks.ts';
import { EXIT, EXTENSION_OUT, EXTENSION_PKG, FIXTURES_DIR, IG, OUT_ROOT, REPO, RULES_FILE } from './config.ts';
import { sanitizePage } from './sanitize.ts';

const argv = new Set(process.argv.slice(2));
const headless = argv.has('--headless');
const saveFixtures = !argv.has('--no-fixtures');

const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const OUT = join(OUT_ROOT, stamp);
mkdirSync(OUT, { recursive: true });
const rules = JSON.parse(readFileSync(RULES_FILE, 'utf8'));

interface Report {
  startedAt: string;
  finishedAt?: string;
  outcome: 'pass' | 'breakage' | 'auth' | 'infra';
  rulesVersion: number;
  scenarios: (ScenarioResult & { attempts: number; status: 'pass' | 'fail' | 'inconclusive' })[];
  fixtures: string[];
  warnings: string[];
  error?: string;
}
const report: Report = { startedAt: new Date().toISOString(), outcome: 'pass', rulesVersion: rules.version, scenarios: [], fixtures: [], warnings: [] };

function finish(code: number): never {
  report.finishedAt = new Date().toISOString();
  writeFileSync(join(OUT, 'report.json'), JSON.stringify(report, null, 2));
  writeFileSync(join(OUT, 'summary.md'), summary());
  writeFileSync(join(OUT_ROOT, 'latest.txt'), OUT);
  console.log(summary());
  console.log(`\nReport: ${OUT}`);
  process.exit(code);
}

function summary(): string {
  const icon = { pass: '✅', fail: '❌', inconclusive: '⚠️' } as const;
  const lines = [`# Canary ${report.outcome.toUpperCase()} — rules v${report.rulesVersion} — ${report.startedAt}`, ''];
  if (report.error) lines.push(`**Error:** ${report.error}`, '');
  for (const s of report.scenarios) {
    lines.push(`## ${icon[s.status]} ${s.scenario} (attempts: ${s.attempts})`);
    for (const c of s.checks) lines.push(`- ${icon[c.status]} ${c.name}: ${c.detail}`);
    lines.push('');
  }
  if (report.warnings.length) lines.push('## Warnings', ...report.warnings.map((w) => `- ${w}`), '');
  if (report.fixtures.length) lines.push('## Fixtures refreshed', ...report.fixtures.map((f) => `- ${f}`), '');
  return lines.join('\n');
}

const statusOf = (checks: Check[]) =>
  checks.some((c) => c.status === 'fail') ? 'fail' : checks.some((c) => c.status === 'inconclusive') ? 'inconclusive' : 'pass';

// 1. Build the extension from the working tree, with remote rules disabled.
console.log('Building canary extension…');
const build = spawnSync('pnpm', ['exec', 'wxt', 'build'], {
  cwd: EXTENSION_PKG,
  env: { ...process.env, SD_OUT_DIR: EXTENSION_OUT, WXT_RULES_URL: '' },
  stdio: 'pipe',
  shell: true,
  encoding: 'utf8',
});
if (build.status !== 0) {
  report.outcome = 'infra';
  report.error = `extension build failed:\n${(build.stdout + build.stderr).slice(-2000)}`;
  finish(EXIT.INFRA);
}

// 2. Browser + login check.
let session: Session;
try {
  session = await launch({ headless });
} catch (e) {
  report.outcome = 'infra';
  report.error = `browser failed to start (run \`pnpm --filter @scrolldetox/canary setup\`?): ${String(e)}`;
  finish(EXIT.INFRA);
}
const { page, worker, context } = session;

try {
  // The profile persists between runs: clear anything left behind so we always test the repo's rules.
  await setRemoteRules(worker, null);
  await setSettings(worker, {});
  await goto(page, IG + '/', 2000);
  await stopIfLoggedOut();
  const active = await page.evaluate(() => document.documentElement.hasAttribute('data-sd-active'));
  if (!active) {
    report.outcome = 'infra';
    report.error = 'Extension did not start on instagram.com (content script not running).';
    await page.screenshot({ path: join(OUT, 'no-extension.png') });
    await context.close();
    finish(EXIT.INFRA);
  }

  // 3. Scenarios. A scenario only counts as broken if it fails twice in a row (fresh page each time):
  //    feed content changes constantly, and a flaky canary must never wake the repair agent.
  for (const [name, fn] of Object.entries(SCENARIOS)) {
    let result: ScenarioResult | undefined;
    let attempts = 0;
    for (; attempts < 2; ) {
      attempts++;
      console.log(`→ ${name} (attempt ${attempts})`);
      result = await fn(page, worker);
      if (statusOf(result.checks) !== 'fail') break;
      await stopIfLoggedOut(); // a logout mid-run is not a breakage
      await page.screenshot({ path: join(OUT, `${name}-attempt${attempts}.png`) }).catch(() => {});
    }
    report.scenarios.push({ ...result!, attempts, status: statusOf(result!.checks) });
  }

  const failed = report.scenarios.some((s) => s.status === 'fail');
  report.outcome = failed ? 'breakage' : 'pass';

  // 4. On a clean pass, refresh the anonymized snapshot fixtures ("last known good").
  if (!failed && saveFixtures) await captureFixtures(page, worker);

  await context.close();
  finish(failed ? EXIT.BREAKAGE : EXIT.PASS);
} catch (e) {
  report.outcome = 'infra';
  report.error = String((e as Error)?.stack ?? e);
  await page.screenshot({ path: join(OUT, 'error.png') }).catch(() => {});
  await context.close().catch(() => {});
  finish(EXIT.INFRA);
}

async function stopIfLoggedOut() {
  if ((await loginState(page)) === 'in') return;
  report.outcome = 'auth';
  report.error = `Test account needs a human (logged out or asked to verify) at ${page.url()}. Run \`pnpm canary:login\`.`;
  await page.screenshot({ path: join(OUT, 'auth.png') }).catch(() => {});
  await context.close().catch(() => {});
  finish(EXIT.AUTH);
}

async function captureFixtures(page: Page, worker: Session['worker']) {
  const keepTexts = [
    ...rules.labels.ad, ...rules.labels.suggested, ...rules.labels.follow,
    'Search', 'Following', 'See all', 'Verified', 'More options', 'Original audio', 'Learn more', 'Shop now', 'Book now',
    'Install now', 'Sign up', 'Like', 'Comment', 'Share', 'Save', 'Home', 'Reels', 'Messages', 'Explore',
  ];
  const targets: { name: string; path: string; settings: Record<string, boolean> }[] = [
    { name: 'live-following', path: '/', settings: {} },
    { name: 'live-home', path: '/', settings: { followingFeed: false } },
    { name: 'live-explore', path: '/explore/', settings: {} },
  ];
  mkdirSync(join(OUT, 'fixtures'), { recursive: true });
  const written: string[] = [];
  for (const t of targets) {
    await setSettings(worker, t.settings);
    await goto(page, IG + t.path, 6000);
    const loc = await page.evaluate(() => ({ path: location.pathname, search: location.search }));
    const body = await page.evaluate(sanitizePage, { keepTexts, storyPrefixes: rules.labels.storyPrefixes, maxPosts: 12 });
    const meta = { ...loc, settings: t.settings, rulesVersion: rules.version, capturedAt: new Date().toISOString(), source: 'canary' };
    const file = `${t.name}.html`;
    writeFileSync(join(OUT, 'fixtures', file), `<!-- sd-fixture ${JSON.stringify(meta)} -->\n${body}\n`);
    written.push(file);
  }

  // Only promote the snapshots if the engine reproduces the live verdicts on them; otherwise the
  // anonymizer lost something the engine needs and the fixture would test the wrong thing.
  const backup = join(OUT, 'fixtures-previous');
  mkdirSync(backup, { recursive: true });
  for (const f of written) {
    try {
      copyFileSync(join(FIXTURES_DIR, f), join(backup, f));
    } catch {
      /* first capture */
    }
    copyFileSync(join(OUT, 'fixtures', f), join(FIXTURES_DIR, f));
  }
  const test = spawnSync('pnpm', ['--filter', '@scrolldetox/core', 'test'], { cwd: REPO, stdio: 'pipe', shell: true, encoding: 'utf8' });
  if (test.status === 0) {
    report.fixtures = written;
  } else {
    for (const f of written) {
      rmSync(join(FIXTURES_DIR, f), { force: true });
      try {
        copyFileSync(join(backup, f), join(FIXTURES_DIR, f));
      } catch {
        /* nothing to restore */
      }
    }
    report.warnings.push('New snapshots did not reproduce the live verdicts; kept the previous fixtures. See test output in fixture-test.log.');
    writeFileSync(join(OUT, 'fixture-test.log'), test.stdout + test.stderr);
  }
}
