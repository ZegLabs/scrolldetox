import { normalizeSettings, type DetoxSettings } from '@scrolldetox/core';
import { PLATFORMS } from '../platforms';

export const SETTINGS_KEY = 'settings';

export function parseSettings(stored: unknown): DetoxSettings {
  return normalizeSettings(stored, PLATFORMS);
}

export async function loadSettings(): Promise<DetoxSettings> {
  const stored = await browser.storage.sync.get(SETTINGS_KEY);
  return parseSettings(stored[SETTINGS_KEY]);
}

export async function saveSettings(settings: DetoxSettings): Promise<void> {
  await browser.storage.sync.set({ [SETTINGS_KEY]: settings });
}
