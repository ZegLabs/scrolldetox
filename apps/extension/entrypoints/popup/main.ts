import { PRODUCT_NAME, type DetoxSettings, type PlatformAdapter } from '@scrolldetox/core';
import { adapterById, adapterForHost, PLATFORMS } from '../../platforms';
import { activeRules } from '../../utils/rules';
import { loadSettings, saveSettings } from '../../utils/storage';

const $ = <T extends HTMLElement>(sel: string) => document.querySelector(sel) as T;

let settings: DetoxSettings;
let current: PlatformAdapter = PLATFORMS[0]!;

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className = '', text = ''): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (className) e.className = className;
  if (text) e.textContent = text;
  return e;
}

function toggle(checked: boolean, disabled: boolean, onChange: (v: boolean) => void, small = true) {
  const sw = el('span', small ? 'switch small' : 'switch');
  const input = el('input');
  input.type = 'checkbox';
  input.checked = checked;
  input.disabled = disabled;
  input.addEventListener('change', () => onChange(input.checked));
  const track = el('span', 'track');
  track.append(el('span', 'thumb'));
  sw.append(input, track);
  return sw;
}

/** Platform chips: the current site first; others one tap away. Hidden while there's only one. */
function renderTabs() {
  const tabs = $('#platforms');
  tabs.replaceChildren();
  tabs.hidden = PLATFORMS.length < 2;
  for (const p of PLATFORMS) {
    const b = el('button', 'chip' + (p.id === current.id ? ' active' : ''), p.name);
    b.addEventListener('click', () => {
      current = p;
      void renderAll();
    });
    tabs.append(b);
  }
}

function renderOptions() {
  const root = $('#options');
  root.replaceChildren();
  const ps = settings.platforms[current.id]!;
  const platformOn = settings.enabled && ps.enabled;
  document.body.classList.toggle('off', !platformOn);

  // Per-platform switch (e.g. keep ScrollDetox on for TikTok but off for Instagram).
  const head = el('label', 'row platform' + (settings.enabled ? '' : ' disabled'));
  const text = el('span', 'text');
  text.append(el('span', 'label', `Detox ${current.name}`), el('span', 'hint', ps.enabled ? 'On for this site' : 'Off for this site'));
  head.append(text, toggle(ps.enabled, !settings.enabled, (v) => update((s) => (s.platforms[current.id]!.enabled = v))));
  root.append(head);

  const groups = [...new Set(current.features.map((f) => f.group))];
  for (const group of groups) {
    const section = el('section');
    section.append(el('h2', '', group));
    for (const f of current.features.filter((x) => x.group === group)) {
      const feats = ps.features;
      const unavailable = f.unavailableWhen ? !!feats[f.unavailableWhen] : false;
      const disabled = !platformOn || unavailable || (f.dependsOn ? !feats[f.dependsOn] : false);
      const row = el('label', 'row' + (f.dependsOn ? ' sub' : '') + (disabled ? ' disabled' : ''));
      const t = el('span', 'text');
      t.append(el('span', 'label', f.label), el('span', 'hint', unavailable && f.offHint ? f.offHint : f.hint));
      row.append(t, toggle(!!feats[f.key], disabled, (v) => update((s) => (s.platforms[current.id]!.features[f.key] = v))));
      section.append(row);
    }
    root.append(section);
  }
}

async function renderAll() {
  renderTabs();
  renderOptions();
  const { rules } = await activeRules(current, document);
  $('#status').textContent = `v${browser.runtime.getManifest().version} · ${current.name} rules ${rules.version}`;
}

async function update(mutate: (s: DetoxSettings) => void) {
  const next: DetoxSettings = JSON.parse(JSON.stringify(settings));
  mutate(next);
  settings = next;
  renderOptions();
  try {
    await saveSettings(settings);
  } catch (err) {
    $('#status').textContent = 'Could not save settings. Try again.';
    console.error(err);
  }
}

async function currentTabPlatform(): Promise<PlatformAdapter | undefined> {
  try {
    const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
    return tab?.url ? adapterForHost(new URL(tab.url).hostname) : undefined;
  } catch {
    return undefined;
  }
}

async function init() {
  $('#product-name').textContent = PRODUCT_NAME;
  settings = await loadSettings();
  current = (await currentTabPlatform()) ?? adapterById(PLATFORMS[0]!.id)!;
  const master = $<HTMLInputElement>('#enabled');
  master.checked = settings.enabled;
  master.addEventListener('change', () => update((s) => (s.enabled = master.checked)));
  await renderAll();
}

init();
