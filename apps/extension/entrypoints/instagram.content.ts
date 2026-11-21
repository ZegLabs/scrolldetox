import { normalizeSettings, startDetox } from '@scrolldetox/core';
import { SETTINGS_KEY } from '../utils/storage';

export default defineContentScript({
  matches: ['*://www.instagram.com/*'],
  runAt: 'document_start',
  async main() {
    // Read settings before touching anything, so a disabled option never flashes or redirects.
    const stored = await browser.storage.sync.get(SETTINGS_KEY);
    const detox = startDetox(window, normalizeSettings(stored[SETTINGS_KEY]));

    browser.storage.onChanged.addListener((changes, area) => {
      if (area === 'sync' && changes[SETTINGS_KEY]) {
        detox.update(normalizeSettings(changes[SETTINGS_KEY].newValue));
      }
    });
  },
});
