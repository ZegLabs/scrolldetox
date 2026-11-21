import { defineConfig } from 'wxt';
import { PRODUCT_NAME } from '../../packages/core/src/settings';

export default defineConfig({
  manifest: {
    name: `${PRODUCT_NAME} – Block Reels, Ads & Endless Feeds | Digital Detox`,
    short_name: PRODUCT_NAME,
    description: 'Hide Reels, Explore, ads and suggested posts. See only the people you follow, and keep your DMs.',
    permissions: ['storage'],
    icons: { 16: 'icon/16.png', 32: 'icon/32.png', 48: 'icon/48.png', 128: 'icon/128.png' },
    action: { default_title: PRODUCT_NAME },
  },
});
