import { activeSettings, startDetox } from '@scrolldetox/core';
import { adapterForHost, PLATFORMS } from '../platforms';
import { activeRules, remoteRulesKey } from '../utils/rules';
import { parseSettings, SETTINGS_KEY } from '../utils/storage';

/** One content script for every supported platform; the platform module is picked by hostname. */
export default defineContentScript({
  matches: PLATFORMS.flatMap((p) => p.matches),
  runAt: 'document_start',
  async main() {
    const adapter = adapterForHost(location.hostname);
    if (!adapter) return;

    // Read settings and rules before touching anything, so a disabled option never flashes or redirects.
    const [stored, active] = await Promise.all([browser.storage.sync.get(SETTINGS_KEY), activeRules(adapter, document)]);
    if (active.reason) console.warn(`[ScrollDetox] ${adapter.id} rules rejected (${active.reason}); using built-in rules`);
    const detox = startDetox(window, adapter, activeSettings(parseSettings(stored[SETTINGS_KEY]), adapter), active.rules);

    browser.storage.onChanged.addListener(async (changes, area) => {
      if (area === 'sync' && changes[SETTINGS_KEY]) {
        detox.update(activeSettings(parseSettings(changes[SETTINGS_KEY].newValue), adapter));
      }
      if (area === 'local' && changes[remoteRulesKey(adapter.id)]) {
        const next = await activeRules(adapter, document);
        if (next.reason) console.warn(`[ScrollDetox] ${adapter.id} rules rejected (${next.reason}); using built-in rules`);
        detox.setRules(next.rules);
      }
    });
  },
});
