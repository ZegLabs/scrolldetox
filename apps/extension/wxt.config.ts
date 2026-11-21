import { defineConfig } from 'wxt';
import { PRODUCT_NAME } from '../../packages/core/src/engine/settings';

/**
 * Published rules location: <base><platform>.json. Override with WXT_RULES_BASE; set it to an
 * empty string to disable remote updates (the canary does this so it always tests the working tree).
 */
const RULES_BASE = process.env.WXT_RULES_BASE ?? 'https://scrolldetox.zeglabs.com/rules/v1/';
process.env.WXT_RULES_BASE = RULES_BASE;

export default defineConfig({
  // Separate output folders keep the canary build from replacing the one loaded in your browser.
  outDir: process.env.SD_OUT_DIR ?? '.output',
  manifest: {
    name: `${PRODUCT_NAME} – Block Reels, Ads & Endless Feeds | Digital Detox`,
    short_name: PRODUCT_NAME,
    description: 'Hide Reels, Explore, ads and suggested posts. See only the people you follow, and keep your DMs.',
    // Hosts come from the platform modules via the content script's matches (platforms.ts).
    permissions: ['storage', 'alarms'],
    host_permissions: RULES_BASE ? [new URL(RULES_BASE).origin + '/*'] : [],
    icons: { 16: 'icon/16.png', 32: 'icon/32.png', 48: 'icon/48.png', 128: 'icon/128.png' },
    action: { default_title: PRODUCT_NAME },
  },
});
