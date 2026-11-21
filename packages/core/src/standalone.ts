/**
 * IIFE entry for non-extension hosts (Android WebView, iOS WKWebView user scripts, manual testing).
 * Exposes `window.ScrollDetox`; the host calls `ScrollDetox.startDetox(window, settings)`.
 */
import * as core from './index';
(globalThis as unknown as { ScrollDetox: typeof core }).ScrollDetox = core;
