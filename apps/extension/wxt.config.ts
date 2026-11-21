import { defineConfig } from 'wxt';
import { PRODUCT_NAME } from '../../packages/core/src/settings';

/**
 * Remote rules location. Override with WXT_RULES_URL; set it to an empty string to disable
 * remote updates (the canary does this so it always tests the rules in the working tree).
 */
const RULES_URL = process.env.WXT_RULES_URL ?? 'https://scrolldetox.zeglabs.com/rules/v1.json';
process.env.WXT_RULES_URL = RULES_URL;

export default defineConfig({
  // Separate output folders keep the canary build from replacing the one loaded in your browser.
  outDir: process.env.SD_OUT_DIR ?? '.output',
  manifest: {
    name: `${PRODUCT_NAME} – Block Reels, Ads & Endless Feeds | Digital Detox`,
    short_name: PRODUCT_NAME,
    description: 'Hide Reels, Explore, ads and suggested posts. See only the people you follow, and keep your DMs.',
    permissions: ['storage', 'alarms'],
    host_permissions: RULES_URL ? [new URL(RULES_URL).origin + '/*'] : [],
    icons: { 16: 'icon/16.png', 32: 'icon/32.png', 48: 'icon/48.png', 128: 'icon/128.png' },
    action: { default_title: PRODUCT_NAME },
  },
});
