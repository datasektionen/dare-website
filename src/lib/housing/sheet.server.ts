import { randomBytes, timingSafeEqual } from "node:crypto"
import { asc, eq, inArray } from "drizzle-orm"
import { db } from "@/db"
import {
  housingFields,
  housingHouses,
  housingPeople,
  housingSheet,
} from "@/db/schema"
import { broadcast, record, toPerson } from "./board.server"
import { listNames, normalizeName } from "./names"
import { importRows, lockPlacement } from "./ops.server"
import {
  changedRows,
  linkRows,
  type PlacementState,
  placedWrites,
  placementRows,
  placementWrites,
  readPlacements,
  readTab,
  type SheetAliases,
  type SheetKind,
  type SheetName,
  type SheetNote,
  type SheetTab,
  type SheetTable,
  type SheetWrite,
  sheetMoves,
  syncColumns,
} from "./sheet"
import type { ImportKind } from "./table"
import type { Actor } from "./types"

/*
 * One sync with staben's Google Sheet, asked for by the script in the sheet
 * (scripts/boende-sheet.gs) whenever the sheet changes and every minute:
 * new and changed rows of houses, people and form answers are imported, the
 * sheet's placements are applied, and the board's own placements are
 * written back. See sheet.ts for the rules.
 */

const SHEET: Actor = { kthid: "kalkylarket", name: "Kalkylarket" }

/** The link with the sheet: the script's token, made on the board. */
type SheetLink = { token: string; by: string; at: string }
/** How the last sync went, for the board. */
export type SheetStatus = { at: string; report: string[]; unknown: SheetName[] }

export type SyncResult = {
  writes: SheetWrite[]
  notes: SheetNote[]
  /** The tabs it used, and what it did, for the script's log. */
  tabs: Record<string, SheetKind>
  report: string[]
}

// One sync at a time (the edit and the minute triggers can overlap).
let queue: Promise<unknown> = Promise.resolve()

export function syncSheet(tabs: SheetTab[]): Promise<SyncResult> {
  const run = queue.then(() => sync(tabs))
  queue = run.catch(() => {})
  return run
}

async function loadState() {
  const rows = await db.select().from(housingSheet)
  return new Map(rows.map((r) => [r.key, r.state]))
}

async function readState<T>(key: string) {
  const [row] = await db
    .select({ state: housingSheet.state })
    .from(housingSheet)
    .where(eq(housingSheet.key, key))
  return (row?.state ?? null) as T | null
}

/** Whether a request carries the script's token (none made: never). */
export async function sheetAllowed(header: string | null) {
  const link = await readState<SheetLink>("link")
  if (!link?.token) return null
  const given = Buffer.from(header?.replace(/^Bearer\s+/i, "") ?? "")
  const wanted = Buffer.from(link.token)
  return given.length === wanted.length && timingSafeEqual(given, wanted)
}

/** The sheet's link and last sync, for the Synka kalkylark dialog. */
export async function sheetInfo() {
  const state = await loadState()
  const link = state.get("link") as SheetLink | undefined
  const status = state.get("status") as SheetStatus | undefined
  const aliases = (state.get("aliases") ?? {}) as SheetAliases
  return {
    token: link?.token ?? null,
    at: status?.at ?? null,
    report: status?.report ?? [],
    unknown: status?.unknown ?? [],
    aliases: Object.values(aliases),
  }
}

/** Makes the script's token, or keeps the one there is. */
export async function linkSheet(actor: Actor) {
  const link = await readState<SheetLink>("link")
  if (link?.token) return link.token
  const token = randomBytes(32).toString("hex")
  await saveState("link", {
    token,
    by: actor.name,
    at: new Date().toISOString(),
  })
  return token
}

/** Stops the sync: the script's token no longer works. */
export async function unlinkSheet() {
  await db.delete(housingSheet).where(eq(housingSheet.key, "link"))
}

/**
 * Links a name in the sheet to a person (0: not a person), or forgets the
 * link (null). It's used from the next sync on.
 */
export function setSheetAlias(name: string, personId: number | null) {
  const run = queue.then(async () => {
    const key = normalizeName(name)
    if (!key) return
    const aliases = (await readState<SheetAliases>("aliases")) ?? {}
    if (personId === null) delete aliases[key]
    else aliases[key] = { id: personId, name: name.trim() }
    await saveState("aliases", aliases)
    // Off the list straight away, rather than at the next sync.
    const status = await readState<SheetStatus>("status")
    if (status && personId !== null)
      await saveState("status", {
        ...status,
        unknown: status.unknown.filter((u) => normalizeName(u.name) !== key),
      })
  })
  queue = run.catch(() => {})
  return run
}

async function saveState(key: string, state: Record<string, unknown>) {
  await db
    .insert(housingSheet)
    .values({ key, state, syncedAt: new Date() })
    .onConflictDoUpdate({
      target: housingSheet.key,
      set: { state, syncedAt: new Date() },
    })
}

async function sync(tabs: SheetTab[]): Promise<SyncResult> {
  const tables = new Map<SheetKind, SheetTable>()
  const used: Record<string, SheetKind> = {}
  for (const tab of tabs) {
    const table = readTab(tab)
    // The first tab of each kind is the one; copies are left out.
    if (!table || tables.has(table.kind)) continue
    tables.set(table.kind, table)
    used[table.tab] = table.kind
  }
  const state = await loadState()
  const aliases = (state.get("aliases") ?? {}) as SheetAliases
  const report: string[] = []
  const notes: SheetNote[] = []
  const writes: SheetWrite[] = []
  const unknown: SheetName[] = []

  for (const kind of ["houses", "people", "responses"] as ImportKind[]) {
    const table = tables.get(kind)
    if (!table) continue
    const fields = await db
      .select({ name: housingFields.name })
      .from(housingFields)
      .where(eq(housingFields.entity, kind === "houses" ? "house" : "person"))
    const columns = syncColumns(
      table,
      fields.map((f) => f.name)
    )
    if (!columns.some((c) => c.role === "name")) {
      report.push(`${table.tab}: hittar ingen namnkolumn`)
      continue
    }
    const before = (state.get(kind) as { rows?: Record<string, string> })?.rows
    let changed = changedRows(table, columns, before)
    let links: (number | "new" | "skip")[] | undefined
    if (kind !== "houses" && changed.length) {
      const people = await db
        .select({
          id: housingPeople.id,
          name: housingPeople.name,
          year: housingPeople.year,
          tags: housingPeople.tags,
          respondedAt: housingPeople.respondedAt,
        })
        .from(housingPeople)
      const linked = linkRows(table, columns, changed, people, aliases)
      notes.push(...linked.notes)
      unknown.push(...linked.unknown)
      // Rows left out (with a note) are tried again next time.
      changed = changed.filter((_, i) => linked.links[i] !== "skip")
      links = linked.links.filter((l) => l !== "skip")
    }
    if (!changed.length) continue
    const result = await importRows(
      {
        kind,
        filename: "kalkylarket",
        headers: table.headers,
        rows: changed.map((c) => c.row),
        columns,
        links,
      },
      SHEET
    )
    if (result.created || result.updated)
      report.push(
        `${table.tab}: ${result.created} nya, ${result.updated} uppdaterade`
      )
    const seen = { ...before }
    for (const c of changed) seen[c.key] = c.print
    await saveState(kind, { rows: seen })
  }

  const placements = tables.get("placements")
  if (placements) {
    const placed = await syncPlacements(
      placements,
      (state.get("placements") ?? null) as PlacementState | null,
      aliases
    )
    writes.push(...placed.writes)
    notes.push(...placed.notes)
    unknown.push(...placed.unknown)
    report.push(...placed.report)
  }

  const people = tables.get("people")
  if (people) {
    const everyone = await db
      .select({
        id: housingPeople.id,
        name: housingPeople.name,
        year: housingPeople.year,
        tags: housingPeople.tags,
        houseId: housingPeople.houseId,
      })
      .from(housingPeople)
    writes.push(...placedWrites(people, everyone, aliases))
  }

  // Each name once, where it first shows.
  const seen = new Set<string>()
  const status: SheetStatus = {
    at: new Date().toISOString(),
    report,
    unknown: unknown.filter((u) => {
      const key = normalizeName(u.name)
      if (seen.has(key)) return false
      seen.add(key)
      return true
    }),
  }
  await saveState("status", status)
  return { writes, notes, tabs: used, report }
}

async function syncPlacements(
  table: SheetTable,
  state: PlacementState | null,
  aliases: SheetAliases
) {
  const report: string[] = []
  const { rows, houseCol, personCols } = placementRows(table)
  if (houseCol < 0 || !personCols.length)
    return {
      writes: [],
      notes: [],
      unknown: [],
      report: [`${table.tab}: okänd form`],
    }
  const houses = await db
    .select({
      id: housingHouses.id,
      name: housingHouses.name,
      code: housingHouses.code,
    })
    .from(housingHouses)
  const readPeople = () =>
    db
      .select({
        id: housingPeople.id,
        name: housingPeople.name,
        year: housingPeople.year,
        tags: housingPeople.tags,
        houseId: housingPeople.houseId,
        bundle: housingPeople.bundle,
      })
      .from(housingPeople)
      .orderBy(asc(housingPeople.placedAt), asc(housingPeople.id))
  const before = await readPeople()
  const sheet = readPlacements(rows, houses, before, aliases)
  const moves = sheetMoves(sheet, before, state)
  if (moves.size) {
    const moved = await applyMoves(moves, houses)
    report.push(`${table.tab}: flyttade ${moved} enligt arket`)
  }
  const after = moves.size ? await readPeople() : before
  const plan = placementWrites({
    tab: table.tab,
    rows,
    houseCol,
    personCols,
    lastRow: table.lastRow,
    sheet,
    people: after,
    houses,
    state,
    aliases,
  })
  if (plan.writes.length)
    report.push(`${table.tab}: skriver ${plan.writes.length} rutor från tavlan`)
  await saveState("placements", plan.state)
  return {
    writes: plan.writes,
    notes: [...sheet.notes, ...plan.notes],
    unknown: sheet.unknown,
    report,
  }
}

/** Moves people where the sheet says, one logged move per house. */
async function applyMoves(
  moves: Map<number, number | null>,
  houses: { id: number; name: string }[]
) {
  const byHouse = new Map<number | null, number[]>()
  for (const [id, to] of moves)
    byHouse.set(to, [...(byHouse.get(to) ?? []), id])
  let count = 0
  for (const [to, ids] of byHouse) {
    const result = await db.transaction(async (tx) => {
      await lockPlacement(tx)
      const people = await tx
        .select()
        .from(housingPeople)
        .where(inArray(housingPeople.id, ids))
        .for("update")
      const moving = people.filter((p) => p.houseId !== to)
      if (!moving.length) return null
      const updated = await tx
        .update(housingPeople)
        .set({
          houseId: to,
          placedAt: to === null ? null : new Date(),
          placedBy: to === null ? null : SHEET.name,
          updatedAt: new Date(),
        })
        .where(
          inArray(
            housingPeople.id,
            moving.map((p) => p.id)
          )
        )
        .returning()
      const where =
        to === null
          ? "oplacerade"
          : (houses.find((h) => h.id === to)?.name ?? "ett boende")
      const summary = `Flyttade ${listNames(moving.map((p) => p.name))} till ${where} (från arket)`
      const version = await record(tx, SHEET, "move", summary, {
        to,
        moves: moving.map((p) => ({ id: p.id, from: p.houseId })),
      })
      return { version, summary, people: updated.map(toPerson) }
    })
    if (!result) continue
    count += result.people.length
    // In chunks, so each fits through NOTIFY.
    for (let i = 0; i < result.people.length; i += 15)
      await broadcast({
        version: result.version,
        by: SHEET,
        kind: "move",
        summary: result.summary,
        upsert: { people: result.people.slice(i, i + 15) },
      })
  }
  return count
}
