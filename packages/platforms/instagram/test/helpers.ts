import { defaultFeatures, type ActiveSettings, type Features } from '@scrolldetox/core';
import { BUNDLED_RULES, instagram } from '../src';

export const DEFAULTS = defaultFeatures(instagram);
/** Active settings for a page: ScrollDetox on, defaults plus overrides. */
export const on = (features: Features = {}): ActiveSettings => ({ enabled: true, features: { ...DEFAULTS, ...features } });
export const off: ActiveSettings = { enabled: false, features: DEFAULTS };
export const route = (href: string, f: Features = {}) => instagram.decideRoute(new URL(href), { ...DEFAULTS, ...f }, BUNDLED_RULES);
export { BUNDLED_RULES, instagram };
