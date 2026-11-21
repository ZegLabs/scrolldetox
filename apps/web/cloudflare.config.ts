import { defineConfig } from 'cf/config';

// Static, assets-only Worker serving ./dist (same setup as the other Zeg Labs sites).
// Deploy with `pnpm --filter @scrolldetox/web deploy`, or from CI after every test passes.
//
// Cost: $0. Requests to static assets are free and unlimited on the Workers Free plan. This
// includes the rules files every extension downloads every 6 hours. Keep it that way: don't add
// an `entrypoint` (Worker script) or `runWorkerFirst`; script requests count against the free
// 100k/day limit.
export default defineConfig({
  worker: {
    name: 'scrolldetox',
    compatibilityDate: '2026-11-21',
    assets: {
      notFoundHandling: '404-page',
      htmlHandling: 'auto-trailing-slash',
    },
    domains: ['scrolldetox.zeglabs.com'],
  },
});
