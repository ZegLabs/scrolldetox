import { normalizeSettings, type DetoxSettings } from '@scrolldetox/core';

export const SETTINGS_KEY = 'settings';

export async function loadSettings(): Promise<DetoxSettings> {
  const stored = await browser.storage.sync.get(SETTINGS_KEY);
  return normalizeSettings(stored[SETTINGS_KEY]);
}

export async function saveSettings(settings: DetoxSettings): Promise<void> {
  await browser.storage.sync.set({ [SETTINGS_KEY]: settings });
}
