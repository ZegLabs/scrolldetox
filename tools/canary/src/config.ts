import { homedir } from 'node:os';
import { join, resolve } from 'node:path';

export const REPO = resolve(import.meta.dirname, '..', '..', '..');
export const EXTENSION_PKG = join(REPO, 'apps', 'extension');
/** Separate build so the canary never replaces the extension loaded in your own browser. */
export const EXTENSION_OUT = '.output-canary';
export const EXTENSION_DIR = join(EXTENSION_PKG, EXTENSION_OUT, 'chrome-mv3');
export const OUT_ROOT = join(REPO, 'tools', 'canary', 'out');

/** Where a platform module lives in the repo. */
export const platformDir = (id: string) => join(REPO, 'packages', 'platforms', id);
export const rulesFile = (id: string) => join(platformDir(id), 'rules', 'rules.json');
export const fixturesDir = (id: string) => join(platformDir(id), 'test', 'fixtures');

/**
 * Browser profile holding a platform's TEST account login (one per platform). Lives outside the
 * repo so session cookies can never be committed. Override the root with SD_CANARY_PROFILES.
 */
export const profileDir = (id: string) =>
  join(
    process.env.SD_CANARY_PROFILES ??
      join(process.env.LOCALAPPDATA ?? join(homedir(), '.local', 'share'), 'ScrollDetox', 'canary-profiles'),
    id,
  );

/** Wide layout, so desktop sidebars are covered too. */
export const VIEWPORT = { width: 1400, height: 900 };

/** Exit codes, read by the daily job to decide what to do next. */
export const EXIT = {
  PASS: 0,
  /** The platform changed something and ScrollDetox no longer works: hand to the repair agent. */
  BREAKAGE: 1,
  /** A test account is logged out or asked to verify: a human must log in again. Never auto-repair. */
  AUTH: 2,
  /** Build failed, browser didn't start, network down... Not the platform's fault. Never auto-repair. */
  INFRA: 3,
} as const;
