# Hablacuenta — Handoff Notes

_Last updated: 2026-07-03 (batch 3)_

## Status: 1 more bug fix built and tested, about to push

Prior work already pushed through commit 8c42519 (12-item batch, chip-clear
fix, 10-item batch, settings-save fix, save-for-later fix). This push adds
one more fix.

Test suite: 724 passed, 0 failed.

## This push's fix

- Both onboarding language stages (stage 1: conversation language, stage 2:
  invoice language) are tap-only — selecting ES/EN in the header already
  fully advances onboarding on its own (see `setLang()`/`setInvoiceLang()`).
  The text input had no reason to be shown there, and tapping "Next Step"
  silently did nothing (empty input). Fixed: input is now hidden on both
  stages, and Next Step shows a helpful "Tap ES or EN above to continue"
  message instead of silently no-op'ing.

## Open questions / not yet decided

- Receipt-photo AI instruction still doesn't have the "add now or later"
  wording that job-photo got.
- The "It was a different year" chip path is still conversational, not
  deterministic.
- **Explicitly paused by Andy:** dedicated in-app microphone button (Web
  Speech API). Known risk: unreliable in iOS Safari / installed-PWA mode.
  Do not build until Andy explicitly asks; build with a graceful fallback
  when he does.
- Invoice-preview-as-text-share-format idea — still needs a design spec.

## Known deferred items (pre-existing)

- Address editing from Job Addresses panel
- Help & Feedback panel — needs its own design session
- Full feature-idea queue — see project memory

## Standard workflow reminder

Pull latest from GitHub → edit → validate syntax with Node.js → run full
test suite (`node run_tests.js`) → fix regressions → write new tests for
new behavior → push all changed files.
