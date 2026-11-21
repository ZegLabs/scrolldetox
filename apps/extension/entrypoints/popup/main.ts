import { PRODUCT_NAME, type DetoxSettings } from '@scrolldetox/core';
import { activeRules } from '../../utils/rules';
import { loadSettings, saveSettings } from '../../utils/storage';

type OptionKey = Exclude<keyof DetoxSettings, 'enabled'>;

interface OptionDef {
  key: OptionKey;
  label: string;
  hint: string;
  /** Only meaningful when this other option is on. */
  dependsOn?: OptionKey;
  /** Not meaningful when this other option is on; shows `offHint` instead. */
  unavailableWhen?: OptionKey;
  offHint?: string;
}

const GROUPS: { title: string; options: OptionDef[] }[] = [
  {
    title: 'Feed',
    options: [
      { key: 'followingFeed', label: 'Following only', hint: 'Newest posts from people you follow' },
      { key: 'hideSuggested', label: 'Hide suggested posts', hint: 'No posts from accounts you don’t follow' },
      { key: 'hideAds', label: 'Hide ads', hint: 'Remove sponsored posts' },
      { key: 'hideFeedVideos', label: 'Hide videos in feed', hint: 'Photos only' },
      {
        key: 'hideStories',
        label: 'Hide stories',
        hint: 'Remove the stories bar',
        unavailableWhen: 'followingFeed',
        offHint: 'Instagram’s Following feed has no stories',
      },
    ],
  },
  {
    title: 'Endless scrolling',
    options: [
      { key: 'hideReels', label: 'Block Reels', hint: 'Hide the Reels tab and the endless viewer' },
      {
        key: 'allowSingleReels',
        label: 'Allow reels friends send',
        hint: 'Open one reel at a time, no swiping',
        dependsOn: 'hideReels',
      },
      { key: 'hideExplore', label: 'Hide Explore', hint: 'Search still works' },
    ],
  },
];

const $ = <T extends HTMLElement>(sel: string) => document.querySelector(sel) as T;

let settings: DetoxSettings;

function render() {
  const root = $('#options');
  root.replaceChildren();
  document.body.classList.toggle('off', !settings.enabled);

  for (const group of GROUPS) {
    const section = document.createElement('section');
    const h = document.createElement('h2');
    h.textContent = group.title;
    section.append(h);

    for (const opt of group.options) {
      const unavailable = opt.unavailableWhen ? settings[opt.unavailableWhen] : false;
      const disabled = !settings.enabled || unavailable || (opt.dependsOn ? !settings[opt.dependsOn] : false);
      const row = document.createElement('label');
      row.className = 'row' + (opt.dependsOn ? ' sub' : '') + (disabled ? ' disabled' : '');

      const text = document.createElement('span');
      text.className = 'text';
      const title = document.createElement('span');
      title.className = 'label';
      title.textContent = opt.label;
      const hint = document.createElement('span');
      hint.className = 'hint';
      hint.textContent = unavailable && opt.offHint ? opt.offHint : opt.hint;
      text.append(title, hint);

      const sw = document.createElement('span');
      sw.className = 'switch small';
      const input = document.createElement('input');
      input.type = 'checkbox';
      input.checked = settings[opt.key];
      input.disabled = disabled;
      input.addEventListener('change', () => update({ [opt.key]: input.checked }));
      sw.append(input, Object.assign(document.createElement('span'), { className: 'track', innerHTML: '<span class="thumb"></span>' }));

      row.append(text, sw);
      section.append(row);
    }
    root.append(section);
  }
}

async function update(patch: Partial<DetoxSettings>) {
  settings = { ...settings, ...patch };
  render();
  try {
    await saveSettings(settings);
  } catch (err) {
    $('#status').textContent = 'Could not save settings. Try again.';
    console.error(err);
  }
}

async function init() {
  $('#product-name').textContent = PRODUCT_NAME;
  const { rules } = await activeRules(document);
  $('#status').textContent = `v${browser.runtime.getManifest().version} · rules ${rules.version}`;
  settings = await loadSettings();
  const master = $<HTMLInputElement>('#enabled');
  master.checked = settings.enabled;
  master.addEventListener('change', () => update({ enabled: master.checked }));
  render();
}

init();
