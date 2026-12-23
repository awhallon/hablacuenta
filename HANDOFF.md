# Hablacuenta — Handoff Notes

_Last updated: 2026-12-23 (Batch A)_

## Status: Batch A (7 fixes) built and tested, committed locally, NOT pushed — waiting for Andy's approval

Test suite: 767 passed, 0 failed (was 724). Batch A changed 6 old test
expectations on purpose: 2-digit years ("5/5/26") now count as having a year
(A3), and dates now show as M/D/YYYY (A6). Missing-year backstop tests now use
"6/6" (no year) instead of "6/6/26".

Batch A notes:
- A6 date format is display-only (History, preview, PDF); stored data is not
  rewritten. Unreadable dates are shown as typed. The Uncompleted list still
  shows dates as typed (not in scope).
- A7: when translation for the PDF fails, the PDF still uses the original
  language, and the chat now shows a warning with the real reason.
- A5 "+ New Invoice" sits at the top of the History panel.

## Previous status (2026-07-03, batch 3): 1 bug fix pushed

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

## Work queue (saved 2026-12-23 from Andy's brief — source of truth)

Repos: awhallon/hablacuenta (index.html = whole app, run_tests.js, HANDOFF.md)
and awhallon/alfonso-invoice-api (server.js, auto-deployed by Render; already
fixed — DO NOT CHANGE). App runs on Andy's Android phone, installed to home screen.

### BATCH A: fixes (built 2026-12-23, awaiting approval to push)
1. History: show the unit number with the street, like "123 Main St, Apt #4".
2. Spanish: BPLW chips don't appear. smartChips() checks "otro cliente" but
   the AI says "cliente diferente".
3. dateHasYear() rejects 2-digit years (7/13/26).
4. When the AI asks "this year or a different year?", show two buttons.
5. History: newest first, 5 invoices, and each "Show more"/"Ver más" tap adds 5.
   Put "Tap to view" on the price line. Add a "+ New Invoice" button.
6. Show dates as month/day/year, no leading zeros (6/5/2026), in History, the
   preview and the PDF.
7. Both AI calls read data.content[0].text. Find the text block instead, and
   show the real error.

### BATCH B: rebuild (lost July 3, never pushed) — NOT STARTED
1. Back from the address step should show the address chips again.
2. Photo step: remove the text box and move Add Job Photo into its place,
   above the black line.
3. Remove the Job Photos box from the invoice draft.
4. Remove the green "Labor" badge on the draft.
5. Add an optional job notes step before photos. Notes print on the preview
   and PDF below the line items under "Notes". No private notes. Leave the
   section out if empty.
6. Invoice date = date created. Show the job completion date with the job address.
7. Move the invoice draft above the black line.
8. Draft buttons: "Something needs correcting" red, "View Invoice PDF" yellow,
   "Save Invoice" green. Delete "Start New Invoice".
9. Keep the three confirm buttons on one line at equal widths.

### PROPOSE ONLY (do not build)
- Stop strangers using the server and spending Andy's Anthropic credits.

### BACKLOG (don't build)
Invoice tracking, estimates, recurring-client shortcut, saved line items per
client, expense tracking, payment reminders, voice-only mode, read-back invoice,
mileage tracking, multiple business profiles, year-end summary, Google Places
addresses (US only), Help & Feedback panel, job address editing, in-app mic
button (paused), sharing the invoice preview as a text.

### Rules
- Ask Andy only about things that can't be learned from the code.
- Run the tests; don't push until Andy approves.
- For each fix, give Andy a way to check it on the phone.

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
