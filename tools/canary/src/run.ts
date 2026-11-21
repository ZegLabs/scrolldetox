/**
 * Daily canary: checks the CURRENT working tree's extension + rules against the live sites.
 *
 *   pnpm canary                          all platforms (each needs its test account logged in)
 *   pnpm canary --platform instagram     one platform
 *   pnpm canary --headless               no window
 *   pnpm canary --no-fixtures            don't refresh test fixtures on success
 *
 * Writes tools/canary/out/<timestamp>/<platform>/{report.json,summary.md,*.png,fixtures/} and
 * out/<timestamp>/outcomes.json ({ "<platform>": "pass" | "warn" | "breakage" | "auth" | "infra" }).
 * Exit code: 1 if any platform broke (repair needed), else 2 if any needs a login, else 3 if any
 * infra error, else 0.
 */
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { goto, launch, setRemoteRules, setSettings, type Session } from './browser.ts';
import { EXIT, EXTENSION_OUT, EXTENSION_PKG, fixturesDir, OUT_ROOT, profileDir, REPO, rulesFile } from './config.ts';
import { CANARY_PLATFORMS } from './platforms/index.ts';
import { sanitizePage } from './sanitize.ts';
import { remoteRulesScenario } from './shared.ts';
import type { CanaryPlatform, Check, ScenarioContext, ScenarioResult, Status } from './types.ts';

/** warn = works but worse than the platform alone: tell a human, never auto-repair (exit 0). */
type Outcome = 'pass' | 'warn' | 'breakage' | 'auth' | 'infra';

interface Report {
  platform: string;
  startedAt: string;
  finishedAt?: string;
  outcome: Outcome;
  rulesVersion: number;
  scenarios: (ScenarioResult & { attempts: number; status: Status })[];
  fixtures: string[];
  warnings: string[];
  error?: string;
}

const args = process.argv.slice(2);
const flag = (f: string) => args.includes(f);
const only = args.includes('--platform') ? args[args.indexOf('--platform') + 1] : undefined;
const headless = flag('--headless');
const saveFixtures = !flag('--no-fixtures');

const platforms = CANARY_PLATFORMS.filter((p) => !only || p.id === only);
if (!platforms.length) {
  console.error(`Unknown platform "${only}". Known: ${CANARY_PLATFORMS.map((p) => p.id).join(', ')}`);
  process.exit(EXIT.INFRA);
}

const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const RUN_DIR = join(OUT_ROOT, stamp);
mkdirSync(RUN_DIR, { recursive: true });

const statusOf = (checks: Check[]): Status =>
  checks.some((c) => c.status === 'fail')
    ? 'fail'
    : checks.some((c) => c.status === 'warn')
      ? 'warn'
      : checks.some((c) => c.status === 'inconclusive')
        ? 'inconclusive'
        : 'pass';

function summary(r: Report): string {
  const icon = { pass: '✅', fail: '❌', inconclusive: '❔', warn: '⚠️' } as const;
  const lines = [`# ${r.platform}: ${r.outcome.toUpperCase()} — rules v${r.rulesVersion} — ${r.startedAt}`, ''];
  if (r.error) lines.push(`**Error:** ${r.error}`, '');
  for (const s of r.scenarios) {
    lines.push(`## ${icon[s.status]} ${s.scenario} (attempts: ${s.attempts})`);
    for (const c of s.checks) lines.push(`- ${icon[c.status]} ${c.name}: ${c.detail}`);
    lines.push('');
  }
  if (r.warnings.length) lines.push('## Warnings', ...r.warnings.map((w) => `- ${w}`), '');
  if (r.fixtures.length) lines.push('## Fixtures refreshed', ...r.fixtures.map((f) => `- ${f}`), '');
  return lines.join('\n');
}

// 1. Build the extension from the working tree, with remote rules disabled.
console.log('Building canary extension…');
const build = spawnSync('pnpm', ['exec', 'wxt', 'build'], {
  cwd: EXTENSION_PKG,
  env: { ...process.env, SD_OUT_DIR: EXTENSION_OUT, WXT_RULES_BASE: '' },
  stdio: 'pipe',
  shell: true,
  encoding: 'utf8',
});

const outcomes: Record<string, Outcome> = {};
for (const p of platforms) {
  const report = build.status === 0 ? await runPlatform(p) : buildFailed(p);
  outcomes[p.id] = report.outcome;
  const dir = join(RUN_DIR, p.id);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'report.json'), JSON.stringify(report, null, 2));
  writeFileSync(join(dir, 'summary.md'), summary(report));
  console.log('\n' + summary(report));
}
writeFileSync(join(RUN_DIR, 'outcomes.json'), JSON.stringify(outcomes, null, 2));
writeFileSync(join(OUT_ROOT, 'latest.txt'), RUN_DIR);
console.log(`Reports: ${RUN_DIR}`);

const all = Object.values(outcomes);
process.exit(
  all.includes('breakage') ? EXIT.BREAKAGE : all.includes('auth') ? EXIT.AUTH : all.includes('infra') ? EXIT.INFRA : EXIT.PASS,
);

// -------------------------------------------------------------------------------------------------

function buildFailed(p: CanaryPlatform): Report {
  return {
    platform: p.id, startedAt: new Date().toISOString(), outcome: 'infra', rulesVersion: 0, scenarios: [], fixtures: [], warnings: [],
    error: `extension build failed:\n${(build.stdout + build.stderr).slice(-2000)}`,
  };
}

async function runPlatform(p: CanaryPlatform): Promise<Report> {
  const OUT = join(RUN_DIR, p.id);
  mkdirSync(OUT, { recursive: true });
  const rules = JSON.parse(readFileSync(rulesFile(p.id), 'utf8'));
  const report: Report = {
    platform: p.id, startedAt: new Date().toISOString(), outcome: 'pass', rulesVersion: rules.version, scenarios: [], fixtures: [], warnings: [],
  };
  const done = (outcome: Outcome, error?: string) => {
    report.outcome = outcome;
    if (error) report.error = error;
    report.finishedAt = new Date().toISOString();
    return report;
  };

  let session: Session;
  try {
    session = await launch({ profileDir: profileDir(p.id), headless });
  } catch (e) {
    return done('infra', `browser failed to start (run \`pnpm canary:setup\`?): ${String(e)}`);
  }
  const { page, worker, context } = session;
  const ctx: ScenarioContext = {
    page,
    worker,
    rules,
    open: (path, settleMs) => goto(page, p.origin + path, settleMs),
    // Leave the site before changing settings: otherwise the open tab reacts to the change (e.g. a
    // redirect to the Following feed) and races with the next navigation.
    settings: async (features = {}) => {
      await page.goto('about:blank');
      await setSettings(worker, p.id, features);
    },
    disable: async () => {
      await page.goto('about:blank');
      await setSettings(worker, p.id, {}, false);
    },
    remoteRules: (r) => setRemoteRules(worker, p.id, r),
  };
  const loggedOut = async () => (await p.loginState(page)) === 'out';
  const authError = async () => {
    await page.screenshot({ path: join(OUT, 'auth.png') }).catch(() => {});
    return `${p.name} test account needs a human (logged out or asked to verify) at ${page.url()}. Run \`pnpm canary:login ${p.id}\`.`;
  };

  try {
    // The profile persists between runs: clear anything left behind so we always test the repo's rules.
    await ctx.remoteRules(null);
    await ctx.settings();
    await ctx.open('/', 2000);
    if (await loggedOut()) return done('auth', await authError());
    const active = await page.evaluate(() => document.documentElement.getAttribute('data-sd-platform'));
    if (active !== p.id) {
      await page.screenshot({ path: join(OUT, 'no-extension.png') });
      return done('infra', `Extension did not start the ${p.id} module (found: ${active ?? 'nothing'}).`);
    }

    // A scenario only counts as broken if it fails twice in a row (fresh page each time):
    // feeds change constantly, and a flaky canary must never wake the repair agent.
    const scenarios = { remoteRules: remoteRulesScenario(p), ...p.scenarios };
    for (const [name, fn] of Object.entries(scenarios)) {
      let result: ScenarioResult | undefined;
      let attempts = 0;
      while (attempts < 2) {
        attempts++;
        console.log(`→ ${p.id}/${name} (attempt ${attempts})`);
        result = await fn(ctx);
        if (statusOf(result.checks) !== 'fail') break;
        if (await loggedOut()) return done('auth', await authError()); // a logout mid-run is not a breakage
        await page.screenshot({ path: join(OUT, `${name}-attempt${attempts}.png`) }).catch(() => {});
      }
      report.scenarios.push({ ...result!, attempts, status: statusOf(result!.checks) });
    }

    const failed = report.scenarios.some((s) => s.status === 'fail');
    // On a clean pass, refresh the anonymized snapshot fixtures ("last known good").
    if (!failed && saveFixtures) await captureFixtures(p, ctx, report, OUT);
    const warned = report.scenarios.some((s) => s.status === 'warn');
    return done(failed ? 'breakage' : warned ? 'warn' : 'pass');
  } catch (e) {
    await page.screenshot({ path: join(OUT, 'error.png') }).catch(() => {});
    return done('infra', String((e as Error)?.stack ?? e));
  } finally {
    await context.close().catch(() => {});
  }
}

async function captureFixtures(p: CanaryPlatform, ctx: ScenarioContext, report: Report, OUT: string) {
  const keepTexts = p.keepTexts(ctx.rules);
  const ariaPrefixes = p.ariaPrefixes(ctx.rules);
  const target = fixturesDir(p.id);
  mkdirSync(join(OUT, 'fixtures'), { recursive: true });
  const written: string[] = [];
  for (const t of p.fixtures) {
    await ctx.settings(t.settings);
    await ctx.open(t.path, 6000);
    const loc = await ctx.page.evaluate(() => ({ path: location.pathname, search: location.search }));
    const body = await ctx.page.evaluate(sanitizePage, { keepTexts, ariaPrefixes, maxItems: 12 });
    const meta = { ...loc, settings: t.settings, rulesVersion: ctx.rules.version, capturedAt: new Date().toISOString(), source: 'canary' };
    const file = `${t.name}.html`;
    writeFileSync(join(OUT, 'fixtures', file), `<!-- sd-fixture ${JSON.stringify(meta)} -->\n${body}\n`);
    written.push(file);
  }

  // Only promote the snapshots if the platform module reproduces the live verdicts on them;
  // otherwise the anonymizer lost something the module needs and the fixture would test the wrong thing.
  const backup = join(OUT, 'fixtures-previous');
  mkdirSync(backup, { recursive: true });
  for (const f of written) {
    try {
      copyFileSync(join(target, f), join(backup, f));
    } catch {
      /* first capture */
    }
    copyFileSync(join(OUT, 'fixtures', f), join(target, f));
  }
  const test = spawnSync('pnpm', ['--filter', `@scrolldetox/platform-${p.id}`, 'test'], { cwd: REPO, stdio: 'pipe', shell: true, encoding: 'utf8' });
  if (test.status === 0) {
    report.fixtures = written;
    return;
  }
  for (const f of written) {
    rmSync(join(target, f), { force: true });
    try {
      copyFileSync(join(backup, f), join(target, f));
    } catch {
      /* nothing to restore */
    }
  }
  report.warnings.push('New snapshots did not reproduce the live verdicts; kept the previous fixtures. See fixture-test.log.');
  writeFileSync(join(OUT, 'fixture-test.log'), test.stdout + test.stderr);
}
