import type { House } from "@/lib/housing/types"

/*
 * How the houses are drawn: grouped into buildings, and the apartments of a
 * building into floors. Apartments with three-digit numbers (306, 419, 762)
 * sit on the floor their first digit says; others fill a grid.
 */

export type Building = {
  key: string
  name: string
  /** Floors, top first. */
  floors: { level: number | null; houses: House[] }[]
  /** Floors are real floors (with numbers), not just rows. */
  numbered: boolean
  houses: House[]
}

const NUMBER = /(\d+)\s*$/

/** The apartment's number ("306", "04"), or its name when it has none. */
export function unitNumber(house: House) {
  const fromName = house.name.match(NUMBER)?.[1]
  if (fromName) return fromName
  return house.name
}

function floorOf(house: House): number | null {
  const n = unitNumber(house)
  return /^\d{3}$/.test(n) ? Number(n[0]) : null
}

const byNumber = (a: House, b: House) =>
  unitNumber(a).localeCompare(unitNumber(b), "sv", { numeric: true })

export function buildingsOf(houses: House[]): Building[] {
  const groups = new Map<string, House[]>()
  for (const house of houses) {
    const name = house.building?.trim() || "Övriga"
    const list = groups.get(name) ?? []
    list.push(house)
    groups.set(name, list)
  }
  const buildings: Building[] = []
  for (const [name, list] of groups) {
    list.sort(byNumber)
    const levels = list.map(floorOf)
    const numbered = list.length > 2 && levels.every((l) => l !== null)
    let floors: Building["floors"]
    if (numbered) {
      const byLevel = new Map<number, House[]>()
      list.forEach((house, i) => {
        const level = levels[i] as number
        byLevel.set(level, [...(byLevel.get(level) ?? []), house])
      })
      floors = [...byLevel.entries()]
        .sort(([a], [b]) => b - a)
        .map(([level, houses]) => ({ level, houses }))
    } else {
      const n = list.length
      const cols = n <= 2 ? 1 : n <= 4 ? 2 : n <= 9 ? 3 : 4
      floors = []
      for (let i = 0; i < n; i += cols)
        floors.push({ level: null, houses: list.slice(i, i + cols) })
      // The first apartments live on the ground floor.
      floors.reverse()
    }
    buildings.push({ key: name, name, floors, numbered, houses: list })
  }
  // The biggest building first, "Övriga" last.
  return buildings.sort(
    (a, b) =>
      Number(a.name === "Övriga") - Number(b.name === "Övriga") ||
      b.houses.length - a.houses.length ||
      a.name.localeCompare(b.name, "sv")
  )
}

/** Wall colours, picked per building so the street looks lived in. */
const WALLS = [
  { wall: "#8b5a33", sill: "#6b4424" },
  { wall: "#b3c4d6", sill: "#93a8bf" },
  { wall: "#6b4424", sill: "#4e2f15" },
  { wall: "#c9a27a", sill: "#a7805a" },
  { wall: "#7f95ab", sill: "#63788e" },
  { wall: "#a5694a", sill: "#84503a" },
]

export function wallOf(index: number) {
  return WALLS[index % WALLS.length]
}
