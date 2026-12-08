# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Two primary audiences, weighted equally:

- **The owner (Buttons, Redline Artistry)**: rosters DJs and crew across several venues and uses this hub as a cross-venue overview of who's on where, this week and this month.
- **DJs and crew** (DJs, MCs, media, staff): check when and where they're on across every venue in one place and add their sets to their calendar. They are typically on a phone, often on the go.

## Product Purpose

The shared front door for Redline Artistry's rosters. It links to each venue's own roster/availability site and adds combined "This week" and "This month" views across all venues, including a one-click "Add all my sets" to calendar. Success: anyone can see their upcoming gigs across every venue in seconds, without opening each venue's site separately.

## Positioning

It is the only place that merges every Redline venue's roster into a single timeline. Each venue site has its own sheet and its own data shape; this hub reads them all and puts them side by side.

## Operating Context

- Static site on GitHub Pages (`benkix-netizen/redline-rostering-range`): `index.html` (landing + venue cards), `this-week.html`, `this-month.html`. Plain HTML/CSS/JS, no build step.
- Data is fetched live from each venue's Google Sheet. The venues use different grid shapes, so each has its own parsing path: LKF Bar and Discovery Fusion BBQ use a per-DJ grid, Special Events uses a flat Crew/Events table, and Neo puts the role in column A with dates in the header row.
- The owner fills in the actual rosters by hand in Google Sheets. This site only displays them and never decides who plays.

## Capabilities and Constraints

- Venues: LKF Bar, Discovery Fusion BBQ, Special Events (one-off event crew), and Neo (Friday nights). **Neo stopped trading in October 2026.** Show it as ended/archived rather than removing it, because a similar weekly night may come back.
- Each venue card links out to that venue's roster, calendar invites, and availability form, which are separate repos.
- Calendar export: per-set and "Add all my sets" across venues.
- The owner stays in control. No auto-picking, auto-swapping, or automated messages to DJs.
- No paid services or new subscriptions.

## Brand Commitments

- Name: **Redline Rostering Range**, under Redline Artistry ("Redline Artist Rosters — powering nightlife, one track at a time.").
- Existing hero artwork: `redline-hero.webp` (animated).
- Each venue has its own accent colour identity (LKF green, Discovery amber, Neo purple/lime, Events red).
- Voice: casual and witty, short, emoji welcome, non-technical. Write it the way the owner talks to the crew.

## Evidence on Hand

- Real roster data comes live from the venue sheets.
- There are no testimonials, stats, or press, and future work must not invent any.

## Product Principles

1. **My gigs, fast.** The first thing anyone should see is who's on when. Everything else comes second.
2. **One hub, many venues.** Keep each venue recognisable while still reading as one Redline system.
3. **Phone-first.** Most visits happen on a phone, around nights out.
4. **Show, don't decide.** Surface roster context and leave every decision to the owner.
