/** Checks every platform gets for free. */
import { check, type CanaryPlatform, type ScenarioContext, type ScenarioResult } from './types.ts';

/**
 * The update path that makes fixes instant: published rules must reach open tabs and survive a
 * reload, and rules the gate rejects must fall back to the built-in copy.
 */
export function remoteRulesScenario(platform: CanaryPlatform) {
  return async ({ page, open, settings, remoteRules, rules }: ScenarioContext): Promise<ScenarioResult> => {
    const v = rules.version;
    const active = () => page.evaluate(() => document.documentElement.getAttribute('data-sd-rules'));
    const waitFor = (want: number) =>
      page
        .waitForFunction((w) => document.documentElement.getAttribute('data-sd-rules') === String(w), want, { timeout: 8000 })
        .then(() => true)
        .catch(() => false);

    await settings();
    await remoteRules(null);
    await open(platform.quietPath);
    const before = await active();

    await remoteRules({ ...rules, version: v + 1 });
    const live = await waitFor(v + 1);
    await open(platform.quietPath);
    const afterReload = await active();

    // Platform-independent way to get rejected: requires an engine that doesn't exist.
    await remoteRules({ ...rules, version: v + 2, minEngine: 9999 });
    const fellBack = await waitFor(v);

    await remoteRules(null);
    return {
      scenario: 'remote-rules',
      metrics: { bundled: v, before, afterReload },
      checks: [
        check('starts on the built-in rules', before === String(v), `active ${before}`),
        check('open tabs switch to newly published rules', live, `expected ${v + 1}`),
        check('published rules survive a reload', afterReload === String(v + 1), `active ${afterReload}`),
        check('unusable published rules are rejected (falls back to built-in)', fellBack, `expected ${v}`),
      ],
    };
  };
}
