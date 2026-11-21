# ScrollDetox

Digital detox for social media. Planned home: scrolldetox.zeglabs.com

Use social apps without the endless feed. Today: **Instagram** (following-only feed, no Reels,
no Explore grid, no ads, no suggested posts; DMs keep working). Built so Facebook, YouTube, TikTok
and others plug in as separate modules.

## Layout

```
packages/core                 Generic engine. Knows nothing about any platform.
                              Hiding (zero-height collapse), over-hiding guards, protected areas,
                              routing, settings, the rules gate. DOM APIs only, so it also runs in
                              Android/iOS WebViews (`pnpm build` → dist/scrolldetox-core.iife.js).
packages/platforms/instagram  Instagram module: URLs, detection, page blocks, toggles,
                              rules/rules.json (all Instagram selectors/labels), its tests + fixtures.
apps/extension                Chrome/Edge/Firefox extension (WXT, MV3). platforms.ts lists the modules.
tools/canary                  Live checks. Generic runner + src/platforms/<id>/ per platform.
```

## Develop

```sh
pnpm install
pnpm test          # engine tests (with a made-up platform) + each platform module's tests
pnpm typecheck
pnpm build         # core bundle + extension -> apps/extension/.output/chrome-mv3
pnpm dev           # WXT dev mode with hot reload (opens a fresh Chrome profile)
```

Load in your own Chrome: `chrome://extensions` → enable **Developer mode** → **Load unpacked** →
select `apps/extension/.output/chrome-mv3`.

## Adding a platform (Facebook, YouTube, TikTok, …)

1. `packages/platforms/<id>/` — copy the Instagram module's shape:
   - `src/adapter.ts` implements `PlatformAdapter` from `@scrolldetox/core`
     (hosts, routes, `scope`/`items`/`signals`/`decide` for feed items, `blocks` for page areas,
     `protectedSelector` for things that must never be hidden).
   - `src/features.ts` — its toggles (the popup is generated from these).
   - `rules/rules.json` — `"platform": "<id>"`, selectors, labels, signals, guards.
   - `test/` — adapter tests, the rules gate test, `fixtures/`.
2. `apps/extension/platforms.ts` — add the module to `PLATFORMS` (and the dependency).
3. `tools/canary/src/platforms/<id>/index.ts` — its live checks; add to `CANARY_PLATFORMS`;
   `pnpm canary:login <id>` with that platform's **test account**.

The engine needs no changes. Every platform automatically gets the safe hiding, guards, the rules
gate, remote rule updates, settings storage and the shared canary checks.

## Rules vs code

Each platform's page knowledge lives in its `rules/rules.json` (labels, selectors, routes, kill
switches, guard thresholds). The extension downloads published rules every 6 hours from
`<RULES_BASE><platform>.json` and only uses them if they pass `acceptRules()` and are newer than the
built-in copy, so rule fixes reach users without a store review, per platform. Behaviour that must
never change remotely (zero-height collapse, feed-only hiding, never hiding the feed, navigation or
messages) lives in code.

## Breakage detection

| Layer | Command | What it catches |
|---|---|---|
| Unit + rules tests | `pnpm test` | Engine and module logic, rules validity (same gate as the extension), guards |
| Snapshot tests | `pnpm test` | Anonymized copies of real pages (`packages/platforms/<id>/test/fixtures/live-*.html`) |
| Canary | `pnpm canary` | The real extension on the live sites with **test accounts** |

### Canary setup (once per platform)

1. `pnpm canary:setup` – downloads Playwright's Chromium (~150 MB, once).
2. Create a **separate test account** on the platform (English UI); follow ~30 active accounts.
3. `pnpm canary:login instagram` – log in to the test account in the window that opens, then close it.
   Logins stay in `%LOCALAPPDATA%\ScrollDetox\canary-profiles\<platform>` (outside the repo).
4. `pnpm canary` (or `pnpm canary --platform instagram`). Reports: `tools/canary/out/<timestamp>/`.

Exit codes: `0` pass · `1` breakage (a platform changed something) · `2` a test account needs you to
log in again · `3` infrastructure problem. Only `1` should ever trigger automated repair;
`outcomes.json` says which platform. A scenario only counts as broken if it fails twice in a row.

## Roadmap

1. ✅ Free extension MVP (Instagram)
2. Self-healing pipeline: daily canary → AI repair → publish rules (in progress)
3. Accounts + Pro (time limits, schedules, commitment mode, insights, sync)
4. More platform modules (Facebook, YouTube, TikTok); Safari (iOS) and Android apps on `packages/core`
