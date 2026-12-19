---

version: 1
slug: "src-routes-authed-dashboard-admin-boende-tsx"
primary_target: "src/routes/_authed/dashboard/_admin/boende.tsx"
related_targets: []
---

# Boende (housing placement board)

Scope: `/dashboard/boende`, admins only. Mode: operate. Inside the established piste world (dashboard theme in `src/styles.css`).
Audience: dÅrestaben, 6–10 people in one room on laptops (phones too), placing ~144 people into 32 SkiStar apartments by hand, live together.
Job: see houses (photos, facts, beds) and people (faces, year, wishes, own fields); drag people into houses; fix messy data in place; import sheets/PDFs; export.
Constraints: no auto-placement; participant data never in git; self-hosted realtime; per-house placement with extra beds distinct.

## Direction contract

THESIS: The board is Åre itself: every rented building stands as a drawn front elevation and its apartments are lit windows you drop people into. It refuses the category default of a kanban of identical cards.

OWN-WORLD: Piste palette (snow #f5f8fb, navy sign ink #13213a, piste green/blue/red, wood #8b5a33) with sky-gradient stage, navy pitched roofs with snow caps, wood/stone facade walls, white apartment "windows" holding round face slots (dashed = free, small rounded-square = extra bed, red ring = over), wooden arrow signposts naming buildings, trail-sign Big Shoulders labels, Instrument Sans UI.

STORY: Staben sees at a glance which apartments are full, half-empty or unhappy (wish badges), whose cursor is where, and who is still waiting in the lift queue; they drag a person (or their whole wish group) from the queue onto a window, watch it land for everyone, open any card to fix data, and export when done.

FIRST VIEWPORT: Title row (BOENDE trail sign, live placed/beds count with bar, online faces), toolbar (search, filters, Importera/Exportera/Fält), then the stage: buildings side by side on a ground line under sky, Dähliehuset first with floor numbers 3–7, a building jump bar top-right, horizontally scrollable; docked below, the OPLACERADE lift-queue strip of person cards with year filter chips. Live cursors and the dragged card float over everything.

FORM: Husfasader (building elevations) — list position 4 of 7, dealt lead. seed:a36f6a43210c80ba

FINISH: "unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance"

Signature move: buildings as elevations with apartments as windows; the dragged person lands into a window slot with a spring, and others see the card fly.
Open decisions: none.
