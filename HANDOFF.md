# Hablacuenta — Handoff Notes

_Last updated: 2026-12-23 (Batch B on main, proposal written)_

## Status

- **Done:** Batch A (live on main, commit 262e1d8). Batch B, all 9 items
  (commit 412e24d, pushed to main 2026-12-23 with Andy's approval).
  Server-protection proposal written below, nothing built.
- **Next:** Andy checks Batch B on the phone. Not yet tested: the live AI with
  the changed date questions, a real Android phone, Andy's real saved invoices.
- **Language fix (asked for by Andy 2026-12-23): DONE, pushed to main with his approval.** Both language
  choices are remembered on the phone and are set in My Info / Mis Datos. The
  ES/EN switches at the top are gone completely; first-time setup asks with two
  plain buttons, Español and English. The three bottom
  buttons are now translated. Changing the conversation language during an
  invoice asks first, because it starts the chat over.
- **My Info language bug (found by Andy on his phone): FIXED, pushed to main.** The
  page stayed in English until Save was tapped. Now it switches as soon as a
  language is picked; leaving without saving puts it back.
- **After that:** stop. The Backlog stays unbuilt until Andy picks from it.
- **Waiting on Andy:** see "Open questions" (first one is about Save Invoice).

Test suite: 1017 passed, 0 failed (Batch B had 841; the tests for the removed
ES/EN switches, Suites 43 and 44, were deleted and others rewritten). run_tests.js needs jsdom and
fake-indexeddb@5 installed outside the repo, with NODE_PATH pointing there.

Batch B notes:
- Order after the interview: notes -> photos -> draft. The screen is held in
  `draftStep` ("notes" / "photos" / "draft" / null) and `setDraftStep()` decides
  what is visible. It replaced `awaitingDraftPdfStep`.
- The AI's earlier "add a photo of the job?" question is still in the interview,
  so on labor invoices that one comes before the notes step.
- B1: Back now goes back one question at a time everywhere, not only at the
  address, and works while typing a new address or waiting for a reply.
- B6: `invoice_date` is new (day the draft was created). `date` is now only the
  job completion date. Materials-only invoices have no completion date, and the
  AI no longer asks what date to put on them. Invoices already in History keep
  the date they were issued with. Both dates can be corrected on the draft.
- B8: Share Invoice stays (blue), since only Start New Invoice was to be deleted.
  Start a new one from History -> "+ New Invoice". Save Invoice puts the draft
  in Uncompleted, like the old "Save - continue later" button; it is now on
  labor-only invoices too, keeps job photos, and saving twice keeps one entry.
- Opening a past invoice from History no longer disturbs the one in progress.
- Old tests changed on purpose (9 checks): "Flags a missing-year invoice date",
  "Flow proceeds straight to the photo step", "awaitingDraftPdfStep is now true"
  and "Only after ALL missing dates are resolved..." (Suite 12, plus the Next
  Step taps they need); the Spanish "Fecha:" label check; "single Generate PDF
  button"; "Field selector offers Date"; and the two Item 7 "tight-fit" checks.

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

## Product goal (Andy, 2026-12-23)

- Aim: someone who barely uses a phone for more than calls (Andy's gardener)
  can make an invoice without difficulty.
- Minimize repetition: never ask again for something the app already knows or
  that has the same answer every time.
- Judge every new screen and question against these two.

## Work queue (saved 2026-12-23 from Andy's brief — source of truth)

Repos: awhallon/hablacuenta (index.html = whole app, run_tests.js, HANDOFF.md)
and awhallon/alfonso-invoice-api (server.js, auto-deployed by Render; already
fixed — DO NOT CHANGE). App runs on Andy's Android phone, installed to home screen.

### BATCH A: fixes (DONE — live on main 2026-12-23, commit 262e1d8)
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

### BATCH B: rebuild (DONE — pushed to main 2026-12-23, commit 412e24d)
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

### BATCH C: live since 2026-12-26, except item 3 (Google addresses), which waits for a key
1. **My Info switches language as soon as one is picked.** DONE, pushed to main.
2. **Last first-time setup screen ("Tap My Info above to get started").** DONE, pushed to main.
   Andy, from his phone: the text box asks for typing when the real goal is
   entering business information, and the pulsing My Info button doesn't get noticed.
   - Stop the pulsing on the My Info button at the top.
   - Put a large My Info button where the text box is.
   - The text box must never show on this screen. Cause: tapping Next Step here
     runs sendMsg(), which brings the text box back.
   - Done with it: hide Next Step during first-time
     setup, since tapping it is what causes this.
   - Change the wording from "above" to match the new button, in both languages.
   - Keep a way back in: backing out of My Info without saving must return to
     this screen with the button still there.

3. **Google address suggestions (US only).** NOT BUILT. Moved here from the Backlog
   by Andy 2026-12-26. Use everywhere an address is typed: My Info, clients, job
   addresses. Unit number stays a separate question. Typing by hand must
   still work if Google is unavailable or the limit is reached.
   - Needs first, from Andy: a Google Cloud project with billing and an API key.
   - The key will be public in index.html: lock it to hablacuenta.com and to the
     Places service, with a limit of about 300 lookups a day per service (confirmed
     in Google's docs 2026-12-26: Google Maps Platform > Quotas, per method, per day).
   - Andy started the setup 2026-12-26. Order: (1) project, (2) billing, (3) turn on
     Places API (New), (4) key locked to https://hablacuenta.com and Places API (New) only,
     (5) daily limits. Then build. Waiting on (1).
   - Google requires the words "Google Maps" (or the logo) inside the suggestion list.
   - Prices checked 2026-12-26: 10,000 typing lookups and 10,000 address details
     free per month, each. Wait for a few letters and a pause before
     asking Google, and use session tokens, so one address uses few lookups.

4. **Invoice numbers restart on a new phone.** DONE 2026-12-26, pushed to main.
   Andy switched phones and got #10001; the last real one was #10022.
   - History > open an invoice > "Change Invoice Number". Also "Something needs
     correcting" > "Invoice Number" on a draft. Every copy of the invoice changes,
     and the counter moves on by itself (10023 -> next is 10024).
   - My Info has the next number for both series (with labor / materials only).
   - A number already used on the phone is refused, and counting skips it.
   - Also fixed: duplicate number after a canceled share, and corrections that
     vanished from History. A canceled share that is then abandoned now leaves
     a gap in the numbers instead of a duplicate.
   - Two phones counting separately is NOT a concern (Andy, 2026-12-26: Alfonso
     isn't making his own invoices yet).
   - Moving everything to a new phone (Andy asked 2026-12-26): DONE, pushed to main 2026-12-27. My Info > "Switching phones?": the old phone makes one file (finished and
     uncompleted invoices, photos, clients, job addresses, My Info, next numbers) and the
     new phone adds it to what it has. Also offered on the first-time setup screen.
     Nothing is erased; the same file twice adds nothing; if two invoices end up with one
     number, the app lists it. The language choice is not moved.
     - The file is not locked: anyone who has it can read the invoices in it.
     - Not tested: sharing the file between two real phones (Andy to test).
     - It is a one-time copy, not automatic backup. A phone lost or broken before
       sending still loses everything.

**From the outside AI tester (live site), sent by Andy 2026-12-26. Reproduce each
problem before changing anything. Plan first; build only after Andy says proceed.**
C1. Typed customer names are forgotten. currentOrderedBy is set only when a button
    is tapped, so a typed name saves no client and no job address, though the app
    says "I'll remember it". Save both, however the name is entered, and offer
    them as buttons next time. Never create duplicates.
C2. Duplicate invoice numbers after a canceled share: DONE (item 4).
C3. Corrections after the PDF lost when the app closes: DONE (item 4).
C4. Address entry: if someone types a full address, use all of it and ask only for
    what's missing. Understand "no unit" / "sin unidad".
C5. Give the AI today's date from the phone, so "yesterday", "ayer" and "last
    Friday" work. Show the full date so the user can catch a mistake.
C6. Ask for job photos only once: remove the question in the interview, keep the
    photo screen.
C7. The AI calls the tab "Clients". Use "My Clients" / "Mis Clientes".
C8. Setup: hide Next Step when it does nothing. (Confirms item 2.)
C9. Save Invoice: an invoice whose PDF was made should be only in History, marked
    finished. Only unfinished ones belong in Uncompleted. (Answers the open
    question about where Save Invoice should go.)
CHECK ONLY: the tester saw garbled Spanish letters ("ÂĄHola") in one AI reply. Try
    to reproduce. If it can't be, say so and change nothing.

**Reproduction results, 2026-12-26 (live version, simulated AI replies; no app code changed):**
C1, C4, C5, C6, C7, C8, C9 all reproduced. C2 and C3 reproduced earlier.
- C1: typed "Maria Lopez": 0 clients and 0 addresses saved, yet the app says "I'll
  remember it".
- C4: typed "123 Main St, Long Beach CA 90802" then "no unit": the address became
  "123 Main St, Long Beach CA 90802 Unit no unit, Long Beach CA 90802".
- C8: Next Step adds no message and brings the hidden text box back.
- C9: after View PDF + Save Invoice, the invoice is in both History and Uncompleted.
- Garbled letters: NOT reproduced. The real server code and the live page in Chromium
  gave clean Spanish, even with the reply cut into single bytes. "ÂĄHola" is exactly
  what "¡Hola" looks like when a program reads it as Latin-2, so the tester's
  own tool is the likely cause. The live AI server couldn't be reached from here.
**Andy's decision for C1 (2026-12-26):** for new customers ask for the name, then ask
if they want to give the address. If they say no, just point out how to add it later.
So email and phone are no longer asked in the interview.
- Found while checking: "add it later" is not possible today. My Clients can only add
  and delete, and the invoice's corrections don't include the bill-to address. The app
  already tells people they can edit this info. C1 therefore needs an Edit button in
  My Clients (name, address, email, phone), and a bill-to address correction on the invoice.

**Status: Andy said proceed 2026-12-26. C1-C9 BUILT, tested, and pushed to main with his approval.** What was built:
- C1: a typed name works like a tapped button. New name -> "Do you want to add their
  address now?" Yes/No -> done; no email or phone. A partial match asks "Is this Maria
  Lopez?". Whatever the app misses is saved when the interview finishes. Edit button in
  My Clients; "Client's Address" in the invoice corrections (also saves to My Clients).
- C4: full addresses are read in one go; only missing parts are asked. The unit is still
  asked when it wasn't mentioned (one tap on No).
- C5: the phone's date and the last 14 days go to the AI with every message. On-screen
  invoices show the weekday with the completion date. The live AI's behavior is NOT tested.
- C6, C7 done. C8 done together with item 2 (large My Info button, no pulsing).
- C9: viewing or sharing the PDF moves the invoice to History, marked Finished. It can be
  corrected there and keeps its number; corrections are stored at once. On opening, exact
  copies left in Uncompleted are dropped; copies with different edits are kept.
- Also fixed on the way: "unit 5" printed as "Unit unit 5"; a zip code before a period
  broke onto a new line; an old draft sharing a number could overwrite another
  invoice in History.
- "Make a correction now" (Andy's photo, 2026-12-26): DONE, pushed to main. It used to say "Done!" and go to notes. It now opens the corrections right away,
  each showing its current value, then continues to notes. A typed answer that isn't a clear
  yes opens them too. Back disappears after a correction, so the correction can't be lost.
  Also fixed: the date and amount boxes ran off the screen when correcting receipts on a phone.
- Save Invoice (Andy, 2026-12-27: "I saved them, but they're not in the history"): DONE, pushed to main 2026-12-27.
   Nothing was lost; they were in Uncompleted. Save Invoice now puts
  the invoice in History with its own number, and Save and Finish Later (now also on the
  finished draft screen) keeps unfinished ones in Uncompleted. This changes part of C9.
  Invoices already in Uncompleted stay there until opened and saved once more.
- App open twice on one phone (found 2026-12-27 while checking Andy's photos): saving in
  one window could erase an invoice finished in the other and reuse its number. FIXED, pushed to main 2026-12-27.
   Not known whether this ever happened on Andy's phone.
- 1001 Cherry Ave Unit 102 in both History (#10023) and Uncompleted (Andy's photo): cause
  not proven; most likely saved once and entered again. Uncompleted now shows each price
  and "Looks the same as #... in History" (same customer, address, date and total). Deleting
  the extra copy no longer deletes photos that History still uses. Pushed 2026-12-27.
- Voice typing put the last answer back in the box (Andy's photo, 2026-12-27): DONE, pushed to main 2026-12-27.
   Likely the phone's voice typing delivering its tidied-up text after
  the answer was sent. The app now clears a copy of the answer just sent (3+ words, same
  numbers, within 30 seconds, once). A different price is never cleared. Not tested with
  real voice typing on a phone.
- Leaving My Info (Andy's photo, 2026-12-26: "not clear where you can go"): DONE, pushed to main 2026-12-27.
   Save now closes My Info, returns to the main screen and says what is
  next, including a changed next invoice number. The "Done" button is gone. Tapping another
  tab with unsaved changes asks to save them. A next number already used no longer blocks
  saving: the app uses the first free one after it and says so.
- "+ New Invoice" after finishing (Andy's photo, 2026-12-26: "no way forward"): DONE,
  pushed to main. Shown only once the invoice is in History or saved, so it can't throw
  away unsaved work. This partly reverses Batch B's "Delete Start New Invoice".
- "Partner / Client" correction: DONE 2026-12-26, pushed to main.
  It now changes the Bill To name, address, email and phone too, and works for drafts and
  from History. A new typed name is saved to My Clients with a blank address, never the old
  client's. In BPLW mode the list shows partners and your own clients, so a bill can be
  moved between them; a typed name that isn't a saved client stays billed to BPLW.
  The job address also stays saved under the first (wrong) client.

### SERVER PROTECTION — DECIDED 2026-12-26: settings only, build nothing
Andy's decision: keep automatic credit reload off in the Anthropic account. CONFIRMED off
2026-12-26 from his billing page. Open: check on the Console's usage page that the app uses
this account and that the spending matches the invoices made. No access codes: too much friction for users. server.js stays off
limits. The most that can be lost is the credit balance; if it runs out, the AI stops until
he adds credit. If strangers ever drain it, look first at limits on the server that users
don't see, then at private links tapped once. The original proposal is kept below.

- Stop strangers using the server and spending Andy's Anthropic credits.

**The problem (read from server.js, commit 654cbe9).** `/api/chat` answers
anyone. It checks no password, code or origin, and has no usage limit. It
forwards whatever it is sent, so a stranger can use it as a free general AI,
with any prompt, any size and any reply length (4096 tokens is a minimum there,
not a maximum). Its address is in index.html, and both repos are public.

**Step 1. Cap the damage (settings only, no code).** In the Anthropic Console,
set a low monthly spend limit and turn off automatic credit reload. If the key
is shared with anything else, give this app its own key. This limits the loss
even if everything below fails.

**Step 2. Access code per person.** The app asks once for a code, saves it on
the phone and sends it with each request. The server refuses requests without a
valid code. Codes live in Render's settings (for example
`ACCESS_CODES=andy:...,alfonso:...`), never in GitHub. One person's code can be
removed without affecting the others. The code must be typed in, not built into
index.html, because anyone can read that file.

**Step 3. Limits on the server.** Accept only the system text and messages;
drop everything else (tools, model). Cap reply length and request size. Limit
each code to a daily number of requests, plus slow down repeated wrong codes.
The counter would be in memory, so it resets when Render restarts; Step 1 is the
real ceiling.

**Order of work, so the app never breaks:** (a) server accepts the new header
and only logs missing codes, because today's server would make the browser block
that header; (b) the app starts asking for and sending the code; (c) once both
phones have a code, turn on refusal with a Render setting. Undo = switch that
setting off.

**Considered and not recommended:** allowing only hablacuenta.com (stops other
websites, not scripts, which can fake it; fine as an extra); hiding the server
address (it is visible in the page); full user accounts (far more to build).

**What it does not stop:** someone who is given or steals a code, up to the
daily limit. Losing the phone means changing that code.

**Needs from Andy:** is Hablacuenta invite-only (codes work), or should strangers
be able to sign up someday (would need accounts instead)? It also means changing
server.js, which is currently off limits.

### BACKLOG (don't build)
Invoice tracking, estimates, recurring-client shortcut, saved line items per
client, expense tracking, payment reminders, voice-only mode, read-back invoice,
mileage tracking, multiple business profiles, year-end summary, Help & Feedback panel, job address editing, in-app mic
button (paused), sharing the invoice preview as a text.

### Rules
- Ask Andy only about things that can't be learned from the code.
- Run the tests; don't push until Andy approves.
- For each fix, give Andy a way to check it on the phone.

## Open questions / not yet decided

- **Outside testing:** Andy plans to have a different AI test the live site
  (given only the web address, never this repo). Reproduce each reported problem
  before changing anything.
- **Found during Batch B, not fixed (not on the list yet):**
  - Repetition: every receipt asks store, item, date, cost and photo separately,
    even for several items from the same store on the same day.
  - Headings on the PDF ("BILL TO", "NOTES"...) are always English, even with
    "Invoice in ES".
  - BPLW partners' names, emails, phones and property addresses are in
    index.html, which is public.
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
