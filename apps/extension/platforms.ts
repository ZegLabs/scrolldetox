import type { PlatformAdapter } from '@scrolldetox/core';
import { instagram } from '@scrolldetox/platform-instagram';

/**
 * The platform modules this extension ships with.
 * Adding Facebook / YouTube / TikTok = create packages/platforms/<name> implementing
 * PlatformAdapter, add the dependency, and add it here. Nothing else changes.
 */
export const PLATFORMS: readonly PlatformAdapter[] = [instagram as unknown as PlatformAdapter];

export function adapterForHost(hostname: string): PlatformAdapter | undefined {
  return PLATFORMS.find((p) => p.hosts.includes(hostname));
}

export function adapterById(id: string): PlatformAdapter | undefined {
  return PLATFORMS.find((p) => p.id === id);
}
