# Hablacuenta — Handoff Notes

_Last updated: 2026-07-03_

## Status: 2 bug fixes built and tested, about to push

Prior batches (12 items, chip-clearing fix, 10-item batch) already pushed
(commits through f3ede2d/0e43db4/a2ad9bb). This push adds two more bug
fixes on top.

Test suite: 719 passed, 0 failed.

## This push's fixes

1. **Settings-save UX bug:** after saving My Info as a returning user, the
   only exit button stayed labeled "← Back, Do Not Save" — misleading once
   there's nothing left to discard. Now relabels to green "✓ Done" the
   instant save succeeds, resets to red "Back, Do Not Save" when the panel
   is freshly reopened.
2. **Save-and-Finish-Later UX bug:** saving mid-invoice printed a
   confirmation but never actually paused the flow — Next Step stayed live
   and stale step-tracking flags (like awaitingPhotoChoice) never reset,
   causing duplicate/confusing prompts if Next Step was tapped again after
   saving. Now shows an explicit two-option choice: "Return to main
   screen" (red, left) or "Continue working on this invoice" (green,
   right) — Continue reuses the same tested continueIncomplete() logic
   already used from the Uncompleted panel.

## Open questions / not yet decided

- Receipt-photo AI instruction still doesn't have the "add now or later"
  wording that job-photo got.
- The "It was a different year" chip path is still conversational, not
  deterministic.
- **New feature idea, explicitly paused by Andy:** dedicated in-app
  microphone button (Web Speech API) instead of relying on the OS
  keyboard's mic. Known risk flagged: Web Speech API is historically
  unreliable in iOS Safari, especially in installed-PWA mode (how Andy
  uses the app). Andy said "not right now" — do not build until he
  explicitly asks, and when he does, build with a graceful fallback (if
  unsupported/fails, don't render the button — OS keyboard mic remains
  available).
- Invoice-preview-as-text-share-format idea — still needs a design spec
  before buildable.

## Known deferred items (pre-existing)

- Address editing from Job Addresses panel
- Help & Feedback panel — needs its own design session
- Full feature-idea queue — see project memory

## Standard workflow reminder

Pull latest from GitHub → edit → validate syntax with Node.js → run full
test suite (`node run_tests.js`) → fix regressions → write new tests for
new behavior → push all changed files.
