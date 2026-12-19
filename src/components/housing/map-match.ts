import { normalizeKey } from "@/lib/housing/names"
import type { House } from "@/lib/housing/types"
import { type AarePlace, metres, type Point, project } from "./map-geo"

/*
 * Where each house is on the map: the building it's in, found by address or
 * by the building's name among the named buildings on OpenStreetMap, else
 * SkiStar's pin for it.
 */

export type Spot = {
  key: string
  name: string
  /** The footprint to draw, when the building is on the map. */
  place: AarePlace | null
  x: number
  y: number
  houses: House[]
}

const STREET = /^(.*?\D)\s*(\d+)/

/** "Årevägen 120:3" → street "årevägen", number "120". */
function addressOf(text: string | null | undefined) {
  const m = text?.trim().match(STREET)
  return m ? { street: normalizeKey(m[1]), number: m[2] } : null
}

function byAddress(house: House, places: AarePlace[]) {
  const a = addressOf(house.address)
  if (!a) return null
  return (
    places.find(
      (p) =>
        p.street &&
        normalizeKey(p.street) === a.street &&
        p.number?.match(/^\d+/)?.[0] === a.number
    ) ??
    // Some buildings are only named after their address ("Årevägen 120").
    places.find((p) => {
      const named = addressOf(p.name)
      return named?.street === a.street && named.number === a.number
    }) ??
    null
  )
}

function byName(house: House, places: AarePlace[]) {
  const building = normalizeKey(house.building ?? "")
  if (building.length < 4) return null
  let best: { place: AarePlace; score: number } | null = null
  for (const place of places) {
    const name = normalizeKey(place.name ?? "")
    if (name.length < 4) continue
    // The same name beats a longer one ("BRF Twintip" for "TwinTip"), which
    // beats a shorter one ("Dähliehuset" for "Dähliehuset Åre Torg").
    const score =
      name === building
        ? 3
        : name.includes(building)
          ? 2
          : building.includes(name)
            ? 1
            : 0
    if (score && (!best || score > best.score)) best = { place, score }
  }
  return best?.place ?? null
}

function nearest(point: Point, places: AarePlace[], within: number) {
  let best: AarePlace | null = null
  let distance = within
  for (const place of places) {
    const d = metres(point, [place.x, place.y])
    if (d < distance) {
      best = place
      distance = d
    }
  }
  return best
}

export function spotsOf(houses: House[], places: AarePlace[]) {
  const spots = new Map<string, Spot>()
  const lost: House[] = []
  for (const house of houses) {
    const sk = house.skistar
    const pin = sk?.lat && sk.lon ? project(sk.lat, sk.lon) : null
    const place =
      byAddress(house, places) ??
      byName(house, places) ??
      (pin ? nearest(pin, places, 25) : null)
    if (!place && !pin) {
      lost.push(house)
      continue
    }
    const key = place
      ? `place:${place.x},${place.y}`
      : `pin:${house.building ?? house.name}`
    const spot = spots.get(key) ?? {
      key,
      name: place?.name ?? house.building ?? house.name,
      place,
      x: place?.x ?? pin?.[0] ?? 0,
      y: place?.y ?? pin?.[1] ?? 0,
      houses: [],
    }
    spot.houses.push(house)
    spots.set(key, spot)
  }
  // Our name for it ("TwinTip", not "BRF Twintip"), unless the name covers
  // several buildings on the map ("Årevägen").
  const spotsPerName = new Map<string, number>()
  for (const spot of spots.values())
    for (const name of new Set(spot.houses.map((h) => h.building)))
      if (name) spotsPerName.set(name, (spotsPerName.get(name) ?? 0) + 1)
  for (const spot of spots.values()) {
    const names = new Set(spot.houses.map((h) => h.building))
    const [only] = names
    if (names.size === 1 && only && spotsPerName.get(only) === 1)
      spot.name = only
    else if (!spot.place?.name && spot.houses.length === 1)
      spot.name = spot.houses[0].name
  }
  return { spots: [...spots.values()], lost }
}

/** A named building on the map, for landmarks (Kabinbanan, the station). */
export function landmark(places: AarePlace[], pattern: RegExp) {
  return places.find((p) => p.name && pattern.test(p.name)) ?? null
}
