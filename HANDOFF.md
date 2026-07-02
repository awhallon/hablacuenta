# Hablacuenta — Handoff Notes

_Last updated: 2026-07-02 (batch 2 of the day)_

## Status: 10 more items built and tested, NOT YET PUSHED to GitHub

The previous batch (12 items) plus a chip-clearing bug fix were already pushed
earlier today (commits `c73afcd`, `f9b1c4e`, `649e263`). This is a **new**
batch of 10 items built on top of that, sitting only in this sandbox
(`/home/claude/index.html`, `/home/claude/run_tests.js`). Will be lost if
this session ends before pushing. **Blocking on:** a GitHub PAT.

Test suite: 703 passed, 0 failed (was 676 after the last push).

## This batch's 10 items

1. Invoice-language onboarding copy tightened: "since you may have clients" → "if you have clients"
2. Initial invoice-type greeting now explains the three choices as bullets (Labor + Materials / Labor Only / Materials Only)
3. Text input hidden on the invoice-type screen (tap-only)
4. Tapping "Next Step" with no invoice type selected now shows a message instead of doing nothing
5. **Bug fix:** "Save and Finish Later" was rendering teal instead of yellow due to an undetected CSS class-name collision with an unrelated pre-existing `.action-btn-save` class used by the Settings panel. Renamed to `.action-btn-midsave` to fix.
6. Yes/No chips now have a visible border (previously nearly invisible)
7. The three confirm-summary buttons ("Make a correction now" / "Continue, I'll fix it after" / "Everything's correct") no longer wrap to two lines — added a compact `tight-fit` chip variant
8. Thin black divider line added above the Back/Save/Next button row
9. Established a general convention — red=stop/change (left), green=go forward (right), pair centered as a unit — and applied it to: Yes/No chips (No=red/left, Yes=green/right) and year-clarify chips (Different Year=red/left, Yes=green/right)
10. Split the single "add photos, then generate PDF" step into two sequential steps: step 1 shows only the photo section with instructions that a draft PDF comes next (tapping Next Step reveals it); step 2 is the actual invoice preview with Generate PDF

## Open questions / not yet decided

- Receipt-photo AI instruction still doesn't have the "add now or later" wording that job-photo got (from the prior batch) — never confirmed whether Andy wants parity.
- The "It was a different year" chip path is still conversational (asks the AI), not deterministic, since the app doesn't know the actual year client-side.
- **New feature idea, not yet spec'd:** offering the on-screen invoice-preview card itself as a shareable format (image/text) for texting, as an alternative to PDF — and making it the *default* specifically for text-message sharing. Needs a design decision on exact format before it's buildable.

## Known deferred items (pre-existing)

- Address editing from Job Addresses panel (exits to main chat rather than staying in-panel)
- Help & Feedback panel — needs its own design session
- Full feature-idea queue — see project memory

## Standard workflow reminder

Pull latest from GitHub → edit → validate syntax with Node.js → run full test suite (`node run_tests.js`) → fix regressions → write new tests for new behavior → push all changed files (currently: `index.html`, `run_tests.js`, `HANDOFF.md`).
