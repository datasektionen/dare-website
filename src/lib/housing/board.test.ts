import { describe, expect, it } from "vitest"
import {
  applyPatch,
  derive,
  friendGroup,
  gangs,
  movePeopleLocally,
  mutualGroups,
  withBundles,
} from "./board"
import type { Board, House, Person, Wish } from "./types"

const house = (id: number, beds: number, extraBeds = 0): House => ({
  id,
  code: null,
  name: `Stuga ${id}`,
  building: null,
  beds,
  extraBeds,
  url: null,
  address: null,
  details: "",
  facts: {},
  documents: [],
  notes: "",
  fields: {},
  skistar: null,
  skistarStatus: "none",
})

const person = (id: number, houseId: number | null = null): Person => ({
  id,
  name: `Person ${id}`,
  year: "D-24",
  houseId,
  kthid: null,
  kthidStatus: null,
  kthidCandidates: [],
  wishText: "",
  respondedAt: null,
  notes: "",
  fields: {},
  tags: [],
  bundle: null,
  placedBy: null,
})

let wishId = 0
const wish = (personId: number, targetId: number | null, raw = ""): Wish => ({
  id: ++wishId,
  personId,
  raw,
  targetId,
  status: targetId ? "auto" : "open",
  position: 0,
})

const board: Board = {
  version: 5,
  houses: [house(1, 2, 1), house(2, 4)],
  people: [person(1, 1), person(2, 1), person(3, 1), person(4, 1), person(5)],
  wishes: [
    wish(1, 2),
    wish(2, 1),
    wish(3, 5),
    wish(5, 3),
    wish(5, null, "Staben"),
  ],
  fields: [],
  reviews: [],
}

describe("derive", () => {
  const d = derive(board)

  it("counts beds, extra beds and overflow", () => {
    expect(d.house.get(1)).toMatchObject({
      usedBeds: 2,
      usedExtra: 1,
      over: 1,
      free: 0,
    })
    expect(d.house.get(2)).toMatchObject({ usedBeds: 0, free: 4 })
  })

  it("knows whose wishes are met", () => {
    expect(d.person.get(1)).toMatchObject({ met: 1, state: "all", mutual: [2] })
    expect(d.person.get(3)).toMatchObject({ met: 0, state: "nothing" })
    expect(d.person.get(4)).toMatchObject({ state: "none" })
    expect(d.person.get(5)).toMatchObject({ open: 1, wantedBy: [3] })
    expect(d.house.get(1)).toMatchObject({ met: 2, wished: 3 })
  })

  it("lists the unplaced", () => {
    expect(d.unplaced.map((p) => p.id)).toEqual([5])
  })

  it("finds friend groups through wishes either way", () => {
    expect(friendGroup(5, d, new Set([1, 2, 3, 4, 5])).sort()).toEqual([3, 5])
    expect(friendGroup(5, d, new Set([5]))).toEqual([5])
  })
})

describe("applyPatch", () => {
  it("updates, adds and removes", () => {
    const next = applyPatch(board, {
      version: 6,
      by: { kthid: "x", name: "X" },
      kind: "test",
      summary: "",
      upsert: { people: [person(5, 2), person(6)] },
      remove: { people: [4], houses: [1] },
    })
    expect(next.version).toBe(6)
    expect(next.people.map((p) => [p.id, p.houseId])).toEqual([
      [1, 1],
      [2, 1],
      [3, 1],
      [5, 2],
      [6, null],
    ])
    expect(next.houses.map((h) => h.id)).toEqual([2])
  })

  it("drops wishes of removed people", () => {
    const next = applyPatch(board, {
      version: 6,
      by: { kthid: "x", name: "X" },
      kind: "test",
      summary: "",
      remove: { people: [5] },
    })
    expect(next.wishes.some((w) => w.personId === 5)).toBe(false)
  })

  it("moves people locally", () => {
    const next = movePeopleLocally(board, [5], 2)
    expect(next.people.find((p) => p.id === 5)?.houseId).toBe(2)
  })
})

describe("gangs", () => {
  const people = [1, 2, 3, 4, 5].map((id) => person(id))
  it("keeps mutual pairs together and caps the size", () => {
    const chain: Board = {
      version: 1,
      houses: [],
      people,
      fields: [],
      reviews: [],
      wishes: [wish(1, 2), wish(2, 1), wish(2, 3), wish(3, 4), wish(4, 5)],
    }
    const groups = gangs([1, 2, 3, 4, 5], derive(chain), 3)
    const of = (id: number) => groups.find((g) => g.includes(id))
    expect(of(1)).toContain(2)
    expect(groups.every((g) => g.length <= 3)).toBe(true)
    expect(groups.flat().sort()).toEqual([1, 2, 3, 4, 5])
  })

  it("never splits people linked to live together", () => {
    const linked: Board = {
      version: 1,
      houses: [],
      people: people.map((p) =>
        p.id === 3 || p.id === 5 ? { ...p, bundle: 3 } : p
      ),
      fields: [],
      reviews: [],
      wishes: [wish(1, 2), wish(2, 1)],
    }
    const derived = derive(linked)
    expect(withBundles([5], derived).sort()).toEqual([3, 5])
    const groups = gangs([1, 2, 3, 4, 5], derived, 2)
    expect(groups.find((g) => g.includes(5))?.sort()).toEqual([3, 5])
  })
})

describe("mutualGroups", () => {
  const people = [1, 2, 3, 4, 5].map((id) => person(id))
  const mutual = (bundled: boolean): Board => ({
    version: 1,
    houses: [],
    people: people.map((p) => (bundled && p.id <= 2 ? { ...p, bundle: 1 } : p)),
    fields: [],
    reviews: [],
    wishes: [wish(1, 2), wish(2, 1), wish(3, 4)],
  })

  it("suggests people who chose each other", () => {
    expect(mutualGroups(derive(mutual(false)), 8)).toEqual([[1, 2]])
  })

  it("skips those already linked", () => {
    expect(mutualGroups(derive(mutual(true)), 8)).toEqual([])
  })
})

describe("reviews", () => {
  it("averages the stars and keeps the newest first", () => {
    const review = (id: number, rating: number | null) => ({
      id,
      houseId: 2,
      kthid: `k${id}`,
      name: `Kim ${id}`,
      rating,
      text: "",
      updatedAt: "2027-01-01T00:00:00Z",
    })
    const info = derive({
      ...board,
      reviews: [review(1, 5), review(2, 2), review(3, null)],
    }).house.get(2)
    expect(info?.rating).toBe(3.5)
    expect(info?.reviews.map((r) => r.id)).toEqual([3, 2, 1])
  })

  it("drops a removed house's reviews", () => {
    const next = applyPatch(
      { ...board, reviews: [{ ...reviewOf(1), houseId: 1 }] },
      {
        version: 9,
        by: { kthid: "a", name: "A" },
        kind: "x",
        summary: "",
        remove: { houses: [1] },
      }
    )
    expect(next.reviews).toEqual([])
  })
})

function reviewOf(id: number) {
  return {
    id,
    houseId: 1,
    kthid: "k",
    name: "Kim",
    rating: 4,
    text: "Fin utsikt",
    updatedAt: "2027-01-01T00:00:00Z",
  }
}
