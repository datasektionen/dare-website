import { describe, expect, it } from "vitest"
import {
  changedRows,
  linkRows,
  type PlacementState,
  placedWrites,
  placementRows,
  placementWrites,
  readPlacements,
  readTab,
  sheetMoves,
  syncColumns,
} from "./sheet"

// Made-up people and apartments.
const houses = [
  { id: 1, name: "Fjällgården 101", code: "FG101" },
  { id: 2, name: "Fjällgården 102", code: "FG102" },
  { id: 3, name: "Sjöstugan 7", code: null },
]
const person = (
  id: number,
  name: string,
  houseId: number | null = null,
  bundle: number | null = null
) => ({ id, name, houseId, bundle })

const tab = (rows: string[][]) =>
  readTab({
    name: "Placeringar",
    values: [
      [
        "Skickat",
        "Boende",
        "Antal",
        "Person 1 (ansvarig)",
        "Person 2",
        "Person 3",
      ],
      ...rows,
    ],
  })

/** One sync: the sheet's moves, applied, then what to write back. */
function sync(
  rows: string[][],
  people: ReturnType<typeof person>[],
  state: PlacementState | null
) {
  const table = tab(rows)
  if (!table) throw new Error("no table")
  const read = placementRows(table)
  const sheet = readPlacements(read.rows, houses, people)
  const moves = sheetMoves(sheet, people, state)
  const after = people.map((p) =>
    moves.has(p.id) ? { ...p, houseId: moves.get(p.id) ?? null } : p
  )
  const plan = placementWrites({
    tab: "Placeringar",
    ...read,
    lastRow: table.lastRow,
    sheet,
    people: after,
    houses,
    state,
  })
  return { moves, after, ...plan, notes: [...sheet.notes, ...plan.notes] }
}

/** The sheet after the script applies the writes. */
function apply(
  rows: string[][],
  writes: { row: number; col: number; value: string }[]
) {
  const next = rows.map((r) => [...r])
  for (const w of writes) {
    const r = w.row - 2
    next[r] ??= ["", "", "", "", "", ""]
    next[r][w.col - 1] = w.value
  }
  return next
}

describe("reading the sheet", () => {
  it("finds the header under a title row and knows each tab", () => {
    const houses = readTab({
      name: "Blad1",
      values: [
        ["https://example.com/boende", "", ""],
        [
          "Skistar nummer",
          "Antal bäddar",
          "Boende namn",
          "Vart hittar man de?",
        ],
        ["FG101", "4 + 1", "Fjällgården 101", "https://skistar.example/fg-101"],
        ["", "", "", ""],
        [
          "FG102",
          "4",
          "Fjällgården 102",
          "Husets sida: https://skistar.example/fg",
        ],
      ],
    })
    expect(houses?.kind).toBe("houses")
    expect(houses?.rowNumbers).toEqual([3, 5])
    expect(tab([])?.kind).toBe("placements")
    expect(
      readTab({
        name: "Svar",
        values: [
          [
            "Timestamp",
            "Ditt namn (Your name)",
            "Person 1 (first and last name)",
          ],
        ],
      })?.kind
    ).toBe("responses")
    expect(
      readTab({ name: "Personer", values: [["Namn", "Årskurs", "Placerad?"]] })
        ?.kind
    ).toBe("people")
  })

  it("only uses fields that exist, and finds the column of links", () => {
    const table = readTab({
      name: "Blad1",
      values: [
        [
          "Skistar nummer",
          "Boende namn",
          "Vart hittar man de?",
          "Bastu?",
          "Bokning",
          "",
        ],
        [
          "FG101",
          "Fjällgården 101",
          "https://skistar.example/fg-101",
          "Ja",
          "Kim",
          "x",
        ],
      ],
    })
    if (!table) throw new Error("no table")
    const roles = syncColumns(table, ["Bastu"]).map((p) => p.role)
    expect(roles).toEqual(["code", "name", "url", "field", "info", "skip"])
    const people = readTab({
      name: "Personer",
      values: [
        ["Namn", "Årskurs", "Önskat?", "Placerad?"],
        ["Kim Andersson", "D-25", "Yes", "No"],
      ],
    })
    if (!people) throw new Error("no table")
    expect(syncColumns(people, []).map((p) => p.role)).toEqual([
      "name",
      "year",
      "skip",
      "skip",
    ])
  })

  it("passes on only new and changed rows", () => {
    const table = readTab({
      name: "Personer",
      values: [
        ["Namn", "Årskurs", "Placerad?"],
        ["Kim Andersson", "D-25", "No"],
        ["Robin Berg", "D-24", "No"],
      ],
    })
    if (!table) throw new Error("no table")
    const plans = syncColumns(table, [])
    const first = changedRows(table, plans, undefined)
    expect(first).toHaveLength(2)
    const seen = Object.fromEntries(first.map((r) => [r.key, r.print]))
    expect(changedRows(table, plans, seen)).toHaveLength(0)
    table.rows[0][2] = "Yes"
    expect(changedRows(table, plans, seen)).toHaveLength(0)
    table.rows[1][1] = "D-23"
    expect(changedRows(table, plans, seen).map((r) => r.number)).toEqual([3])
  })

  it("links form answers by time first, then by name", () => {
    const table = readTab({
      name: "Önskemål",
      values: [
        ["Timestamp", "Email address", "Ditt namn", "Person 1", "Person 2"],
        ["2026-11-26 21.16.05", "", "Kimmy A", "Robin Berg", ""],
        ["2026-11-27 09.00.00", "", "Robin Berg", "", ""],
        ["2026-11-27 10.00.00", "", "Alex Lundberg", "", ""],
        ["2026-11-27 11.00.00", "", "Sam Nyberg", "", ""],
      ],
    })
    if (!table) throw new Error("no table")
    expect(table.kind).toBe("responses")
    const plans = syncColumns(table, [])
    const rows = table.rows.map((row, i) => ({
      row,
      number: table.rowNumbers[i],
    }))
    const { links, notes } = linkRows(table, plans, rows, [
      // Linked by hand at the first import.
      {
        id: 1,
        name: "Kim Andersson",
        respondedAt: new Date("2026-11-26T20:16:05Z"),
      },
      { id: 2, name: "Robin Berg" },
      { id: 3, name: "Alex Lundbergh" },
      { id: 4, name: "Alex Lundbergs" },
    ])
    // Nobody near: an answer is left out, a people row is someone new.
    expect(links).toEqual([1, 2, "skip", "skip"])
    expect(notes.map((n) => [n.row, n.col])).toEqual([
      [4, 3],
      [5, 3],
    ])
    const roster = readTab({
      name: "Personer",
      values: [
        ["Namn", "Årskurs", "Placerad?"],
        ["Sam Nyberg", "D-25", "No"],
        ["Robin Bergh", "", "No"],
      ],
    })
    if (!roster) throw new Error("no table")
    const linked = linkRows(
      roster,
      syncColumns(roster, []),
      roster.rows.map((row, i) => ({ row, number: roster.rowNumbers[i] })),
      [{ id: 2, name: "Robin Berg" }]
    )
    expect(linked.links).toEqual(["new", 2])
  })

  it("keeps the Placerad? column to the board", () => {
    const table = readTab({
      name: "Personer",
      values: [
        ["Namn", "Årskurs", "Placerad?"],
        ["Kim Andersson", "D-25", "No"],
        ["Robin Berg", "D-24", "Ja"],
      ],
    })
    if (!table) throw new Error("no table")
    const writes = placedWrites(table, [
      person(1, "Kim Andersson", 1),
      person(2, "Robin Berg", null),
    ])
    expect(writes.map((w) => [w.row, w.value])).toEqual([
      [2, "Yes"],
      [3, "Nej"],
    ])
  })
})

describe("merging placements", () => {
  it("first sync: the sheet wins, the board's own placements are added", () => {
    const people = [
      person(1, "Kim Andersson", 2), // the board says 102, the sheet 101
      person(2, "Robin Berg"),
      person(3, "Alex Lund", 3), // only on the board
    ]
    const rows = [
      ["FALSE", "Fjällgården 101", "4", "Kim Andersson", "Robin Berg", ""],
      ["FALSE", "Sjöstugan 7", "2", "stab", "", ""],
    ]
    const r = sync(rows, people, null)
    expect([...r.moves]).toEqual([
      [1, 1],
      [2, 1],
    ])
    // Alex goes into the first empty cell; "stab" stays.
    expect(r.writes).toEqual([
      {
        tab: "Placeringar",
        row: 3,
        col: 5,
        value: "Alex Lund",
        expect: "",
      },
    ])
    expect(r.state.people["3"]).toEqual({ b: null, w: 3 })
  })

  it("writes board moves back and agrees once they show", () => {
    let rows = [
      ["FALSE", "Fjällgården 101", "4", "Kim Andersson", "", ""],
      ["FALSE", "Fjällgården 102", "4", "", "", ""],
    ]
    const first = sync(rows, [person(1, "Kim Andersson", 1)], null)
    expect(first.writes).toEqual([])
    // Someone drags Kim to 102 on the board.
    const moved = sync(rows, [person(1, "Kim Andersson", 2)], first.state)
    expect(moved.moves.size).toBe(0)
    expect(moved.writes.map((w) => [w.row, w.col, w.value])).toEqual([
      [2, 4, ""],
      [3, 4, "Kim Andersson"],
    ])
    // The script didn't get to write: sent again, never moved back.
    const again = sync(rows, [person(1, "Kim Andersson", 2)], moved.state)
    expect(again.moves.size).toBe(0)
    expect(again.writes).toHaveLength(2)
    rows = apply(rows, again.writes)
    const landed = sync(rows, [person(1, "Kim Andersson", 2)], again.state)
    expect(landed.moves.size).toBe(0)
    expect(landed.writes).toEqual([])
    expect(landed.state.people["1"]).toEqual({ b: 2 })
  })

  it("a later change in the sheet wins, also over a pending board move", () => {
    const rows = [
      ["FALSE", "Fjällgården 101", "4", "Kim Andersson", "", ""],
      ["FALSE", "Fjällgården 102", "4", "", "", ""],
      ["FALSE", "Sjöstugan 7", "2", "", "", ""],
    ]
    const first = sync(rows, [person(1, "Kim Andersson", 1)], null)
    const pending = sync(rows, [person(1, "Kim Andersson", 2)], first.state)
    // Meanwhile someone writes Kim into Sjöstugan in the sheet.
    const edited = [
      rows[0].map((v, i) => (i === 3 ? "" : v)),
      rows[1],
      ["FALSE", "Sjöstugan 7", "2", "Kim Andersson", "", ""],
    ]
    const r = sync(edited, [person(1, "Kim Andersson", 2)], pending.state)
    expect([...r.moves]).toEqual([[1, 3]])
    expect(r.writes).toEqual([])
  })

  it("taking a name out of the sheet takes them out on the board", () => {
    const rows = [["FALSE", "Fjällgården 101", "4", "Kim Andersson", "", ""]]
    const first = sync(rows, [person(1, "Kim Andersson", 1)], null)
    const r = sync(
      [["FALSE", "Fjällgården 101", "4", "", "", ""]],
      [person(1, "Kim Andersson", 1)],
      first.state
    )
    expect([...r.moves]).toEqual([[1, null]])
  })

  it("brings linked people along and adds a row for a house the tab lacks", () => {
    const people = [
      person(1, "Kim Andersson", null, 1),
      person(2, "Robin Berg", null, 1),
    ]
    const r = sync(
      [["FALSE", "Fjällgården 101", "4", "Kim Andersson", "", ""]],
      people,
      null
    )
    expect([...r.moves]).toEqual([
      [1, 1],
      [2, 1],
    ])
    expect(r.writes.map((w) => [w.row, w.col, w.value])).toEqual([
      [2, 5, "Robin Berg"],
    ])
    const elsewhere = sync(
      [["FALSE", "Fjällgården 101", "4", "", "", ""]],
      [person(3, "Alex Lund", 3)],
      null
    )
    expect(elsewhere.writes.map((w) => [w.row, w.col, w.value])).toEqual([
      [3, 2, "Sjöstugan 7"],
      [3, 4, "Alex Lund"],
    ])
    // Unticked checkboxes further down don't push the new row down.
    const boxes = sync(
      [
        ["FALSE", "Fjällgården 101", "4", "", "", ""],
        ["FALSE", "", "", "", "", ""],
        ["FALSE"],
      ],
      [person(3, "Alex Lund", 3)],
      null
    )
    expect(boxes.writes.map((w) => [w.row, w.col, w.value])).toEqual([
      [3, 2, "Sjöstugan 7"],
      [3, 4, "Alex Lund"],
    ])
  })

  it("leaves people in rows for unknown houses alone, with notes", () => {
    const r = sync(
      [
        ["FALSE", "Toppstugan 9", "4", "Kim Andersson", "", ""],
        [
          "FALSE",
          "Fjällgården 101",
          "4",
          "Kim Andersen",
          "Kim Anderson",
          "Robn Berg",
        ],
      ],
      [person(1, "Kim Andersson", 2), person(2, "Robin Berg")],
      null
    )
    expect(r.moves.get(1)).toBeUndefined()
    expect(r.moves.get(2)).toBe(1)
    expect(r.notes.map((n) => n.note)).toContain(
      "Tavlan har inget boende som heter så."
    )
  })

  it("knows nicknames and names linked by hand, and lists the rest", () => {
    const table = tab([
      ["FALSE", "Fjällgården 101", "4", "Bert", "Kungen", "stab"],
      ["FALSE", "Fjällgården 102", "4", "Robn Berg", "Sam Nyberg", "?"],
    ])
    if (!table) throw new Error("no table")
    const people = [
      person(1, "Bertil “Bert” Ekström"),
      person(2, "Kim Andersson"),
      person(3, "Robin Berg"),
      person(4, "Alex Lund"),
    ]
    const aliases = {
      kungen: { id: 2, name: "Kungen" },
      stab: { id: 0, name: "stab" },
    }
    const sheet = readPlacements(
      placementRows(table).rows,
      houses,
      people,
      aliases
    )
    expect([...sheet.placed].map(([id, at]) => [id, at.houseId])).toEqual([
      [1, 1],
      [2, 1],
      [3, 2],
    ])
    // "stab" is set aside and "?" is staben's own: neither is listed.
    expect(sheet.unknown).toEqual([
      { tab: "Placeringar", row: 3, col: 5, name: "Sam Nyberg", hint: null },
    ])
    expect(sheet.notes.map((n) => [n.row, n.col])).toEqual([[3, 5]])
  })
})

describe("two people with the same name", () => {
  // Made up: a participant and someone in staben, both Kim Berg.
  const kims = [
    { ...person(1, "Kim Berg"), year: "D-26", tags: [] },
    { ...person(2, "Kim Berg"), year: null, tags: ["staben"] },
    { ...person(3, "Robin Ek"), year: "D-25", tags: [] },
  ]

  it("tells them apart by the year in the row, or a year or tag in the cell", () => {
    const roster = readTab({
      name: "Personer",
      values: [
        ["Namn", "Årskurs", "Placerad?"],
        ["Kim Berg", "D-26", "No"],
      ],
    })
    if (!roster) throw new Error("no table")
    const { links } = linkRows(
      roster,
      syncColumns(roster, []),
      roster.rows.map((row, i) => ({ row, number: roster.rowNumbers[i] })),
      kims
    )
    expect(links).toEqual([1])

    const table = tab([
      ["FALSE", "Fjällgården 101", "4", "Kim Berg (stab)", "Kim Berg D-26", ""],
      ["FALSE", "Fjällgården 102", "4", "Kim Berg", "", ""],
    ])
    if (!table) throw new Error("no table")
    const sheet = readPlacements(placementRows(table).rows, houses, kims)
    expect([...sheet.placed.keys()]).toEqual([2, 1])
    // Just the name: no guessing, a note instead.
    expect(sheet.unknown.map((u) => u.name)).toEqual(["Kim Berg"])
  })

  it("writes them so the next sync reads them back, once", () => {
    const people = [
      { ...kims[0], houseId: 3 },
      { ...kims[1], houseId: 3 },
      { ...kims[2], houseId: 1 },
    ]
    const rows = [["FALSE", "Fjällgården 101", "4", "Robin Ek", "", ""]]
    const run = (sheetRows: string[][], state: PlacementState | null) => {
      const table = tab(sheetRows)
      if (!table) throw new Error("no table")
      const read = placementRows(table)
      const sheet = readPlacements(read.rows, houses, people)
      return placementWrites({
        tab: "Placeringar",
        ...read,
        lastRow: table.lastRow,
        sheet,
        people,
        houses,
        state,
      })
    }
    const first = run(rows, null)
    expect(first.writes.map((w) => w.value)).toEqual([
      "Sjöstugan 7",
      "Kim Berg (D-26)",
      "Kim Berg (staben)",
    ])
    const second = run(apply(rows, first.writes), first.state)
    expect(second.writes).toEqual([])

    // Nothing tells them apart: a note, and nothing written.
    const twins = [
      { ...person(1, "Kim Berg", 3), year: null, tags: [] },
      { ...person(2, "Kim Berg"), year: null, tags: [] },
    ]
    const table = tab(rows)
    if (!table) throw new Error("no table")
    const read = placementRows(table)
    const plan = placementWrites({
      tab: "Placeringar",
      ...read,
      lastRow: table.lastRow,
      sheet: readPlacements(read.rows, houses, twins),
      people: twins,
      houses,
      state: null,
    })
    expect(plan.writes.map((w) => w.value)).toEqual(["Sjöstugan 7"])
    expect(plan.notes.map((n) => n.note)).toEqual([
      "Kim Berg bor här på tavlan, men fler heter så. Skriv in rätt person för hand.",
    ])
  })
})
