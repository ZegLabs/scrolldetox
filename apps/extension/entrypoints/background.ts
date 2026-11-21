import { PLATFORMS } from '../platforms';
import { remoteRulesKey, RULES_BASE } from '../utils/rules';

const ALARM = 'refresh-rules';
const REFRESH_MINUTES = 6 * 60;

/**
 * Downloads each platform's published rules (plain JSON data, never code) so selector fixes reach
 * users without a store release. Only a quick shape check happens here; the full gate
 * (acceptRules) runs where a Document is available, and anything it rejects falls back to the
 * built-in rules. Platforms update independently.
 */
async function refreshRules() {
  if (!RULES_BASE) return;
  await Promise.all(
    PLATFORMS.map(async (p) => {
      try {
        const res = await fetch(`${RULES_BASE}${p.id}.json`, { cache: 'no-store' });
        if (!res.ok) return;
        const json = (await res.json()) as { platform?: unknown; version?: unknown };
        if (!json || json.platform !== p.id || typeof json.version !== 'number') return;
        const key = remoteRulesKey(p.id);
        const current = (await browser.storage.local.get(key))[key] as { version?: number } | undefined;
        if (current?.version === json.version) return; // unchanged; avoid waking tabs
        await browser.storage.local.set({ [key]: json });
      } catch {
        // Offline or host unreachable: keep whatever we have.
      }
    }),
  );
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
