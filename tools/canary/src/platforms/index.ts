import type { CanaryPlatform } from '../types.ts';
import { instagram } from './instagram/index.ts';

/**
 * Platforms with live checks. Adding one = create src/platforms/<id>/index.ts (same id as
 * packages/platforms/<id>), add it here, then `pnpm canary:login <id>` with that platform's test account.
 */
export const CANARY_PLATFORMS: readonly CanaryPlatform[] = [instagram];
