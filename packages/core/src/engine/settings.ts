import type { Features, PlatformAdapter } from './types';

/** Single source of truth for the product name, so a rename is a one-line change. */
export const PRODUCT_NAME = 'ScrollDetox';

export interface PlatformSettings {
  enabled: boolean;
  features: Features;
}

export interface DetoxSettings {
  /** Master switch for every platform. */
  enabled: boolean;
  platforms: Record<string, PlatformSettings>;
}

/** What one page needs: the master switch folded into the platform's own switch. */
export interface ActiveSettings {
  enabled: boolean;
  features: Features;
}

export function defaultFeatures(adapter: PlatformAdapter): Features {
  return Object.fromEntries(adapter.features.map((f) => [f.key, f.default]));
}

/**
 * Merge stored settings with defaults for every known platform. Forward compatible (new features
 * get their default) and migrates the v0.1–v0.2 flat Instagram-only format.
 */
export function normalizeSettings(stored: unknown, adapters: readonly PlatformAdapter[]): DetoxSettings {
  const obj = stored && typeof stored === 'object' ? (stored as Record<string, unknown>) : {};
  const legacy = !('platforms' in obj) && Object.keys(obj).some((k) => k !== 'enabled');
  const storedPlatforms = (legacy ? { instagram: { enabled: true, features: obj } } : obj.platforms) as
    | Record<string, unknown>
    | undefined;

  const platforms: Record<string, PlatformSettings> = {};
  for (const a of adapters) {
    const p = (storedPlatforms?.[a.id] ?? {}) as { enabled?: unknown; features?: Record<string, unknown> };
    const features = defaultFeatures(a);
    for (const f of a.features) {
      const v = p.features?.[f.key];
      if (typeof v === 'boolean') features[f.key] = v;
    }
    platforms[a.id] = { enabled: typeof p.enabled === 'boolean' ? p.enabled : true, features };
  }
  return { enabled: typeof obj.enabled === 'boolean' ? obj.enabled : true, platforms };
}

export function activeSettings(s: DetoxSettings, adapter: PlatformAdapter): ActiveSettings {
  const p = s.platforms[adapter.id] ?? { enabled: true, features: defaultFeatures(adapter) };
  return { enabled: s.enabled && p.enabled, features: p.features };
}
