# Idea: automatic study prep before tests (not started)

Requested by the founder on 26 Dec 2026. Not built yet; keep in mind when planning study features.

## What it should do

1. A student brings in their homework and tests (screenshot scan, pasted text or manual entry today).
2. One to two days before each test, Werloo automatically prepares a study pack in the student's
   workspace, without the student asking:
   - flashcards for the test topics,
   - short notes on what to know,
   - a small to-do list of what to revise and when.
3. The student gets a reminder that the pack is ready.

## Sources the founder wants to use

uzdevumi.lv, skolo.lv, soma.lv and maconis.lv (Latvian learning platforms).

These are other companies' copyrighted materials. Do **not** scrape or copy them. Use their
content only through an official agreement or API (licence, partnership or affiliate links). Until
then, generate packs from the student's own materials (task text, uploaded notes, photos) and the
curriculum topic names, and optionally *link* to the relevant page on those sites.

## Fit with the plan

- Counts as study help: Premium gets it automatically; Free could get one auto-pack a week
  (matches the "one study-help try a week" rule).
- Builds on existing pieces: assessments/tests, flashcard and revision-plan generation, the
  planner, notifications.
- Needs: a scheduled job (pg_cron) that finds tests 1–2 days away and creates the pack, an opt-out
  setting, and cost limits for AI usage.

## Outreach

Add uzdevumi.lv, skolo.lv, soma.lv and maconis.lv to `docs/integrations/partner-outreach.md`
when the founder is ready to contact them.
