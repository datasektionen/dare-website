import { readFileSync, statSync, writeFileSync } from "node:fs"
import {
  type AareLabel,
  type AareLift,
  type AareMap,
  type AarePlace,
  EXTENT,
  project,
} from "../src/components/housing/map-geo"

/*
 * Draws the map of Åre for the board's Karta view from OpenStreetMap:
 * water, forest, roads, the railway, pistes, lifts and buildings, as
 * compact SVG paths in the projection of `map-geo.ts`.
 *
 *   bun scripts/aare-map.ts              fetches from Overpass
 *   bun scripts/aare-map.ts osm.json     uses a saved Overpass answer
 */

// JSON, fetched by the map when it opens (and fetched again if that fails).
// © OpenStreetMap contributors, ODbL: https://www.openstreetmap.org/copyright
const OUT = new URL("../public/boende/aare-map.json", import.meta.url).pathname

const QUERY = `[out:json][timeout:90];
(
  way["highway"](63.385,13.02,63.425,13.14);
  way["aerialway"](63.385,13.02,63.44,13.14);
  way["piste:type"="downhill"](63.385,13.02,63.44,13.14);
  relation["piste:type"="downhill"](63.385,13.02,63.44,13.14);
  way["railway"="rail"](63.385,13.02,63.425,13.14);
  way["natural"="water"](63.37,13.0,63.425,13.16);
  relation["natural"="water"](63.37,13.0,63.425,13.16);
  way["building"](63.392,13.05,63.408,13.105);
  way["natural"="wood"](63.385,13.02,63.425,13.14);
  way["landuse"="forest"](63.385,13.02,63.425,13.14);
  node["aerialway"="station"](63.385,13.02,63.44,13.14);
  node["natural"="peak"](63.385,13.02,63.46,13.14);
  node["railway"="station"](63.385,13.02,63.425,13.14);
  node["place"](63.385,13.02,63.425,13.14);
);
out geom;`

type LatLon = { lat: number; lon: number }
type Tags = Record<string, string>
type Member = {
  type: string
  ref: number
  role: string
  geometry?: (LatLon | null)[]
}
type Element = {
  type: "node" | "way" | "relation"
  id: number
  tags?: Tags
  lat?: number
  lon?: number
  geometry?: (LatLon | null)[]
  members?: Member[]
}

type Pt = [number, number]

async function load(): Promise<Element[]> {
  const cached = process.argv[2]
  if (cached) return JSON.parse(readFileSync(cached, "utf8")).elements
  const res = await fetch("https://overpass-api.de/api/interpreter", {
    method: "POST",
    headers: {
      "User-Agent": "boende-map/1.0",
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: new URLSearchParams({ data: QUERY }),
  })
  if (!res.ok) throw new Error(`Overpass: ${res.status} ${await res.text()}`)
  return (await res.json()).elements
}

// Geometry ---------------------------------------------------------------

const toPts = (geometry: (LatLon | null)[] | undefined): Pt[] =>
  (geometry ?? [])
    .filter((g): g is LatLon => !!g)
    .map((g) => project(g.lat, g.lon))

const same = (a: Pt, b: Pt) => a[0] === b[0] && a[1] === b[1]

function segmentDistance(p: Pt, a: Pt, b: Pt) {
  const dx = b[0] - a[0]
  const dy = b[1] - a[1]
  const len = dx * dx + dy * dy
  const t = len
    ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len))
    : 0
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy))
}

/** Douglas–Peucker. */
function simplify(pts: Pt[], tolerance: number): Pt[] {
  if (pts.length <= 2) return pts
  const keep = new Uint8Array(pts.length)
  keep[0] = 1
  keep[pts.length - 1] = 1
  const stack: [number, number][] = [[0, pts.length - 1]]
  while (stack.length) {
    const [a, b] = stack.pop() as [number, number]
    let max = 0
    let at = -1
    for (let i = a + 1; i < b; i++) {
      const d = segmentDistance(pts[i], pts[a], pts[b])
      if (d > max) {
        max = d
        at = i
      }
    }
    if (at >= 0 && max > tolerance) {
      keep[at] = 1
      stack.push([a, at], [at, b])
    }
  }
  return pts.filter((_, i) => keep[i])
}

const W = EXTENT.width
const H = EXTENT.height

/** Sutherland–Hodgman against the map's rectangle. */
function clipRing(ring: Pt[]): Pt[] {
  const edges: [(p: Pt) => boolean, (a: Pt, b: Pt) => Pt][] = [
    [(p) => p[0] >= 0, (a, b) => lerpAt(a, b, 0, 0)],
    [(p) => p[0] <= W, (a, b) => lerpAt(a, b, 0, W)],
    [(p) => p[1] >= 0, (a, b) => lerpAt(a, b, 1, 0)],
    [(p) => p[1] <= H, (a, b) => lerpAt(a, b, 1, H)],
  ]
  let out = ring
  for (const [inside, cut] of edges) {
    if (!out.length) break
    const input = out
    out = []
    for (let i = 0; i < input.length; i++) {
      const cur = input[i]
      const prev = input[(i + input.length - 1) % input.length]
      if (inside(cur)) {
        if (!inside(prev)) out.push(cut(prev, cur))
        out.push(cur)
      } else if (inside(prev)) out.push(cut(prev, cur))
    }
  }
  return out
}

function lerpAt(a: Pt, b: Pt, axis: 0 | 1, value: number): Pt {
  const t = (value - a[axis]) / (b[axis] - a[axis])
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]
}

/** Liang–Barsky per segment; a line leaving and re-entering splits. */
function clipLine(pts: Pt[]): Pt[][] {
  const runs: Pt[][] = []
  let run: Pt[] = []
  for (let i = 0; i + 1 < pts.length; i++) {
    const a = pts[i]
    const b = pts[i + 1]
    const dx = b[0] - a[0]
    const dy = b[1] - a[1]
    let t0 = 0
    let t1 = 1
    let ok = true
    for (const [p, q] of [
      [-dx, a[0]],
      [dx, W - a[0]],
      [-dy, a[1]],
      [dy, H - a[1]],
    ] as const) {
      if (p === 0) {
        if (q < 0) ok = false
      } else {
        const t = q / p
        if (p < 0) t0 = Math.max(t0, t)
        else t1 = Math.min(t1, t)
      }
    }
    if (!ok || t0 > t1) {
      if (run.length > 1) runs.push(run)
      run = []
      continue
    }
    const p0: Pt = [a[0] + dx * t0, a[1] + dy * t0]
    const p1: Pt = [a[0] + dx * t1, a[1] + dy * t1]
    if (!run.length || t0 > 0) {
      if (run.length > 1) runs.push(run)
      run = [p0]
    }
    run.push(p1)
    if (t1 < 1) {
      runs.push(run)
      run = []
    }
  }
  if (run.length > 1) runs.push(run)
  return runs
}

function area(ring: Pt[]) {
  let sum = 0
  for (let i = 0; i < ring.length; i++) {
    const [x1, y1] = ring[i]
    const [x2, y2] = ring[(i + 1) % ring.length]
    sum += x1 * y2 - x2 * y1
  }
  return sum / 2
}

function centroid(ring: Pt[]): Pt {
  const a = area(ring)
  if (Math.abs(a) < 1e-6) {
    const n = ring.length
    return [
      ring.reduce((s, p) => s + p[0], 0) / n,
      ring.reduce((s, p) => s + p[1], 0) / n,
    ]
  }
  let cx = 0
  let cy = 0
  for (let i = 0; i < ring.length; i++) {
    const [x1, y1] = ring[i]
    const [x2, y2] = ring[(i + 1) % ring.length]
    const f = x1 * y2 - x2 * y1
    cx += (x1 + x2) * f
    cy += (y1 + y2) * f
  }
  return [cx / (6 * a), cy / (6 * a)]
}

const insideMap = ([x, y]: Pt) => x >= 0 && x <= W && y >= 0 && y <= H

/** Joins a multipolygon's member ways into closed rings. */
function assemble(lines: Pt[][]): Pt[][] {
  const rings: Pt[][] = []
  const rest = lines.filter((l) => l.length > 1).map((l) => [...l])
  while (rest.length) {
    const ring = rest.shift() as Pt[]
    let grew = true
    while (!same(ring[0], ring[ring.length - 1]) && grew) {
      grew = false
      const end = ring[ring.length - 1]
      for (let i = 0; i < rest.length; i++) {
        const l = rest[i]
        if (same(l[0], end)) ring.push(...l.slice(1))
        else if (same(l[l.length - 1], end))
          ring.push(...l.slice(0, -1).reverse())
        else continue
        rest.splice(i, 1)
        grew = true
        break
      }
    }
    rings.push(ring)
  }
  return rings
}

// Encoding ---------------------------------------------------------------

function encode(pts: Pt[], closed: boolean): string {
  const r: Pt[] = []
  for (const [x, y] of pts) {
    const p: Pt = [Math.round(x), Math.round(y)]
    if (!r.length || !same(r[r.length - 1], p)) r.push(p)
  }
  if (closed && r.length > 1 && same(r[0], r[r.length - 1])) r.pop()
  if (r.length < (closed ? 3 : 2)) return ""
  let s = `M${r[0][0]} ${r[0][1]}l`
  for (let i = 1; i < r.length; i++)
    for (const n of [r[i][0] - r[i - 1][0], r[i][1] - r[i - 1][1]])
      s += n < 0 || s.endsWith("l") ? `${n}` : ` ${n}`
  return closed ? `${s}z` : s
}

const line = (pts: Pt[], tolerance: number) =>
  clipLine(simplify(pts, tolerance))
    .map((run) => encode(run, false))
    .join("")

function polygon(rings: Pt[][], tolerance: number, minArea = 0) {
  return rings
    .map((ring) => {
      const closed = same(ring[0], ring[ring.length - 1])
        ? ring.slice(0, -1)
        : ring
      const cut = clipRing(simplify([...closed, closed[0]], tolerance))
      return Math.abs(area(cut)) >= minArea ? encode(cut, true) : ""
    })
    .join("")
}

/** Inside a set of rings, even–odd. */
function inside(p: Pt, rings: Pt[][]) {
  let hit = false
  for (const ring of rings)
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [xi, yi] = ring[i]
      const [xj, yj] = ring[j]
      if (
        yi > p[1] !== yj > p[1] &&
        p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi
      )
        hit = !hit
    }
  return hit
}

/** The spot deepest inside a (clipped) lake, for its name. */
function labelSpot(rings: Pt[][]): Pt | null {
  const all = rings.flat()
  if (!all.length) return null
  const xs = all.map((p) => p[0])
  const ys = all.map((p) => p[1])
  const [x0, x1, y0, y1] = [
    Math.min(...xs),
    Math.max(...xs),
    Math.min(...ys),
    Math.max(...ys),
  ]
  const step = Math.max(10, Math.min(x1 - x0, y1 - y0) / 40)
  let best: Pt | null = null
  let room = 0
  for (let x = x0 + step / 2; x < x1; x += step)
    for (let y = y0 + step / 2; y < y1; y += step) {
      const p: Pt = [x, y]
      if (!inside(p, rings)) continue
      let d = Number.POSITIVE_INFINITY
      for (const ring of rings)
        for (let i = 0; i < ring.length; i++)
          d = Math.min(
            d,
            segmentDistance(p, ring[i], ring[(i + 1) % ring.length])
          )
      if (d > room) {
        room = d
        best = p
      }
    }
  return best
}

// Build ------------------------------------------------------------------

const PISTE_COLOR: Record<string, keyof AareMap["pistes"]> = {
  novice: "green",
  easy: "blue",
  intermediate: "red",
  advanced: "black",
  expert: "black",
  freeride: "black",
  extreme: "black",
}
const MAJOR = new Set(["trunk", "primary", "secondary", "tertiary"])
const MINOR = new Set([
  "residential",
  "unclassified",
  "service",
  "living_street",
  "pedestrian",
])
const PATHS = new Set(["footway", "path", "track", "cycleway", "steps"])
const PLACES = new Set([
  "village",
  "suburb",
  "neighbourhood",
  "locality",
  "hamlet",
])

const liftName = (tags: Tags) => {
  const name = tags.name?.replace(/^[A-ZÅÄÖ]{1,2}\s?\d+\s*-\s*/, "").trim()
  return name || tags.ref || null
}

const r = Math.round

function build(elements: Element[]): AareMap {
  const water: string[] = []
  const forest: string[] = []
  const roads = { major: "", minor: "", path: "" }
  let rail = ""
  const pistes = { green: "", blue: "", red: "", black: "" }
  const lifts: AareLift[] = []
  let buildings = ""
  const places: AarePlace[] = []
  const labels: AareLabel[] = []
  const lakes: { name: string; rings: Pt[][] }[] = []

  // Piste ways can come both alone and inside relations: draw each once,
  // with the relation's difficulty when the way has none.
  const pisteWays = new Map<number, { pts: Pt[]; difficulty?: string }>()

  for (const e of elements) {
    const tags = e.tags ?? {}
    if (e.type === "node") {
      const p = project(e.lat ?? 0, e.lon ?? 0)
      if (!insideMap(p) || !tags.name) continue
      if (tags.natural === "peak")
        labels.push({
          text: tags.ele ? `${tags.name} ${r(Number(tags.ele))}` : tags.name,
          x: r(p[0]),
          y: r(p[1]),
          kind: "peak",
        })
      else if (PLACES.has(tags.place))
        labels.push({ text: tags.name, x: r(p[0]), y: r(p[1]), kind: "place" })
      else if (tags.railway === "station")
        labels.push({
          text: tags.name,
          x: r(p[0]),
          y: r(p[1]),
          kind: "station",
        })
      continue
    }

    if (e.type === "relation") {
      const members = (e.members ?? []).filter((m) => m.type === "way")
      if (tags.natural === "water") {
        const rings = assemble(members.map((m) => toPts(m.geometry)))
        const d = polygon(rings, 3, 50)
        if (d) water.push(d)
        if (tags.name)
          lakes.push({
            name: tags.name,
            rings: rings.map((x) => clipRing(simplify(x, 3))),
          })
      } else if (tags["piste:type"] === "downhill")
        for (const m of members) {
          const known = pisteWays.get(m.ref)
          if (known) known.difficulty ??= tags["piste:difficulty"]
          else
            pisteWays.set(m.ref, {
              pts: toPts(m.geometry),
              difficulty: tags["piste:difficulty"],
            })
        }
      continue
    }

    const pts = toPts(e.geometry)
    if (pts.length < 2) continue
    if (tags["piste:type"] === "downhill") {
      const known = pisteWays.get(e.id)
      pisteWays.set(e.id, {
        pts,
        difficulty: tags["piste:difficulty"] ?? known?.difficulty,
      })
    } else if (tags.aerialway && !tags.building) {
      if (tags.aerialway === "station" || tags.aerialway === "zip_line")
        continue
      const d = line(pts, 3)
      if (!d) continue
      const name = liftName(tags)
      lifts.push({ d, kind: tags.aerialway, name })
      if (
        name &&
        ["cable_car", "gondola", "chair_lift"].includes(tags.aerialway)
      ) {
        const mid = pts[Math.floor(pts.length / 2)]
        const at: Pt =
          pts.length === 2
            ? [(pts[0][0] + pts[1][0]) / 2, (pts[0][1] + pts[1][1]) / 2]
            : mid
        if (insideMap(at))
          labels.push({ text: name, x: r(at[0]), y: r(at[1]), kind: "lift" })
      }
    } else if (tags.highway) {
      const kind = MAJOR.has(tags.highway)
        ? "major"
        : MINOR.has(tags.highway)
          ? "minor"
          : PATHS.has(tags.highway)
            ? "path"
            : null
      if (kind) roads[kind] += line(pts, 3)
    } else if (tags.railway === "rail") rail += line(pts, 3)
    else if (tags.railway === "station") {
      const c = centroid(pts)
      if (insideMap(c) && tags.name)
        labels.push({
          text: tags.name,
          x: r(c[0]),
          y: r(c[1]),
          kind: "station",
        })
    } else if (tags.natural === "water") {
      const d = polygon([pts], 3, 50)
      if (d) water.push(d)
      if (tags.name)
        lakes.push({ name: tags.name, rings: [clipRing(simplify(pts, 3))] })
    } else if (tags.natural === "wood" || tags.landuse === "forest") {
      const d = polygon([pts], 4, 400)
      if (d) forest.push(d)
    } else if (tags.building) {
      const ring = simplify(pts, 1.5)
      const d = encode(ring, true)
      if (!d) continue
      buildings += d
      if (tags.name || tags["addr:street"]) {
        const c = centroid(
          same(pts[0], pts[pts.length - 1]) ? pts.slice(0, -1) : pts
        )
        places.push({
          name: tags.name ?? null,
          street: tags["addr:street"] ?? null,
          number: tags["addr:housenumber"] ?? null,
          d,
          x: r(c[0]),
          y: r(c[1]),
        })
      }
    }
  }

  for (const { pts, difficulty } of pisteWays.values()) {
    const color = PISTE_COLOR[difficulty ?? ""] ?? "blue"
    pistes[color] += line(pts, 3)
  }

  // Name the lakes big enough to see, where there's most room.
  for (const lake of lakes) {
    const rings = lake.rings.filter((x) => x.length > 2)
    const size = rings.reduce((s, x) => s + Math.abs(area(x)), 0)
    if (size < 20_000) continue
    const spot = labelSpot(rings)
    if (spot)
      labels.push({
        text: lake.name,
        x: r(spot[0]),
        y: r(spot[1]),
        kind: "lake",
      })
  }

  return {
    water,
    forest,
    roads,
    rail,
    pistes,
    lifts,
    buildings,
    places,
    labels,
  }
}

const map = build(await load())
writeFileSync(OUT, JSON.stringify(map))
console.log(
  `${OUT}: ${(statSync(OUT).size / 1024).toFixed(0)} KB, ${map.places.length} places, ${map.labels.length} labels`
)
