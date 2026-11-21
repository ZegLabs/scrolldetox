import { homedir } from 'node:os';
import { join, resolve } from 'node:path';

export const REPO = resolve(import.meta.dirname, '..', '..', '..');
export const EXTENSION_PKG = join(REPO, 'apps', 'extension');
/** Separate build so the canary never replaces the extension loaded in your own browser. */
export const EXTENSION_OUT = '.output-canary';
export const EXTENSION_DIR = join(EXTENSION_PKG, EXTENSION_OUT, 'chrome-mv3');
export const RULES_FILE = join(REPO, 'packages', 'core', 'rules', 'rules.json');
export const FIXTURES_DIR = join(REPO, 'packages', 'core', 'test', 'fixtures');
export const OUT_ROOT = join(REPO, 'tools', 'canary', 'out');

/**
 * Browser profile holding the TEST Instagram account's login. Lives outside the repo so the
 * session cookie can never be committed. Override with SD_CANARY_PROFILE.
 */
export const PROFILE_DIR =
  process.env.SD_CANARY_PROFILE ??
  join(process.env.LOCALAPPDATA ?? join(homedir(), '.local', 'share'), 'ScrollDetox', 'canary-profile');

export const IG = 'https://www.instagram.com';
/** Wide layout, so the right-hand sidebar is covered too. */
export const VIEWPORT = { width: 1400, height: 900 };

/** Exit codes, read by the daily job to decide what to do next. */
export const EXIT = {
  PASS: 0,
  /** Instagram changed something and ScrollDetox no longer works: hand to the repair agent. */
  BREAKAGE: 1,
  /** Test account logged out or asked to verify: a human must log in again. Never auto-repair. */
  AUTH: 2,
  /** Build failed, browser didn't start, network down... Not Instagram's fault. Never auto-repair. */
  INFRA: 3,
} as const;
