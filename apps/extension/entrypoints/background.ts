import { REMOTE_RULES_KEY, RULES_URL } from '../utils/rules';

const ALARM = 'refresh-rules';
const REFRESH_MINUTES = 6 * 60;

/**
 * Downloads published rules (plain JSON data, never code) so selector fixes reach users without
 * a store release. Only a quick shape check happens here; the full check (acceptRules) runs where
 * a Document is available, and anything it rejects falls back to the built-in rules.
 */
async function refreshRules() {
  if (!RULES_URL) return;
  try {
    const res = await fetch(RULES_URL, { cache: 'no-store' });
    if (!res.ok) return;
    const json: unknown = await res.json();
    if (!json || typeof json !== 'object' || typeof (json as { version?: unknown }).version !== 'number') return;
    const current = (await browser.storage.local.get(REMOTE_RULES_KEY))[REMOTE_RULES_KEY] as { version?: number } | undefined;
    if (current?.version === (json as { version: number }).version) return; // unchanged; avoid waking tabs
    await browser.storage.local.set({ [REMOTE_RULES_KEY]: json });
  } catch {
    // Offline or host unreachable: keep whatever we have.
  }
}

export default defineBackground(() => {
  browser.runtime.onInstalled.addListener(() => void refreshRules());
  browser.runtime.onStartup.addListener(() => void refreshRules());
  // Re-creating an alarm restarts its timer, and the service worker wakes up often; create once.
  void browser.alarms.get(ALARM).then((existing) => {
    if (!existing) browser.alarms.create(ALARM, { periodInMinutes: REFRESH_MINUTES });
  });
  browser.alarms.onAlarm.addListener((a) => {
    if (a.name === ALARM) void refreshRules();
  });
});
