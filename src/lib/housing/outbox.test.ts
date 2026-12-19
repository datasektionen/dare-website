import { describe, expect, it } from "vitest"
import { errorText, isNetworkError } from "./net"
import { backoff, type PendingMove, withPending } from "./outbox"
import type { Board, House, Person } from "./types"

const house = (id: number): House => ({
  id,
  code: null,
  name: `Stuga ${id}`,
  building: null,
  beds: 4,
  extraBeds: 0,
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

const board: Board = {
  version: 3,
  houses: [house(1), house(2)],
  people: [person(1), person(2, 1), person(3)],
  wishes: [],
  fields: [],
  reviews: [],
}

const pending = (
  key: string,
  ids: number[],
  to: number | null
): PendingMove => ({
  key,
  ids,
  to,
  from: {},
  sending: false,
  tries: 0,
  at: 0,
})

describe("withPending", () => {
  it("shows unsent moves in order on top of the server's board", () => {
    const shown = withPending(board, [
      pending("a", [1, 3], 2),
      pending("b", [3], 1),
    ])
    expect(shown.people.map((p) => p.houseId)).toEqual([2, 1, 1])
    expect(board.people.map((p) => p.houseId)).toEqual([null, 1, null])
  })

  it("leaves out a move into a house that's gone", () => {
    const shown = withPending(board, [pending("a", [1], 9)])
    expect(shown.people[0].houseId).toBeNull()
  })
})

describe("backoff", () => {
  it("doubles up to 15 s", () => {
    expect([0, 1, 2, 5].map(backoff)).toEqual([1000, 2000, 4000, 15_000])
  })
})

describe("network errors", () => {
  it("tells no answer apart from a refusal", () => {
    expect(isNetworkError(new TypeError("Failed to fetch"))).toBe(true)
    expect(isNetworkError(new TypeError("Load failed"))).toBe(true)
    expect(isNetworkError(new Error("<html><body>502 Bad Gateway"))).toBe(true)
    const timeout = new Error("timed out")
    timeout.name = "TimeoutError"
    expect(isNetworkError(timeout)).toBe(true)
    expect(isNetworkError(new Error("Boendet finns inte längre."))).toBe(false)
    expect(isNetworkError(new TypeError("x is undefined"))).toBe(false)
  })

  it("never shows HTML or JSON in a toast", () => {
    expect(errorText(new Error("Boendet finns inte längre."))).toBe(
      "Boendet finns inte längre."
    )
    expect(errorText(new TypeError("Failed to fetch"))).toMatch(/Ingen kontakt/)
    expect(errorText(new Error('[{"code":"too_big"}]'), "Nej")).toBe("Nej")
  })
})
