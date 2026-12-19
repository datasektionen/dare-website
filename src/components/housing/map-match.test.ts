import { describe, expect, it } from "vitest"
import type { House } from "@/lib/housing/types"
import type { AarePlace } from "./map-geo"
import { spotsOf } from "./map-match"

const place = (
  name: string | null,
  x: number,
  street: string | null = null,
  number: string | null = null
): AarePlace => ({ name, street, number, d: "", x, y: 100 })

const house = (
  id: number,
  building: string,
  address: string | null = null
): House =>
  ({
    id,
    name: `${building} ${id}`,
    building,
    address,
    skistar: null,
  }) as unknown as House

const places = [
  place("Dähliehuset", 10),
  place("Dähliehuset Åre Torg", 20, "Årevägen", "109"),
  place("BRF Twintip", 30, "Årevägen", "122"),
  place("Årevägen 120", 40),
  place(null, 50, "Årevägen", "128"),
]

describe("spotsOf", () => {
  it("finds buildings by address, then by name", () => {
    const { spots, lost } = spotsOf(
      [
        house(1, "Dähliehuset Åre Torg", "Årevägen 109"),
        house(2, "Dähliehuset Åre Torg"),
        house(3, "TwinTip"),
        house(4, "Årevägen", "Årevägen 120:3"),
        house(5, "Årevägen", "Årevägen 128C"),
        house(6, "Fjällstugan"),
      ],
      places
    )
    const where = Object.fromEntries(
      spots.flatMap((s) => s.houses.map((h) => [h.id, s.x]))
    )
    expect(where).toEqual({ 1: 20, 2: 20, 3: 30, 4: 40, 5: 50 })
    expect(lost.map((h) => h.id)).toEqual([6])
  })

  it("names spots the way staben does, unless that's ambiguous", () => {
    const { spots } = spotsOf(
      [
        house(3, "TwinTip"),
        house(4, "Årevägen", "Årevägen 120:3"),
        house(5, "Årevägen", "Årevägen 128C"),
      ],
      places
    )
    expect(spots.map((s) => s.name)).toEqual([
      "TwinTip",
      "Årevägen 120",
      "Årevägen 5",
    ])
  })
})
