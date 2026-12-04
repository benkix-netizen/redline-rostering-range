# REDLINE Roster

The new roster system: one Google Sheet ("REDLINE Roster HQ") as the source of truth, an Apps Script backend that sends every email, and a website for you, the DJs, venue clients and the public.

## What's where

| Folder | What it is |
| --- | --- |
| `hq/` | The website (GitHub Pages). Runs as a preview with December data until `config.js` has the backend address. |
| `hq-backend/apps-script/` | The backend. Paste these files into an Apps Script project. |
| `hq-backend/tools/` | Local tests (`node tools/test-backend.js` runs the whole backend against December data). |

## Pages

- `#/desk?k=YOUR_KEY` – your booking desk: roster, events, people, changes and reliability, hours, setup.
- `#/me?t=…` – each DJ's own page: sets, availability, profile. Sent in their emails.
- `#/join` – sign-up link for new DJs, MCs and media.
- `#/client?c=…` – a venue manager's lineup with a "request a change" box.
- `#/` – public lineups.

## Going live (about 15 minutes, needs you)

1. **Share the sheet.** In Drive, share *REDLINE Roster HQ* with `benki@redlineartistry.com` as Editor.
2. **Create the backend** signed in as `benki@redlineartistry.com`: go to script.google.com → New project, name it *REDLINE Roster*. Create one file per `.gs` file in `hq-backend/apps-script/` and paste each in. In Project settings tick "Show appsscript.json" and paste that file too.
3. **Run `setup`** (pick it in the function menu → Run). Approve the permissions. It creates the triggers, the *ALL DJ ASSETS* and backup folders, and logs your private desk link.
4. **Deploy:** Deploy → New deployment → Web app → Execute as *Me*, Who has access *Anyone* → Deploy.
5. **Run `showApiUrl`** and send Claude the line it logs. Claude puts it in `hq/config.js` and makes the site live.
6. **Run `importAvailability`** to copy December's answers from the LKF, NEO and Discovery sheets.
7. Emails start in **test mode**: every email goes to you only, marked [TEST]. When you're happy, Project settings → Script properties → set `MAIL_MODE` to `live`.

## The monthly routine

0. Mark any closed nights first (Roster → **Mark a night closed**: public holidays, private functions, or a From–To range for a break like Christmas). Closing a night that already has sets removes them and tells the DJs, with no fault.
1. **Create a month from the template** (Roster tab) for each venue. It arrives as a **draft**: DJs and clients can't see it, nobody is emailed, nothing is logged.
2. Availability closes on the 25th. Hit **Auto-fill** on the draft banner. It fills every open set from yes/maybe answers, spreads sets evenly, prefers reliable and on-time people, avoids clashes and tight travel, and keeps LKF's Thursday double with one DJ (`keepSameDj` in the Slots tab). Anything nobody is free for stays open.
3. Check it over and change anything by tapping a set — no reasons needed while it's a draft.
4. **Publish**. Each DJ gets one email listing all their sets with a single "Confirm all" button. From then on, changes need a reason and email the people affected.

## Public holidays

Victorian public holidays are worked out automatically (Easter, King's Birthday, Melbourne Cup, Christmas/Boxing Day substitutes, etc. — checked against business.vic.gov.au for 2027). The AFL Grand Final Friday is assumed to be the last Friday of September until you set the real date in Setup.

- Nights are labelled on the roster, DJs' availability pages and lineups: public holiday, the night before one, long-weekend Sunday/Thursday, Christmas Eve, New Year's Eve.
- "Big nights" list on the Roster tab: holiday eves on nights a venue doesn't usually open, with one tap to add sets (copied from that venue's Saturday times) or dismiss.
- "Mark a night closed" lists public holidays on your regular nights for the next 6 months with one-tap Close buttons.
- Hours report has a Public holiday column ("yes", or "from midnight" when a set runs into one) for holiday rates.

## Month end and invoicing (Month end tab)

For each venue in the **Billing** tab:
1. **Check**: problems listed (no finish time, nobody answered "finished at?", unconfirmed or empty past sets). "Ask DJs to confirm their sets" emails each DJ their list with ✅ All correct / ✏️ Something's wrong. Tick "I've checked".
2. **Invoice**: preview built like the real invoices — Discovery: a "DJ set" line per set + monthly management fee; LKF: Thursday Equipment + Management $125 + your own "Consult" hours per night (public holidays $150). Actual finish times, 1-hour minimum. **Create** copies last month's invoice sheet into the invoices folder (next B-number across all clients, rows never deleted), exports a one-page A4 PDF with no gridlines, and leaves a Gmail draft in the Redline inbox. Nothing is sent.
3. **Tracker**: "Log to tracker" writes the income row and the linked DJ payout row to the 2026 tracker in its formats (d/m/yy, $X.XX, ref without the B).
DJ payouts and a 12% super estimate are shown for subcontracted sets (Clinton, Mu).

Setup: share the invoices folder and the 2026 tracker with benki@redlineartistry.com (editor). Email wording, recipients, rates and template are editable in the Billing tab ({no}, {month}, {venue} placeholders).

## Changing the roster by voice (Claude on your phone)

Two tabs in the HQ sheet keep this cheap:
- **Upcoming**: next 21 days, one short row per set (refreshed every 15 min and after every change).
- **Commands**: Claude appends one row (`book`, `off`, `cover`, `confirm`, `finish`, `times`, `close`, `reopen`). `processCommands` runs every minute through the normal rules (reasons, change log, emails) and writes `status` + `result` back. Claude never edits the roster tabs directly.

## Rules built in

- Every change needs a reason. Red reasons (dropped, no-show, late, unapproved swap, left early) count against the DJ taken off; the rest don't.
- Reliability score (last 6 months): drop with under 24h notice = 3, under 3 days = 2, otherwise 1; no-show = 5. Warning in the picker at 4+ (`OFFENDER_THRESHOLD`).
- Declining a booking more than 7 days out (and before confirming) is free. Later than that it's a drop.
- Venue/role access decides who can be booked where. Special events are open to anyone with the role, minus their "can't play at" list (e.g. Lance at Spiegel Haus).
- Clash = overlapping sets. Travel warning = different areas less than 90 minutes apart (e.g. Discovery in Burwood then a CBD set).
- After each set (or the last of back-to-back sets) the DJ gets a "Finished at…?" email. No answer after 36h → scheduled time used and flagged in Hours.
- Availability is due on the 25th of the month before (`AVAIL_DEADLINE_DAY`). The Changes tab shows on time / late (days) / never sent per person from December 2026 (`AVAIL_TRACK_FROM`). Nudges go out 7 and 3 days before, on the day, and the two days after (marked late).
- Daily 10am: tomorrow's reminders, your digest. Mondays: client lineups. Sundays: sheet backup.
- Hand edits to the sheet show a warning and are logged as "manual edit, no reason".
