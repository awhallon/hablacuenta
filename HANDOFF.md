# Hablacuenta — Handoff Notes

_Last updated: 2026-07-02_

## Status: 12 items built and tested, NOT YET PUSHED to GitHub

All changes exist only in this sandbox session (`/home/claude/index.html`,
`/home/claude/run_tests.js`). They will be lost if this session ends before
a push happens. **Blocking on:** a GitHub PAT with repo write access to
`awhallon/hablacuenta`.

Test suite: 676 passed, 0 failed (was 662 at start of this batch).

## Batch items completed this session

1. Onboarding language-toggle highlight — persistent yellow border + bigger/more opaque pulse ring (previously only a fading shadow, easy to miss)
2. Welcome screen — enlarged static (non-interactive) illustrative graphic of the ES/EN toggle, shown after the intro text
3. Welcome screen copy — "Tap ES or EN above" → "...in the upper right hand corner"
4. Welcome screen copy — added "You can change your language selection anytime"
5. Final onboarding message (business info / "My Info" prompt) — text input now hidden, since tapping My Info is the only expected action
6. Send button now refocuses the input field after sending, keeping the mobile keyboard (and its dictation mic) open across turns instead of requiring a re-tap each time
7. BPLW Management / Different Client buttons — both now black-and-white with a matching black border (previously one was green, one had a near-invisible light gray border)
8. Partner-selection screen (4 BPLW partner buttons) — text input hidden, since selection is tap-only
9. Input area restructured — removed inline send arrow, replaced separate Back/Save buttons with a single 3-button row: **Back, Previous Step** (red) / **Save and Finish Later** (yellow) / **Next Step →** (green)
10. Photo-prompt screen — Take Photo/Skip buttons now black-and-white, text input hidden, tapping "Next Step" with no photo choice made now shows a message instead of silently doing nothing; job-photo AI instruction text now explains the photo can be added now or later when reviewing the invoice
11. Invoice-summary confirmation — 3 buttons instead of 2: **Make a correction now** (red, left) / **Continue, I'll fix it after** (yellow, middle) / **Everything's correct** (green, right)
12. **Bug fix:** year-handling loop. Root cause: when the AI failed to write a confirmed year into the date field, the only recovery was re-asking the AI and hoping it got it right — no guarantee, could repeat indefinitely. Fix: the "Yes, it was [year]" confirmation now patches the date directly in the app's own data (deterministic), independent of AI compliance, and chains through multiple missing dates (e.g. invoice date + a receipt date) before finalizing.

## Open questions / not yet decided

- **Receipt-photo AI instruction** still has the old wording ("Want to add a photo of this receipt?") without the "add now or later" guidance we added to the job-photo instruction (item #10). Only the job-photo one was explicitly requested — flagged for a decision on whether receipt should match.
- **Cosmetic gap (low priority):** the AI's own freeform "Perfect, here's everything" summary can still display an unconfirmed 2-digit year (e.g. "6/6/26") even right after the user answers the year-clarify question conversationally. This self-corrects once the deterministic fix (item #12) kicks in at the next stage, but the intermediate display is still cosmetically wrong. Not fixed — flagged as a possible future item if Andy wants the AI's own summary text corrected too.
- **"It was a different year" chip** (the non-default path in item #12) is still conversational, not deterministic — the app doesn't know the actual year client-side, so it falls back to asking the AI. Same reliability caveat as before the fix applies to this less-common path.

## Known deferred items (pre-existing, not part of this batch)

- Address editing from Job Addresses panel (exits to main chat rather than staying in-panel)
- Help & Feedback panel — needs its own design session (scope, refusal behavior, cost exposure, delivery mechanism, AI vs. simple form)
- Full feature-idea queue (invoice tracking, estimates, job notes, recurring-client shortcut, etc.) — see project memory for full list

## Standard workflow reminder

Pull latest from GitHub → edit → validate syntax with Node.js → run full test suite (`node run_tests.js`) → fix regressions → write new tests for new behavior → push both `index.html` and `run_tests.js`.
