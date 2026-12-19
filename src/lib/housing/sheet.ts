import { linkName, normalizeKey, normalizeName, shortYear } from "./names"
import {
  type ColumnPlan,
  detectKind,
  guessColumns,
  type ImportKind,
  parseTime,
  type Table,
} from "./table"

/*
 * The live link with staben's Google Sheet, without the database: reading
 * the tabs, which rows changed, and how placements are merged. The sheet
 * wins: a placement written there is applied to the board, even over a
 * different one on the board. Placements only on the board are added to the
 * sheet, and moves made on the board since the last sync are written back.
 * Nothing in the sheet is removed except names the board itself moved away.
 */

/** A tab as the sheet's script sends it: what each cell shows. */
export type SheetTab = { name: string; values: string[][] }

export type SheetKind = ImportKind | "placements"

/** A tab read as a table, with each row's number in the sheet (from 1). */
export type SheetTable = Table & {
  tab: string
  kind: SheetKind
  rowNumbers: number[]
  /** The last row with anything in it (unticked checkboxes aside). */
  lastRow: number
}

/** A cell in the sheet, numbered from 1 like the sheet does. */
export type Cell = { tab: string; row: number; col: number; value: string }

/** A cell to change, if it still shows `expect` when the script gets there. */
export type SheetWrite = {
  tab: string
  row: number
  col: number
  value: string
  expect: string
}

/** A note on a cell, for names the board couldn't place. */
export type SheetNote = { tab: string; row: number; col: number; note: string }

const filled = (row: string[]) => row.filter((c) => c.trim()).length
// An unticked checkbox fills a cell but not a row.
const used = (row: string[]) =>
  row.some((c) => c.trim() && !/^(true|false)$/i.test(c.trim()))
const isPersonColumn = (header: string) => /^\s*person\s*\d/i.test(header)

/** What a tab is, from its headers. */
export function sheetKind(headers: string[]): SheetKind | null {
  const own = headers.some((h) => /ditt namn|your name/.test(normalizeName(h)))
  if (
    !own &&
    headers.some(isPersonColumn) &&
    headers.some((h) => normalizeName(h).includes("boende"))
  )
    return "placements"
  return detectKind(headers)
}

/**
 * Reads a tab: the header is the first of the top rows with three or more
 * cells filled (a title or a link above it is skipped).
 */
export function readTab(tab: SheetTab): SheetTable | null {
  const at = tab.values.slice(0, 6).findIndex((row) => filled(row) >= 3)
  if (at < 0) return null
  const headers = tab.values[at].map((h) => h.trim())
  const kind = sheetKind(headers)
  if (!kind) return null
  const rows: string[][] = []
  const rowNumbers: number[] = []
  let lastRow = at + 1
  tab.values.slice(at + 1).forEach((row, i) => {
    if (!used(row)) return
    rows.push(headers.map((_, c) => row[c] ?? ""))
    rowNumbers.push(at + 2 + i)
    lastRow = at + 2 + i
  })
  return { tab: tab.name, kind, headers, rows, rowNumbers, lastRow }
}

/**
 * Columns for a sync: like an import, but a column only becomes one of
 * staben's fields if that field already exists. Other house columns are
 * kept as more info; other person columns (like the sheet's own "Placerad?")
 * are left out.
 */
export function syncColumns(
  table: SheetTable,
  fieldNames: string[]
): ColumnPlan[] {
  const kind = table.kind as ImportKind
  const known = new Set(fieldNames.map(normalizeName))
  let url = false
  const plans = guessColumns(kind, table).map((plan, i): ColumnPlan => {
    if (!table.headers[i]) return { ...plan, role: "skip" }
    if (plan.role === "url") url = true
    return plan
  })
  return plans.map((plan, i) => {
    if (plan.role === "skip") return plan
    const values = table.rows.map((r) => r[i]?.trim() ?? "").filter(Boolean)
    // "Vart hittar man de?": a column of links is the listing.
    if (
      kind === "houses" &&
      !url &&
      ["field", "info"].includes(plan.role) &&
      values.length &&
      values.filter((v) => /https?:\/\//.test(v)).length * 2 >= values.length
    ) {
      url = true
      return { ...plan, role: "url" }
    }
    if (plan.role !== "field" || known.has(normalizeName(plan.fieldName)))
      return plan
    return { ...plan, role: kind === "houses" ? "info" : "skip" }
  })
}

/** A short fingerprint of a row, to notice when it changes. */
export function fingerprint(row: string[]): string {
  let h = 0x811c9dc5
  for (const ch of JSON.stringify(row.map((c) => c.trim()))) {
    h ^= ch.codePointAt(0) ?? 0
    h = Math.imul(h, 0x01000193)
  }
  return (h >>> 0).toString(36)
}

/** Which row is which between syncs: a house's code or name, a person, an answer. */
export function rowKey(
  kind: ImportKind,
  plans: ColumnPlan[],
  row: string[]
): string | null {
  const cell = (role: string) => {
    const i = plans.findIndex((p) => p.role === role)
    return i < 0 ? "" : (row[i] ?? "").trim()
  }
  const name = cell("name")
  if (!name) return null
  if (kind === "houses") return `h:${normalizeKey(cell("code") || name)}`
  if (kind === "people") return `p:${normalizeName(name)}`
  return `r:${cell("time")}|${normalizeName(name)}`
}

/** The rows that are new or changed since the fingerprints from last time. */
export function changedRows(
  table: SheetTable,
  plans: ColumnPlan[],
  before: Record<string, string> | undefined
) {
  const kind = table.kind as ImportKind
  const out: { row: string[]; number: number; key: string; print: string }[] =
    []
  table.rows.forEach((row, i) => {
    const key = rowKey(kind, plans, row)
    if (!key) return
    // Columns it doesn't import (like Placerad?) don't count as a change.
    const print = fingerprint(
      row.map((v, c) => (plans[c]?.role === "skip" ? "" : v))
    )
    if (before?.[key] === print) return
    out.push({ row, number: table.rowNumbers[i], key, print })
  })
  return out
}

/**
 * Names in the sheet that staben linked by hand on the board (aliases like
 * "Bert" or "Kungen"), by normalised name. Id 0 is "not a person" ("stab").
 */
export type SheetAliases = Record<string, { id: number; name: string }>

/** A name in the sheet the board couldn't place, for staben to link. */
export type SheetName = {
  name: string
  tab: string
  row: number
  col: number
  /** The closest person, if anyone is close. */
  hint: number | null
}

const LINK_IT = "Koppla det på tavlan: ⋯ → Synka kalkylark."

/** Someone on the board, with what tells them apart from a namesake. */
type Known = {
  id: number
  name: string
  year?: string | null
  tags?: string[]
}

const yearIn = (text: string) => {
  const d = text.match(/\b([a-zåäö]{1,3})-?(\d{2})\b/i)
  return d ? `${d[1].toUpperCase()}-${d[2]}` : ""
}

/**
 * Among people with the same (or just as close a) name, the one the sheet
 * says more about: a year or a tag in the cell ("David Nilsson (D-26)",
 * "David Nilsson (stab)"), or the year in the row's own column. Never a
 * guess: no hint, or one that fits several, settles nothing.
 */
function settle<T extends Known>(typed: string, tied: T[], rowYear = "") {
  const year = (rowYear && shortYear(rowYear)) || yearIn(typed)
  const words = normalizeName(typed).split(" ")
  const fits = tied.filter((p) => {
    if (
      year &&
      p.year &&
      shortYear(p.year).toUpperCase() === year.toUpperCase()
    )
      return true
    const own = new Set(normalizeName(p.name).split(" "))
    return words.some(
      (w) =>
        w.length >= 3 &&
        !own.has(w) &&
        (p.tags ?? []).some((t) => normalizeName(t).startsWith(w))
    )
  })
  return fits.length === 1 ? fits[0] : null
}

/**
 * Who a name in the sheet is: a link made by hand first, then the name, and
 * between namesakes the year or tag that tells them apart.
 */
export function linkSheetName<T extends Known>(
  typed: string,
  people: T[],
  aliases: SheetAliases = {},
  rowYear?: string
) {
  const alias = aliases[normalizeName(typed)]
  if (alias && (alias.id === 0 || people.some((p) => p.id === alias.id)))
    return {
      sure: alias.id || null,
      hits: [],
      tied: false,
      ignored: alias.id === 0,
    }
  const link = linkName(typed, people)
  if (link.tied) {
    const top = link.hits[0].score
    const one = settle(
      typed,
      link.hits.filter((h) => h.score >= top).map((h) => h.item),
      rowYear
    )
    if (one) return { ...link, sure: one.id, tied: false, ignored: false }
  }
  return { ...link, ignored: false }
}

/**
 * How to write someone into the sheet so the next sync reads it back as
 * them: their name, or with their year or a tag when someone else has the
 * same name. Null when nothing tells them apart.
 */
export function sheetLabel<T extends Known>(
  person: T,
  people: T[],
  aliases: SheetAliases = {}
) {
  const labels = [
    person.name,
    ...(person.year ? [`${person.name} (${shortYear(person.year)})`] : []),
    ...(person.tags ?? []).map((t) => `${person.name} (${t})`),
  ]
  return (
    labels.find(
      (label) => linkSheetName(label, people, aliases).sure === person.id
    ) ?? null
  )
}

/** What to say about a name that didn't link. */
function unlinkedNote(link: ReturnType<typeof linkSheetName>) {
  if (link.tied) return `Flera på tavlan heter nästan så. ${LINK_IT}`
  if (link.hits[0])
    return `Ingen på tavlan heter så. Menar du ${link.hits[0].item.name}? ${LINK_IT}`
  return `Ingen på tavlan heter så. ${LINK_IT}`
}

/**
 * Who each row is, for people and form answers: whoever has that answer
 * already, the same name or one close match. A people row with nobody near
 * is a new person; anything unsure is left out with a note.
 */
export function linkRows<T extends Known & { respondedAt?: Date | null }>(
  table: SheetTable,
  plans: ColumnPlan[],
  rows: { row: string[]; number: number }[],
  people: T[],
  aliases: SheetAliases = {}
) {
  const nameCol = plans.findIndex((p) => p.role === "name")
  const timeCol = plans.findIndex((p) => p.role === "time")
  const yearCol = plans.findIndex((p) => p.role === "year")
  const notes: SheetNote[] = []
  const unknown: SheetName[] = []
  const links = rows.map(({ row, number }): number | "new" | "skip" => {
    const name = (row[nameCol] ?? "").trim()
    if (!normalizeName(name)) return "skip"
    // An answer already on the board stays with whoever it was linked to,
    // also when that was done by hand.
    const at = timeCol < 0 ? null : parseTime(row[timeCol] ?? "")
    const answered =
      at && people.find((p) => p.respondedAt?.getTime() === at.getTime())
    if (answered) return answered.id
    const link = linkSheetName(name, people, aliases, row[yearCol])
    if (link.sure !== null) return link.sure
    if (link.ignored) return "skip"
    // A people row with nobody near is someone new; an answer only adds
    // wishes to someone on the board.
    if (!link.tied && !link.hits[0] && table.kind !== "responses") return "new"
    const cell = { tab: table.tab, row: number, col: nameCol + 1 }
    notes.push({ ...cell, note: unlinkedNote(link) })
    unknown.push({ ...cell, name, hint: link.hits[0]?.item.id ?? null })
    return "skip"
  })
  return { links, notes, unknown }
}

/** A house's row in the placement tab: its name and the person cells. */
export type PlacementRow = { row: number; house: Cell; people: Cell[] }

export function placementRows(table: SheetTable): {
  rows: PlacementRow[]
  houseCol: number
  personCols: number[]
} {
  const houseCol = table.headers.findIndex((h) =>
    normalizeName(h).includes("boende")
  )
  const personCols = table.headers.flatMap((h, i) =>
    isPersonColumn(h) ? [i] : []
  )
  const cell = (row: number, col: number, value: string): Cell => ({
    tab: table.tab,
    row,
    col: col + 1,
    value,
  })
  const rows = table.rows.map((values, i) => {
    const row = table.rowNumbers[i]
    return {
      row,
      house: cell(row, houseCol, values[houseCol] ?? ""),
      people: personCols.map((c) => cell(row, c, values[c] ?? "")),
    }
  })
  return { rows, houseCol, personCols }
}

type PlacedPerson = Known & {
  houseId: number | null
  bundle: number | null
}
type NamedHouse = { id: number; name: string; code: string | null }

/** Where the sheet puts people, and notes for names it couldn't read. */
export type SheetPlacements = {
  /** Person → their house in the sheet and the cell naming them. */
  placed: Map<number, { houseId: number; cell: Cell }>
  /** People named in rows for houses the board doesn't have: left alone. */
  held: Set<number>
  notes: SheetNote[]
  /** Names that didn't link, for the board's list. */
  unknown: SheetName[]
}

export function readPlacements(
  rows: PlacementRow[],
  houses: NamedHouse[],
  people: PlacedPerson[],
  aliases: SheetAliases = {}
): SheetPlacements {
  const placed: SheetPlacements["placed"] = new Map()
  const held = new Set<number>()
  const notes: SheetNote[] = []
  const unknown: SheetName[] = []
  const note = (c: Cell, text: string) =>
    notes.push({ tab: c.tab, row: c.row, col: c.col, note: text })
  const houseName = (id: number) => houses.find((h) => h.id === id)?.name
  for (const r of rows) {
    const name = r.house.value.trim()
    const key = normalizeKey(name)
    const house = key
      ? houses.find(
          (h) =>
            normalizeKey(h.name) === key ||
            (h.code !== null && normalizeKey(h.code) === key)
        )
      : undefined
    if (name && !house) note(r.house, "Tavlan har inget boende som heter så.")
    for (const c of r.people) {
      const typed = c.value.trim()
      // Marks like "-" or "?" are staben's own.
      if (!normalizeName(typed)) continue
      const link = linkSheetName(typed, people, aliases)
      if (link.ignored) continue
      if (link.sure === null) {
        note(c, unlinkedNote(link))
        unknown.push({
          tab: c.tab,
          row: c.row,
          col: c.col,
          name: typed,
          hint: link.hits[0]?.item.id ?? null,
        })
        continue
      }
      if (!house) {
        held.add(link.sure)
        continue
      }
      const before = placed.get(link.sure)
      if (before) {
        note(c, `Står redan i ${houseName(before.houseId)}.`)
        continue
      }
      placed.set(link.sure, { houseId: house.id, cell: c })
    }
  }
  return { placed, held, notes, unknown }
}

/** Per person: where the sheet and the board last agreed, and what was written. */
export type PlacementState = {
  people: Record<string, { b: number | null; w?: number | null }>
}

/** Where the sheet and board last agreed, counting a write that has landed. */
function agreed(
  state: PlacementState | null,
  id: number,
  inSheet: number | null
) {
  const entry = state?.people[String(id)]
  if (!entry) return null
  if (entry.w !== undefined && entry.w === inSheet) return entry.w
  return entry.b
}

/**
 * The moves the sheet asks for: everyone whose place in the sheet changed
 * since the sheet and board last agreed (all of the sheet the first time).
 * People linked to them who aren't in the sheet come along.
 */
export function sheetMoves(
  sheet: SheetPlacements,
  people: PlacedPerson[],
  state: PlacementState | null
) {
  const moves = new Map<number, number | null>()
  for (const p of people) {
    if (sheet.held.has(p.id)) continue
    const inSheet = sheet.placed.get(p.id)?.houseId ?? null
    if (inSheet !== agreed(state, p.id, inSheet) && p.houseId !== inSheet)
      moves.set(p.id, inSheet)
  }
  for (const [id, to] of [...moves]) {
    const bundle = people.find((p) => p.id === id)?.bundle
    if (bundle === null || bundle === undefined) continue
    for (const q of people)
      if (
        q.bundle === bundle &&
        !moves.has(q.id) &&
        !sheet.placed.has(q.id) &&
        !sheet.held.has(q.id) &&
        q.houseId !== to
      )
        moves.set(q.id, to)
  }
  return moves
}

/**
 * What to write into the placement tab so it shows the board: people the
 * board has somewhere else are taken out of their old row and put in the
 * first empty cell of their house's row (a new row at the bottom for a house
 * the tab doesn't have). Returns the writes and the next state.
 */
export function placementWrites({
  tab,
  rows,
  houseCol,
  personCols,
  lastRow,
  sheet,
  people,
  houses,
  state,
  aliases = {},
}: {
  tab: string
  rows: PlacementRow[]
  houseCol: number
  personCols: number[]
  lastRow: number
  sheet: SheetPlacements
  /** After the sheet's moves, in the order they were placed. */
  people: PlacedPerson[]
  houses: NamedHouse[]
  state: PlacementState | null
  aliases?: SheetAliases
}) {
  const writes = new Map<string, SheetWrite>()
  const notes: SheetNote[] = []
  const write = (c: Cell, value: string) => {
    const key = `${c.row}:${c.col}`
    const before = writes.get(key)
    writes.set(key, {
      tab,
      row: c.row,
      col: c.col,
      value,
      expect: before?.expect ?? c.value,
    })
    c.value = value
  }
  // Rows by house, from a copy so the writes can fill cells as they go.
  const copy = rows.map((r) => ({
    ...r,
    house: { ...r.house },
    people: r.people.map((c) => ({ ...c })),
  }))
  const cellAt = (c: Cell) =>
    copy.find((r) => r.row === c.row)?.people.find((p) => p.col === c.col) ?? c
  const rowOf = new Map<number, PlacementRow>()
  for (const r of copy) {
    const key = normalizeKey(r.house.value)
    const house = houses.find(
      (h) =>
        normalizeKey(h.name) === key ||
        (h.code !== null && normalizeKey(h.code) === key)
    )
    if (house && !rowOf.has(house.id)) rowOf.set(house.id, r)
  }

  const next: PlacementState = { people: {} }
  let bottom = lastRow
  for (const p of people) {
    const id = String(p.id)
    if (sheet.held.has(p.id)) {
      const kept = state?.people[id]
      if (kept) next.people[id] = kept
      continue
    }
    const at = sheet.placed.get(p.id)
    const inSheet = at?.houseId ?? null
    if (inSheet === p.houseId) {
      if (inSheet !== null) next.people[id] = { b: inSheet }
      continue
    }
    // The board has them elsewhere: written back, agreed once it shows.
    next.people[id] = { b: agreed(state, p.id, inSheet), w: p.houseId }
    if (at) write(cellAt(at.cell), "")
    if (p.houseId === null) continue
    let row = rowOf.get(p.houseId)
    if (!row) {
      const house = houses.find((h) => h.id === p.houseId)
      if (!house) continue
      bottom += 1
      const number = bottom
      row = {
        row: number,
        house: { tab, row: number, col: houseCol + 1, value: "" },
        people: personCols.map((c) => ({
          tab,
          row: number,
          col: c + 1,
          value: "",
        })),
      }
      write(row.house, house.name)
      rowOf.set(house.id, row)
      copy.push(row)
    }
    const free = row.people.find((c) => !c.value.trim())
    if (!free) {
      notes.push({
        tab,
        row: row.row,
        col: row.house.col,
        note: `Ingen tom ruta kvar för ${p.name}, som bor här på tavlan.`,
      })
      continue
    }
    // A name the next sync reads back as someone else (or no one) would be
    // written again and again.
    const label = sheetLabel(p, people, aliases)
    if (!label) {
      notes.push({
        tab,
        row: row.row,
        col: row.house.col,
        note: `${p.name} bor här på tavlan, men fler heter så. Skriv in rätt person för hand.`,
      })
      continue
    }
    write(free, label)
  }
  return {
    writes: [...writes.values()].filter((w) => w.value !== w.expect),
    notes,
    state: next,
  }
}

/**
 * The people tab's "Placerad?" column, kept to the board in the tab's own
 * words (Yes/No or Ja/Nej). The script leaves cells with a formula alone.
 */
export function placedWrites(
  table: SheetTable,
  people: (Known & { houseId: number | null })[],
  aliases: SheetAliases = {}
): SheetWrite[] {
  const col = table.headers.findIndex((h) =>
    normalizeName(h).startsWith("placerad")
  )
  const nameCol = table.headers.findIndex((h) =>
    /namn|name/.test(normalizeName(h))
  )
  const yearCol = table.headers.findIndex((h) =>
    /arskurs|year/.test(normalizeName(h))
  )
  if (col < 0 || nameCol < 0) return []
  const writes: SheetWrite[] = []
  table.rows.forEach((row, i) => {
    const name = row[nameCol]?.trim()
    if (!name) return
    const link = linkSheetName(name, people, aliases, row[yearCol])
    const person = people.find((p) => p.id === link.sure)
    if (!person) return
    const current = row[col] ?? ""
    const swedish = /^(ja|nej)$/i.test(current.trim())
    const value =
      person.houseId !== null
        ? swedish
          ? "Ja"
          : "Yes"
        : swedish
          ? "Nej"
          : "No"
    if (current.trim() !== value)
      writes.push({
        tab: table.tab,
        row: table.rowNumbers[i],
        col: col + 1,
        value,
        expect: current,
      })
  })
  return writes
}
