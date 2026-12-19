# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

- **Visitors and ticket buyers:** Datasektionen students heading to dÅre, the chapter's ski trip to Åre. They land on the countdown page, follow the ticket link and play Puckopist.
- **dÅrestaben (admins, `$dare:admin`):** the trip's organisers. They run the ticket release, the Jäger vs Minttu pub battle, Puckopist moderation and the housing placement from `/dashboard`, usually together in one room on their own laptops, sometimes from a phone.
- **Judges:** score Jäger vs Minttu and nothing else.

## Product Purpose

The trip's own site and its organisers' back office. Success for the dashboard is that staben gets each job of the trip done quickly and together, without spreadsheets passed around.

Housing placement (`/dashboard/boende`): staben places every participant into the rented SkiStar apartments by hand, together and live. People sign up through a Google Form with up to five roommate wishes and free-text wishes; houses have a fixed number of beds plus optional extra beds. Placement is never automatic: the tool shows who wants to live with whom and what each house is like, and people decide.

## Operating Context

- Source data lives in Google Sheets and Forms (house list, participant list, form responses) and arrives as CSV exports. Data is messy: misspelled names, group names ("Staben", "DKM"), several names in one field, late or duplicate responses.
- House listings are SkiStar pages in Åre; photos, floor plans and facts come from SkiStar's public catalog API.
- Faces come from rfinger through SSO's internal API (`/api/users`, `/api/search`), which only answers inside Datasektionen's cluster.
- Deployed to Datasektionen's Nomad cluster as a single instance; Postgres; login through Datasektionen SSO.

## Capabilities and Constraints

- The repository is public: participant names, wishes and placements are only ever imported through the UI into the database, never committed.
- Participants consented to storage of their form answers until 30 January 2027 for planning the event.
- Realtime collaboration is self-hosted on the site's own Postgres LISTEN/NOTIFY and server-sent events; no third-party realtime service.
- Placement is per house (bed slots, extra beds separate), not per bedroom.
- Staben defines its own attributes ("custom fields") on houses and people.
- Swedish UI; dates and times in Swedish time.

## Brand Commitments

- dÅre 27 logos in `public/`. The name is written dÅre.
- The dashboard's "piste" theme: a sunny day in Åre, navy sign ink, piste-difficulty colours as markers, trail-sign headings.

## Evidence on Hand

- Real house list (32 houses, 143 beds + 7 extra), 136 participants and 127 form responses for dÅre 2027 exist as CSV exports held by staben, not in the repo.

## Product Principles

- People place, the tool informs: never auto-place, always show why a placement is good or bad.
- Messy input is normal: everything imported can be corrected in place, and nothing is lost on re-import.
- Together and live: every change is visible to everyone at once, and who is doing what is obvious.
- Participant data stays on Datasektionen's servers and is easy to delete after the trip.
