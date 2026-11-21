# Chrome Web Store submission – ScrollDetox 1.0.0

Everything to paste into the [Developer Dashboard](https://chrome.google.com/webstore/devconsole).
Build the package with `pnpm --filter @scrolldetox/extension exec wxt zip` →
`apps/extension/.output/scrolldetoxextension-1.0.0-chrome.zip`.

---

## 1. Package

Upload `scrolldetoxextension-1.0.0-chrome.zip`.

## 2. Store listing

**Title** (from the manifest): ScrollDetox – Block Reels, Ads & Endless Feeds | Digital Detox

**Summary** (from the manifest): Hide Reels, Explore, ads and suggested posts. See only the people you follow, and keep your DMs.

**Category:** Productivity (or Lifestyle → Well-being if that category is offered)

**Language:** English

**Description:**

```
Scroll less. Live more.

ScrollDetox removes the parts of Instagram that are built to keep you scrolling: Reels, the Explore grid, ads and "Suggested for you" posts. You see the people you follow, keep your messages, and get on with your day.

WHAT YOU CAN SWITCH OFF
• Following only – open straight into the newest posts from people you follow
• Hide suggested posts – no posts from accounts you don't follow
• Hide ads – remove sponsored posts
• Block Reels – hide the Reels tab and the endless Reels viewer
• Allow reels friends send – a reel shared in your DMs still opens, one at a time, without swiping into more
• Hide Explore – the discovery grid disappears, search still works
• Hide stories and hide videos in the feed – optional, off by default

Every option is a simple switch, changes apply instantly, and you can turn ScrollDetox off for a site at any time. Turning it off brings everything back.

PRIVATE BY DESIGN
• Runs entirely in your browser. You log in to Instagram as usual; your password, messages and what you look at never reach us.
• No analytics, no tracking, no ads, no selling data.
• Your settings stay in your browser.
• To keep working when Instagram changes its page, ScrollDetox periodically downloads a small file of page rules (plain data, no personal information) from scrolldetox.zeglabs.com.

FREE
No account, no sign-up. Install it and your feed is calmer right away.

Works in Chrome and other Chromium browsers such as Edge and Brave. Support for more apps that are built to keep you scrolling is planned.

ScrollDetox is an independent product by Zeg Labs. Instagram is a trademark of Meta Platforms, Inc.; ScrollDetox is not affiliated with, endorsed by or sponsored by Meta.

Privacy policy: https://scrolldetox.zeglabs.com/privacy/
Support: support@zeglabs.com
```

**Graphics** (all in `docs/store/`):

| Field | File |
|---|---|
| Store icon (128×128) | `apps/extension/public/icon/128.png` |
| Screenshot 1 | `screenshot-1-hero-1280x800.png` |
| Screenshot 2 | `screenshot-2-before-after-1280x800.png` |
| Screenshot 3 | `screenshot-3-switches-1280x800.png` |
| Screenshot 4 | `screenshot-4-privacy-1280x800.png` |
| Small promo tile (440×280) | `promo-small-440x280.png` |

**Additional fields**
- Official URL / Homepage: `https://scrolldetox.zeglabs.com/`
- Support URL: `https://scrolldetox.zeglabs.com/` (support email is on the page)

## 3. Privacy practices tab

**Single purpose:**

```
ScrollDetox reduces compulsive scrolling on social media by hiding feed features the user chooses (Reels, the Explore grid, ads, suggested posts and stories) on supported sites, currently instagram.com.
```

**Permission justifications:**

| Permission | Justification to paste |
|---|---|
| `storage` | Saves the user's on/off choices for each feature, and caches the downloaded page rules so the extension works offline and starts instantly. |
| `alarms` | Schedules a check for updated page rules every six hours, so the extension keeps working when a supported site changes its layout. |
| Host permission `https://scrolldetox.zeglabs.com/*` | Downloads the published page-rules file (a small JSON data file of CSS selectors and labels) from the developer's own website. No user data is sent. |
| Content script on `*://www.instagram.com/*` | Hides the feed elements the user has switched off (Reels, Explore grid, ads, suggested posts, stories) and redirects the home feed to Instagram's own Following feed when the user chooses that option. Runs only on instagram.com. |

**Are you using remote code?** → **No, I am not using remote code.**

If asked to explain the downloaded rules, use:

```
The extension downloads a JSON data file (CSS selectors, text labels and numeric thresholds) from https://scrolldetox.zeglabs.com/rules/v1/. It is parsed with JSON.parse, validated against a fixed schema, and only used as data by code that ships inside the package. It is never evaluated or executed.
```

**Data usage:** tick **none** of the data categories (no personally identifiable info, health, financial, authentication, personal communications, location, web history, user activity or website content is collected or transmitted).

Then tick all three certifications:
- I do not sell or transfer user data to third parties, outside of the approved use cases
- I do not use or transfer user data for purposes that are unrelated to my item's single purpose
- I do not use or transfer user data to determine creditworthiness or for lending purposes

**Privacy policy URL:** `https://scrolldetox.zeglabs.com/privacy/`

## 4. Distribution

- Visibility: **Public**
- Regions: **All regions**
- Pricing: Free

## 5. Notes for the reviewer (optional field "Test instructions")

```
No ScrollDetox account is needed. Install, open https://www.instagram.com and log in with any Instagram account.
- With default settings, the home feed opens on Instagram's own "Following" feed, the Reels tab is hidden and /reels/ redirects away.
- Click the toolbar icon: switch "Following only" off to see the normal feed with ads and "Suggested for you" posts hidden.
- Direct messages and profiles are never changed. Turning the main switch off restores everything.
```
