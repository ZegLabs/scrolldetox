import { normalizeSettings, startDetox } from '@scrolldetox/core';
import { activeRules, REMOTE_RULES_KEY } from '../utils/rules';
import { SETTINGS_KEY } from '../utils/storage';

export default defineContentScript({
  matches: ['*://www.instagram.com/*'],
  runAt: 'document_start',
  async main() {
    // Read settings and rules before touching anything, so a disabled option never flashes or redirects.
    const [stored, active] = await Promise.all([browser.storage.sync.get(SETTINGS_KEY), activeRules(document)]);
    if (active.reason) console.warn(`[ScrollDetox] remote rules rejected (${active.reason}); using built-in rules`);
    const detox = startDetox(window, normalizeSettings(stored[SETTINGS_KEY]), active.rules);

    browser.storage.onChanged.addListener(async (changes, area) => {
      if (area === 'sync' && changes[SETTINGS_KEY]) {
        detox.update(normalizeSettings(changes[SETTINGS_KEY].newValue));
      }
      if (area === 'local' && changes[REMOTE_RULES_KEY]) {
        const next = await activeRules(document);
        if (next.reason) console.warn(`[ScrollDetox] remote rules rejected (${next.reason}); using built-in rules`);
        detox.setRules(next.rules);
      }
    });
  },
});
