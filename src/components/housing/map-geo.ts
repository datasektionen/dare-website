/*
 * The map's coordinates: metres east (x) and south (y) of the top-left
 * corner of the area around Åre the map shows. A flat local projection;
 * over a few kilometres the earth's curve doesn't matter.
 * `scripts/aare-map.ts` draws the map data with the same projection.
 */

export const ORIGIN = { lat: 63.44, lon: 13.02 } as const
const SOUTH = 63.386
const EAST = 13.14
const REF_LAT = 63.41
const PER_LON = Math.cos((REF_LAT * Math.PI) / 180) * 111_320
const PER_LAT = 110_540

/** The area the map covers, in metres. */
export const EXTENT = {
  width: Math.round((EAST - ORIGIN.lon) * PER_LON),
  height: Math.round((ORIGIN.lat - SOUTH) * PER_LAT),
} as const

export type Point = readonly [x: number, y: number]

export function project(lat: number, lon: number): [x: number, y: number] {
  return [(lon - ORIGIN.lon) * PER_LON, (ORIGIN.lat - lat) * PER_LAT]
}

export function unproject(x: number, y: number): [lat: number, lon: number] {
  return [ORIGIN.lat - y / PER_LAT, ORIGIN.lon + x / PER_LON]
}

/** Straight-line distance between two map points, in metres. */
export function metres(a: Point, b: Point) {
  return Math.hypot(a[0] - b[0], a[1] - b[1])
}

export type AareLabel = {
  text: string
  x: number
  y: number
  kind: "peak" | "place" | "station" | "lake" | "lift"
}

/** A building with a name or an address, to find ours by. */
export type AarePlace = {
  name: string | null
  street: string | null
  number: string | null
  /** Footprint, SVG path data. */
  d: string
  /** Centroid. */
  x: number
  y: number
}

export type AareLift = {
  d: string
  /** OSM `aerialway`: cable_car, gondola, chair_lift, t-bar, platter… */
  kind: string
  /** Without the lift number ("Kabinbanan", not "Å29 - Kabinbanan"). */
  name: string | null
}

/**
 * Everything is SVG path data in map metres, with integer, relative
 * coordinates. Water paths may hold several rings (islands): fill them
 * with `fill-rule="evenodd"`. Water and forest are cut at the map's edge,
 * so don't stroke them (the cut would show).
 */
export type AareMap = {
  water: string[]
  forest: string[]
  roads: { major: string; minor: string; path: string }
  rail: string
  pistes: { green: string; blue: string; red: string; black: string }
  lifts: AareLift[]
  buildings: string
  places: AarePlace[]
  labels: AareLabel[]
}
