import type { CSSProperties } from "react"
import { shortYear } from "@/lib/housing/names"
import type { House, MarkerColor } from "@/lib/housing/types"

/* Colours and small helpers shared by the board's pieces. */

export const MARKER: Record<MarkerColor, string> = {
  blue: "#1f6feb",
  green: "#1f9d55",
  red: "#d93b3b",
  black: "#13213a",
  wood: "#8b5a33",
  violet: "#7c4dcc",
  teal: "#0f8b8d",
  amber: "#b7700a",
}

export const MARKER_NAMES: Record<MarkerColor, string> = {
  blue: "Blå",
  green: "Grön",
  red: "Röd",
  black: "Svart",
  wood: "Trä",
  violet: "Lila",
  teal: "Turkos",
  amber: "Bärnsten",
}

/** A `--c` custom property for tinting an element in a marker colour. */
export const tint = (color: MarkerColor | string): CSSProperties =>
  ({
    "--c": color in MARKER ? MARKER[color as MarkerColor] : color,
  }) as CSSProperties

const YEAR_COLORS: Record<string, MarkerColor> = {
  "D-22": "wood",
  "D-23": "black",
  "D-24": "red",
  "D-25": "blue",
  "D-26": "green",
  INT: "violet",
  Äldre: "teal",
}

export function yearColor(year: string): MarkerColor {
  return YEAR_COLORS[shortYear(year)] ?? "black"
}

/** Tags get the colours that don't mean anything else (not green, blue, red). */
const TAG_COLORS: MarkerColor[] = ["violet", "teal", "amber", "wood", "black"]
const tagPalettes = new WeakMap<object, Map<string, MarkerColor>>()

function hashOf(text: string) {
  let hash = 0
  for (const c of text.toLowerCase()) hash = (hash * 31 + c.charCodeAt(0)) >>> 0
  return hash
}

/**
 * A tag's colour. Given every tag on the board, tags share a colour only
 * once all five are taken; each keeps its own colour unless it collides.
 */
export function tagColor(
  tag: string,
  all?: readonly (readonly [string, number])[]
): MarkerColor {
  const own = TAG_COLORS[hashOf(tag) % TAG_COLORS.length]
  if (!all) return own
  let palette = tagPalettes.get(all)
  if (!palette) {
    palette = new Map()
    const used = new Map<MarkerColor, number>()
    const names = all
      .map(([name]) => name)
      .sort((a, b) => a.localeCompare(b, "sv"))
    for (const name of names) {
      const start = hashOf(name) % TAG_COLORS.length
      let best = TAG_COLORS[start]
      for (let i = 1; i < TAG_COLORS.length; i++) {
        const color = TAG_COLORS[(start + i) % TAG_COLORS.length]
        if ((used.get(color) ?? 0) < (used.get(best) ?? 0)) best = color
      }
      palette.set(name, best)
      used.set(best, (used.get(best) ?? 0) + 1)
    }
    tagPalettes.set(all, palette)
  }
  return palette.get(tag) ?? own
}

/** Soft backgrounds for faces without a picture, picked by name. */
const FACE_TINTS = [
  "#dbe7f5",
  "#dcefe3",
  "#f1e4d6",
  "#e4e9f0",
  "#ece3f6",
  "#d8eeee",
]
export function faceTint(seed: string) {
  let hash = 0
  for (const c of seed) hash = (hash * 31 + c.charCodeAt(0)) >>> 0
  return FACE_TINTS[hash % FACE_TINTS.length]
}

/** SkiStar photo by id; `size` 22 ≈ 360 px wide, 24 ≈ 768, 28 ≈ 1280. */
export function skistarImage(id: number, size: 20 | 22 | 24 | 26 | 28 = 24) {
  return `https://media.skistar.com/sv/boka-online/accommodation/Image/Get?imageId=${id}&keepRatio=false&ImageSize=${size}`
}

export const plural = (n: number, one: string, many: string) =>
  `${n} ${n === 1 ? one : many}`

/** Sheets over the board leave it visible, so others' moves stay in view. */
export const SEE_THROUGH =
  "bg-[rgb(19_33_58/6%)] supports-backdrop-filter:backdrop-blur-none"

/** A map link: the booking's own, or one from SkiStar's position or the address. */
export function mapLink(house: House) {
  if (house.facts.mapUrl) return house.facts.mapUrl
  const sk = house.skistar
  if (sk?.lat && sk.lon)
    return `https://www.google.com/maps/search/?api=1&query=${sk.lat},${sk.lon}`
  if (house.address)
    return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${house.address}, Åre`)}`
  return null
}
