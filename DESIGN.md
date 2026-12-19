---

name: dÅre
description: The chapter ski trip's site and its organisers' back office; the dashboard wears the "piste" theme.
colors:
snow: "#f5f8fb"
sign-ink: "#13213a"
card-white: "#ffffff"
piste-green: "#1f9d55"
piste-blue: "#1f6feb"
piste-red: "#d93b3b"
wood: "#8b5a33"
wood-dark: "#6b4424"
muted-ink: "#5a6a82"
secondary-snow: "#e9f0f7"
muted-snow: "#eef3f8"
accent-snow: "#e7eef6"
hairline: "#d9e3ee"
input-edge: "#cfdae7"
sidebar-snow: "#eef4fa"
well-snow: "#f4f8fb"
sky-high: "#cbe5fb"
sky-low: "#eef6fc"
window-dark: "#e2eaf3"
window-lit: "#fff5d9"
marker-violet: "#7c4dcc"
marker-teal: "#0f8b8d"
marker-amber: "#b7700a"
typography:
display:
fontFamily: "Big Shoulders Display, Instrument Sans, sans-serif"
fontSize: "3rem"
fontWeight: 800
lineHeight: 1
letterSpacing: "0.03em"
headline:
fontFamily: "Big Shoulders Display, Instrument Sans, sans-serif"
fontSize: "1.5rem"
fontWeight: 800
lineHeight: 1
letterSpacing: "0.03em"
title:
fontFamily: "Big Shoulders Display, Instrument Sans, sans-serif"
fontSize: "1.125rem"
fontWeight: 800
lineHeight: 1.1
letterSpacing: "0.03em"
body:
fontFamily: "Instrument Sans, system-ui, sans-serif"
fontSize: "0.8125rem"
fontWeight: 400
lineHeight: 1.625
control:
fontFamily: "Instrument Sans, system-ui, sans-serif"
fontSize: "0.75rem"
fontWeight: 500
lineHeight: 1.33
label:
fontFamily: "Instrument Sans, system-ui, sans-serif"
fontSize: "0.6875rem"
fontWeight: 600
lineHeight: 1
letterSpacing: "0.02em"
rounded:
none: "0px"
window: "2px"
extra-bed: "4px"
full: "9999px"
spacing:
slot-gap: "3px"
unit-gap: "6px"
card: "16px"
card-wide: "20px"
building-gap: "80px"
components:
button-primary:
backgroundColor: "{colors.sign-ink}"
textColor: "{colors.card-white}"
typography: "{typography.control}"
rounded: "{rounded.none}"
padding: "0 10px"
height: "32px"
button-outline:
backgroundColor: "{colors.snow}"
textColor: "{colors.sign-ink}"
typography: "{typography.control}"
rounded: "{rounded.none}"
padding: "0 10px"
height: "32px"
input:
textColor: "{colors.sign-ink}"
typography: "{typography.control}"
rounded: "{rounded.none}"
padding: "4px 10px"
height: "32px"
card:
backgroundColor: "{colors.card-white}"
textColor: "{colors.sign-ink}"
typography: "{typography.body}"
rounded: "{rounded.none}"
padding: "{spacing.card}"
filter-chip-on:
backgroundColor: "{colors.sign-ink}"
textColor: "{colors.card-white}"
typography: "{typography.control}"
rounded: "{rounded.none}"
padding: "0 10px"
height: "28px"
person-card:
backgroundColor: "{colors.card-white}"
textColor: "{colors.sign-ink}"
rounded: "{rounded.none}"
padding: "8px 10px"
width: "11rem"
height: "4.75rem"
housing-unit-empty:
backgroundColor: "{colors.window-dark}"
rounded: "{rounded.window}"
padding: "5px 7px 7px"
housing-unit-partial:
backgroundColor: "{colors.card-white}"
rounded: "{rounded.window}"
padding: "5px 7px 7px"
housing-unit-full:
backgroundColor: "{colors.window-lit}"
rounded: "{rounded.window}"
padding: "5px 7px 7px"
housing-sign:
backgroundColor: "{colors.wood}"
textColor: "{colors.card-white}"
rounded: "{rounded.none}"
padding: "4.8px 20px 4.8px 9.6px"
---

# Design System: dÅre

## Overview

**Creative North Star: "A Sunny Day on the Piste"**

The dashboard (`/dashboard`, the `[data-piste]` theme set on `<html>` so dialogs, menus and toasts inherit it) is a bright day in Åre: snow-white surfaces, navy ink lettered like a piste sign, and the piste-difficulty colours used as markers rather than decoration. Headings are condensed uppercase trail signs; everything else is a calm, compact sans. Corners are square, shadows are soft lifts off the snow, and the theme is always light.

The housing board (`/dashboard/boende`) pushes the same world into illustration: every rented building is a drawn front elevation standing in a sky gradient on a ground line, apartments are windows that light up as people move in, faces sit in bed slots, and a wooden arrow sign names each building. The illustration is made from the same tokens as the forms around it, so the board and the admin pages read as one place.

The landing page (`/`) has its own night-sky look and shares only the font families (Big Shoulders Display, Instrument Sans, IBM Plex Mono); it does not use the piste tokens. Outside the piste theme, the shadcn defaults (`:root`/`.dark` OKLCH neutrals, JetBrains Mono as the base font) still apply.

**Key Characteristics:**
- Snow surfaces, navy sign ink, piste colours as state markers.
- Trail-sign headings (Big Shoulders Display 800, uppercase, 0.03em) over Instrument Sans UI.
- Square corners on every control and container (shadcn base-lyra, `rounded-none`).
- Soft navy-tinted lifts instead of borders-plus-shadows; inset wells for grouping.
- On the board: buildings as elevations, apartments as windows, people as faces.

## Colors

A cold, sunlit palette: near-white snows, one navy ink, and four saturated marker colours that always mean something.

### Primary

- **Sign Ink** (#13213a): all text, primary buttons, active filter chips, count tags, building outlines, roofs, the ground line. Also the `--piste-black` marker.

### Markers (piste colours)

- **Piste Green** (#1f9d55): success and "wishes met": progress bar fill, met wish badges, wished-roommate highlights, the all-placed confirmation.
- **Piste Blue** (#1f6feb): focus rings (`--ring`), selection, drop targets, incoming bed slots, the dragged-card token, partial wish matches, link hover on unit numbers.
- **Piste Red** (#d93b3b): destructive and "over": overfull windows, unlinked wishes, wishes not met, drops that exceed beds.
- **Wood** (#8b5a33) and **Wood Dark** (#6b4424): signposts (the building sign), extra-bed slot borders, one of the facade walls.
- **Extra markers** (Violet #7c4dcc, Teal #0f8b8d, Amber #b7700a): only in the board's marker set, for year chips, staben's custom field chips and collaborator cursor colours, alongside the four piste colours and wood.

### Neutral

- **Snow** (#f5f8fb): page background.
- **Card White** (#ffffff): cards, popovers, person cards, lit windows' base, the ground.
- **Muted Ink** (#5a6a82): secondary text, facts lines, floor numbers.
- **Secondary / Muted / Accent Snow** (#e9f0f7 / #eef3f8 / #e7eef6): shadcn secondary, muted hover fills, accent.
- **Hairline** (#d9e3ee) and **Input Edge** (#cfdae7): borders and input borders.
- **Sidebar Snow** (#eef4fa): the dashboard sidebar in both themes.
- **Well Snow** (#f4f8fb, inset edge #e1e9f2): the `well` utility for quiet grouped areas.

### Board scenery

- **Sky** (#cbe5fb to #e2f0fc to #eef6fc): the stage gradient.
- **Window Dark** (#e2eaf3) / white / **Window Lit** (#fff5d9 with a warm inner glow): empty, partial and full apartments.
- **Facade walls** cycle six wood and slate pairs (wall/sill: #8b5a33/#6b4424, #b3c4d6/#93a8bf, #6b4424/#4e2f15, #c9a27a/#a7805a, #7f95ab/#63788e, #a5694a/#84503a), assigned per building by index.

### Named Rules

**The Marker Rule.** Green, blue and red are state, never ornament: green means good or met, blue means selected, focused or incoming, red means over or broken. A new surface that needs a colour for decoration uses ink, snow or wood.

**The Tint Rule.** Chips coloured from the marker set take their colour through a `--c` custom property and mix it toward white for fill (11%) or border (35%) and toward ink for text (80–85%); no chip uses its marker colour at full strength as a fill.

## Typography

**Heading font:** Big Shoulders Display (900 file loaded, rendered at 800), fallback Instrument Sans. Condensed and uppercase, it is the piste-sign voice.
**UI font:** Instrument Sans (400/500/600), fallback system-ui. Compact and neutral.
**Mono:** JetBrains Mono Variable is the base `html` font and shadcn's baked `font-heading` outside the piste theme; inside it, the body switches to Instrument Sans.

### Hierarchy

- **Display** (800, 36px on phones / 48px from `sm`, 36px on `short` screens, line-height 1, 0.03em, uppercase): page titles via `trail-sign` in the page header and the board's title row.
- **Headline** (800, 24px, uppercase): the queue's heading; big tabular numbers on the dashboard home use the same sign at 30–36px.
- **Title** (800, 18px, line-height 1.1, uppercase): card titles (`[data-slot=card-title]`), section headings, sheet and dialog titles that carry `trail-sign`; unit numbers in windows at 17px.
- **Body** (400, 13px inside piste cards, relaxed leading): card content; person-card names at 13px/600.
- **Control** (500, 12px): buttons, inputs, menus, filter chips, toolbar.
- **Label** (600, 11px, line-height 1): wish badges, year chips, field chips, facts lines; 10–10.5px only for building-sign counts and photo-card captions.

### Named Rules

**The Trail-Sign Rule.** Every heading in the dashboard is a `trail-sign` (Big Shoulders Display 800, uppercase, 0.03em tracking, line-height 1); body and control text never go uppercase. Numbers that count things use `tabular-nums`.

## Layout

Dense, laptop-first operating screens. Cards use 16px inner spacing, 20px from 40rem up (`--card-spacing`). Controls are 32px tall (28px `sm`, 24px `xs`) and grow to 40px under `pointer: coarse`.

The board fills the viewport: title row (title, placed/beds count with a 6px progress bar, online faces), toolbar, then the stage (sky, horizontally scrollable, `zoom` from 40% to 150% with a fit default stored per browser), and the queue docked at the bottom as a single scrolling row of 11rem × 4.75rem person cards with edge fade masks. Buildings stand 80px apart with 56–64px side padding; floors pad 6px 10px with 6px between windows; bed slots wrap at 3px gaps.

Breakpoints in use: `sm` 40rem, `md` 48rem, and a custom `short` variant (`max-height: 50rem`) that trims chrome on laptop-height screens.

## Elevation & Depth

Mostly flat with soft, navy-tinted lifts; depth comes from tone (snow under white) before shadow.

**Shadow Vocabulary**
- **Card lift** (`0 1px 0 rgb(19 33 58 / 4%), 0 8px 24px -16px rgb(19 33 58 / 25%)`): piste cards, stage zoom control and building jump bar.
- **Popover lift** (`0 1px 0 rgb(19 33 58 / 4%), 0 16px 32px -16px rgb(19 33 58 / 45%)`): the house photo peek card.
- **Hover lift** (`0 8px 18px -14px rgb(19 33 58 / 45%)`): person card on hover or focus.
- **Queue shelf** (`0 -14px 30px -24px rgb(19 33 58 / 35%)`): the docked queue's top edge.
- **Well** (`inset 0 0 0 1px #e1e9f2` on #f4f8fb): grouping inside cards instead of hard borders.
- **Rings as state**: drop targets glow blue (`0 0 0 2px` blue, `0 0 0 7px` blue 22%, `0 0 30px 8px` blue 35%), overfull targets ring red, a collaborator's focus rings in their cursor colour, selected and wished faces get a white gap then a 1.5px blue or green ring.

### Named Rules

**The Lift-Off-Snow Rule.** Shadows are navy at low alpha with a negative spread, so they read as a soft lift under the element, never a hard edge or offset block.

## Shapes

Square everywhere by default: buttons, inputs, cards, chips, menus and sheets are `rounded-none` (base-lyra). Round is reserved for people: faces, cursors' avatars, bed slots and the small dot in wish badges are full circles. The board adds two small exceptions with meaning: windows are 2px, and extra beds are small rounded squares (4px slot, 5px face) so they read apart from regular beds. Arrow shapes (a 9px point on the building sign, 14px on sidebar items) come from `clip-path`, the signpost silhouette of the theme. Building outlines are 1.5px sign-ink strokes; free beds are 1.5px dashed circles.

## Components

### Buttons

Square and quiet. Primary is sign-ink fill with white text (hover 80% ink); outline is snow with a hairline border and muted hover; ghost hovers muted; destructive is a 10% red tint with red text. 32px tall, 10px side padding, 12px/500 text, 16px icons. Focus: ring-coloured border plus a 1px ring at 50%. Active nudges down 1px. Disabled at 50% opacity.

### Inputs

Square, transparent fill, input-edge border, 32px (40px coarse, 16px text on coarse to avoid zoom). Focus matches buttons; invalid turns the border destructive with a faint red ring.

### Cards

White, square, ring at 10% ink, card lift shadow, 13px body, trail-sign titles at 18px.

### Filter chips

Square 28px toggles with a count: off is white with input border and muted hover; on is sign-ink fill, white label, pale count (#b9c6d6). `aria-pressed` carries state.

### Count tag

A sign-ink block with white tabular numerals beside a trail-sign heading (the queue count); a filtered count shows `shown/total` with the total at 55% white.

### Sidebar sign

Dashboard navigation items are white arrow-shaped signs (`clip-path` point) in trail-sign 17px; active fills with the section's sign colour and white text.

### Person card (signature)

A white 11rem × 4.75rem card: face (34px), name, year chip, wish badge, optional note icon, up to three field chips, and a dotted grip in the top-right corner. Hover lifts; focus adds a 2px blue outline; selected turns blue-bordered on #f3f8ff; wished-by-spotlight gets a green ring; held by a collaborator turns dashed in their colour at 55% opacity.

### Facade and window (signature)

A building is a stack of floor bands in its wall colour, outlined in sign ink, with a snow-capped pitched or flat roof, snow on narrower ledges, a striped stone plinth, trail-sign floor numbers to the left and a wooden arrow sign (name and placed/beds) in front. Each apartment is a window: unit number, facts line or hovered person, house wish badge, and a bed slot per bed. Windows light by fill (`data-fill` empty, partial, full); hover outlines in ink; over rings red; drop targets glow blue (red when the drop exceeds beds); a collaborator's focus rings in their colour; while people are selected, windows become `cursor: copy` targets.

### Bed slot and face

24px circles (18px rounded squares for extra beds). Free slots are dashed (#a9bacd, darker #93a7bd in dark windows, wood-toned #b98a62 for extra beds); incoming slots fill 16% blue with a blue dash, or red when over. Faces show the person's picture or initials on one of six pale tints; coarse pointers get a 5px invisible hit margin.

### Chips and badges

**Year chip**: 11px/600 text on its marker colour mixed 11% into white. **Field chip**: 1px border at 35% marker, text at 85%. **Wish badge**: 11px/600 with a 6px dot, coloured by the Marker Rule (`met/wanted`, or a question icon with the unlinked count in red).

### Live presence

Collaborator cursors are a white-stroked arrow in their colour with a first-name tag in that colour; a dragged group follows as a tilted (-3°) white chip with faces. Your own drag token is up to three 38px faces ringed in blue beside a blue name tag. Watchers (16px faces ringed in the viewer's colour) sit on whatever card or window someone has open.

## Do's and Don'ts

### Do:

- **Do** set headings with `trail-sign` (Big Shoulders Display 800, uppercase, 0.03em); for sheet and dialog titles, add the class so the unlayered rule overrides shadcn's baked mono `font-heading`.
- **Do** keep every control and container square (`rounded-none`); reserve circles for faces, slots and dots.
- **Do** use piste green, blue and red only as state markers, per the Marker Rule.
- **Do** tint marker-coloured chips through `--c` with `color-mix` toward white and ink.
- **Do** use the card lift (`0 1px 0 rgb(19 33 58 / 4%), 0 8px 24px -16px rgb(19 33 58 / 25%)`) for floating white surfaces on snow.
- **Do** keep 120ms ease for hover and state transitions, and switch off the face flight and snow burst under `prefers-reduced-motion`.
- **Do** give touch targets their coarse-pointer sizes (40px controls, a 5px hit margin around faces).

### Don't:

- **Don't** use the dark theme inside `[data-piste]`; the piste theme is always light.
- **Don't** round buttons, inputs, cards or chips.
- **Don't** use hard offset shadows or heavy borders to separate areas; use a well or the card lift.
- **Don't** colour decorative elements green, blue or red.
