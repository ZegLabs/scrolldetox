# ScrollDetox

Digital detox for social media. Planned home: scrolldetox.zeglabs.com

Use Instagram without the endless feed: following-only feed, no Reels, no Explore grid, no ads, no suggested posts. DMs keep working.

## Layout

```
packages/core      Detox engine (TypeScript, DOM APIs only, no extension APIs).
                   Reused as-is by the Chrome extension and, later, Android/iOS WebViews.
                   `pnpm build` also emits dist/scrolldetox-core.iife.js -> window.ScrollDetox.startDetox(window, settings)
apps/extension     Chrome/Edge/Firefox extension built with WXT (MV3). Content script + settings popup.
```

## Develop

```sh
pnpm install
pnpm test          # engine unit tests (vitest + jsdom, synthetic fixtures)
pnpm typecheck
pnpm build         # builds core bundle + extension -> apps/extension/.output/chrome-mv3
pnpm dev           # WXT dev mode with hot reload (opens a fresh Chrome profile)
```

Load in your own Chrome: `chrome://extensions` → enable **Developer mode** → **Load unpacked** →
select `apps/extension/.output/chrome-mv3`.

## How it works

- `routes.ts` – URL rules: `/` → `/?variant=following`, `/reels/…` blocked (single `/reel/<id>/` allowed), `/explore/people/` blocked.
- `dom.ts` – one idempotent pass that *marks* nodes with `data-sd-hide`; a stylesheet hides them.
  Nodes are never removed (React owns them). Ads are detected by the "Ad" label **or** structurally
  (no timestamp and no permalink), so detection survives other UI languages.
- `config.ts` – all selectors and labels as plain JSON, ready to be served remotely so breakages
  can be fixed without a store review.
- `runtime.ts` – MutationObserver (rAF-batched) + URL polling for SPA navigation.

## Roadmap

1. ✅ Free extension MVP
2. Accounts + Pro (time limits, schedules, commitment mode, insights, sync) – Cloudflare Workers + D1, Paddle/Lemon Squeezy
3. Safari (iOS) conversion, Android app sharing `packages/core`
4. More platforms (YouTube Shorts, TikTok, Facebook)
