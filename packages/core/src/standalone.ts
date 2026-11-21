/**
 * IIFE entry for non-extension hosts (Android WebView, iOS WKWebView user scripts, manual testing).
 * Exposes `window.ScrollDetox`; the host passes in a platform adapter:
 *   ScrollDetox.startDetox(window, adapter, { enabled: true, features }, rules)
 */
import * as core from './index';
(globalThis as unknown as { ScrollDetox: typeof core }).ScrollDetox = core;
