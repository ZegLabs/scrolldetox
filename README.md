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

## Breakage detection

Three layers, from fastest to most realistic:

| Layer | Command | What it catches |
|---|---|---|
| Unit + rules tests | `pnpm test` | Engine logic, rules.json validity (same gate as the extension), over-hiding guards |
| Snapshot tests | `pnpm test` | Anonymized copies of real Instagram pages (`packages/core/test/fixtures/live-*.html`) |
| Canary | `pnpm canary` | The real extension on live Instagram with a **test account** |

### Rules vs code

Everything Instagram-specific lives in `packages/core/rules/rules.json` (labels, selectors, the
Following-feed variant, kill switches, guard thresholds). The extension downloads published rules
every 6 hours and only uses them if they pass `acceptRules()` and are newer than the built-in copy.
Rule fixes therefore reach users without a Chrome Web Store review. Behaviour that must never change
remotely (zero-height collapse, home-feed-only hiding, never touching DMs) lives in code.

### Canary setup (once)

1. `pnpm canary:setup` – downloads Playwright's Chromium (~150 MB).
2. Create a **separate test Instagram account**; follow ~30 active accounts so feed and stories have content.
3. `pnpm canary:login` – log in to the test account in the window that opens, then close it.
   The login stays in `%LOCALAPPDATA%\ScrollDetox\canary-profile` (outside the repo).
4. `pnpm canary` – runs all checks. Reports go to `tools/canary/out/<timestamp>/`.

Exit codes: `0` pass · `1` breakage (Instagram changed something) · `2` test account needs you to log
in again · `3` infrastructure problem. Only `1` should ever trigger automated repair.
A scenario only counts as broken if it fails twice in a row.
