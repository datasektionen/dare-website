import { createServerFn } from "@tanstack/react-start"
import { and, eq, inArray, isNull, ne, notInArray, or, sql } from "drizzle-orm"
import { z } from "zod"
import { db } from "@/db"
import {
  housingDocuments,
  housingEvents,
  housingFields,
  housingHouses,
  housingPeople,
  housingReviews,
  housingWishes,
} from "@/db/schema"
import { requireFeature } from "@/lib/settings/functions"
import {
  broadcast,
  readBoard,
  readHistory,
  readHouses,
  readPeople,
  readVersion,
  record,
  type Tx,
  toField,
  toPerson,
  toReview,
  toWish,
} from "./board.server"
import { facesAvailable, findFace } from "./faces.server"
import {
  exactMatch,
  listNames,
  normalizeKey,
  normalizeName,
  splitNames,
} from "./names"
import { fetchSkistar } from "./skistar.server"
import {
  buildingFromName,
  choicesOf,
  firstUrl,
  type InfoLine,
  infoFrom,
  parseBeds,
  parseNumber,
  parseTags,
  parseTime,
  toFieldValue,
} from "./table"
import {
  type Actor,
  type Board,
  type BoardPatch,
  type FieldValue,
  type HistoryEntry,
  MARKER_COLORS,
  type Person,
} from "./types"

const housing = requireFeature("housing")
const actorOf = (user: { kthid: string; name: string }): Actor => ({
  kthid: user.kthid,
  name: user.name,
})

const id = z.number().int().positive()
const ids = z.array(id).min(1).max(1000)
const fieldValue = z
  .union([z.boolean(), z.number(), z.string().max(500)])
  .nullable()
const fieldValues = z.record(z.string().regex(/^\d+$/), fieldValue)

/** Everything on the board. */
export const getBoard = createServerFn({ method: "GET" })
  .middleware([housing])
  .handler((): Promise<Board> => readBoard())

/** The latest changes, newest first. */
export const getHistory = createServerFn({ method: "GET" })
  .middleware([housing])
  .handler(async (): Promise<HistoryEntry[]> => {
    const rows = await readHistory()
    return rows.map((r) => ({
      id: r.id,
      at: r.at.toISOString(),
      by: r.by,
      byName: r.byName,
      kind: r.kind,
      summary: r.summary,
      undoable: r.kind === "move" && !r.data.undone,
    }))
  })

/**
 * Moves, links and deletes take turns, so who's linked to whom can't change
 * halfway through someone else's move (and split linked people).
 */
async function lockPlacement(tx: Tx) {
  await tx.execute(sql`select pg_advisory_xact_lock(2027, 1)`)
}

/** The people asked for, and everyone linked to live with them. */
async function withBundles(tx: Tx, personIds: number[]) {
  const asked = await tx
    .select({ bundle: housingPeople.bundle })
    .from(housingPeople)
    .where(inArray(housingPeople.id, personIds))
  const bundles = [
    ...new Set(asked.flatMap((p) => (p.bundle === null ? [] : [p.bundle]))),
  ]
  if (!bundles.length) return personIds
  const linked = await tx
    .select({ id: housingPeople.id })
    .from(housingPeople)
    .where(inArray(housingPeople.bundle, bundles))
  return [...new Set([...personIds, ...linked.map((p) => p.id)])]
}

/**
 * After people leave a bundle: unlinks anyone left alone, and keeps each
 * bundle numbered by its lowest person id (so numbers never collide).
 * Returns who changed.
 */
async function tidyBundles(tx: Tx) {
  const alone = await tx
    .update(housingPeople)
    .set({ bundle: null })
    .where(
      inArray(
        housingPeople.bundle,
        sql`(select ${housingPeople.bundle} from ${housingPeople} where ${housingPeople.bundle} is not null group by ${housingPeople.bundle} having count(*) = 1)`
      )
    )
    .returning()
  const renumbered = await tx.execute<{ id: number }>(sql`
    update ${housingPeople} p set bundle = b.first
    from (select bundle, min(id) as first from ${housingPeople}
          where bundle is not null group by bundle) b
    where p.bundle = b.bundle and p.bundle <> b.first
    returning p.id`)
  const ids = renumbered.map((r) => r.id)
  const moved = ids.length
    ? await tx
        .select()
        .from(housingPeople)
        .where(inArray(housingPeople.id, ids))
    : []
  return [...alone, ...moved].map(toPerson)
}

/**
 * Moves people into a house, or out of every house (`houseId` null). People
 * linked to live together always move together.
 */
export const movePeople = createServerFn({ method: "POST" })
  .middleware([housing])
  .validator(
    z.object({
      ids,
      houseId: id.nullable(),
      /** Where the mover saw them. Anyone moved elsewhere since stays put. */
      from: z.record(z.string().regex(/^\d+$/), id.nullable()).optional(),
    })
  )
  .handler(async ({ data, context }) => {
    const actor = actorOf(context.user)
    const skipped: number[] = []
    const result = await db.transaction(async (tx) => {
      await lockPlacement(tx)
      const people = await tx
        .select()
        .from(housingPeople)
        .where(inArray(housingPeople.id, await withBundles(tx, data.ids)))
        .for("update")
      const moving = people.filter((p) => {
        if (p.houseId === data.houseId) return false
        const seen = data.from?.[String(p.id)]
        if (seen !== undefined && seen !== p.houseId) {
          skipped.push(p.id)
          return false
        }
        return true
      })
      if (!moving.length) return null
      let houseName = "oplacerade"
      if (data.houseId !== null) {
        const [house] = await tx
          .select({ name: housingHouses.name })
          .from(housingHouses)
          .where(eq(housingHouses.id, data.houseId))
        if (!house) throw new Error("Boendet finns inte längre.")
        houseName = house.name
      }
      const updated = await tx
        .update(housingPeople)
        .set({
          houseId: data.houseId,
          placedAt: data.houseId ? new Date() : null,
          placedBy: data.houseId ? actor.name : null,
          updatedAt: new Date(),
        })
        .where(
          inArray(
            housingPeople.id,
            moving.map((p) => p.id)
          )
        )
        .returning()
      const summary = `Flyttade ${listNames(moving.map((p) => p.name))} till ${houseName}`
      const version = await record(tx, actor, "move", summary, {
        to: data.houseId,
        moves: moving.map((p) => ({ id: p.id, from: p.houseId })),
      })
      return { version, summary, people: updated.map(toPerson) }
    })
    if (!result) return { event: null, people: [], skipped }
    await broadcast({
      version: result.version,
      by: actor,
      kind: "move",
      summary: result.summary,
      upsert: { people: result.people },
    })
    // The move's id (to undo it) is also the board's version.
    return { event: result.version, people: result.people, skipped }
  })

/** Puts the people from a move back where they were, if nobody moved them since. */
export const undoMove = createServerFn({ method: "POST" })
  .middleware([housing])
  .validator(z.object({ id }))
  .handler(async ({ data, context }) => {
    const actor = actorOf(context.user)
    const result = await db.transaction(async (tx) => {
      await lockPlacement(tx)
      // Locked, so pressing Ångra twice undoes it once.
      const [event] = await tx
        .select()
        .from(housingEvents)
        .where(eq(housingEvents.id, data.id))
        .for("update")
      if (event?.kind !== "move" || event.data.undone)
        throw new Error("Det går inte att ångra längre.")
      const moves = event.data.moves as { id: number; from: number | null }[]
      const to = event.data.to as number | null
      // Not back into a house that's gone, and not apart from people they've
      // been linked with since.
      const houses = new Set(
        (
          await tx
            .select({ id: housingHouses.id })
            .from(housingHouses)
            .where(
              inArray(
                housingHouses.id,
                moves.flatMap((m) => (m.from === null ? [] : [m.from]))
              )
            )
        ).map((h) => h.id)
      )
      const moved = new Set(moves.map((m) => m.id))
      const now = await tx
        .select({ id: housingPeople.id, bundle: housingPeople.bundle })
        .from(housingPeople)
        .where(inArray(housingPeople.id, [...moved]))
        .for("update")
      const bundles = [
        ...new Set(now.flatMap((p) => (p.bundle === null ? [] : [p.bundle]))),
      ]
      const mates = bundles.length
        ? await tx
            .select({ id: housingPeople.id, bundle: housingPeople.bundle })
            .from(housingPeople)
            .where(inArray(housingPeople.bundle, bundles))
        : []
      const split = new Set<number>()
      for (const bundle of bundles) {
        const members = mates.filter((m) => m.bundle === bundle)
        const back = new Set(
          moves
            .filter((m) => members.some((p) => p.id === m.id))
            .map((m) => m.from)
        )
        if (members.some((p) => !moved.has(p.id)) || back.size > 1)
          split.add(bundle)
      }
      const bundleOf = new Map(now.map((p) => [p.id, p.bundle]))
      const people: Person[] = []
      for (const move of moves) {
        if (move.from !== null && !houses.has(move.from)) continue
        const bundle = bundleOf.get(move.id)
        if (bundle != null && split.has(bundle)) continue
        const rows = await tx
          .update(housingPeople)
          .set({
            houseId: move.from,
            placedAt: move.from ? new Date() : null,
            placedBy: move.from ? actor.name : null,
            updatedAt: new Date(),
          })
          .where(
            and(
              eq(housingPeople.id, move.id),
              to === null
                ? isNull(housingPeople.houseId)
                : eq(housingPeople.houseId, to)
            )
          )
          .returning()
        people.push(...rows.map(toPerson))
      }
      await tx
        .update(housingEvents)
        .set({ data: sql`${housingEvents.data} || '{"undone": true}'::jsonb` })
        .where(eq(housingEvents.id, event.id))
      const summary = `Ångrade: ${event.summary}`
      const version = await record(tx, actor, "undo", summary, {
        event: event.id,
      })
      return { version, summary, people, of: moves.length }
    })
    await broadcast({
      version: result.version,
      by: actor,
      kind: "undo",
      summary: result.summary,
      upsert: { people: result.people },
    })
    return { moved: result.people.length, of: result.of }
  })

const personInput = z.object({
  name: z.string().trim().min(1).max(200),
  year: z.string().trim().max(100),
  notes: z.string().max(5000),
  wishText: z.string().max(5000),
  fields: fieldValues,
})

/** Adds a person, or changes some of their details. */
export const savePerson = createServerFn({ method: "POST" })
  .middleware([housing])
  .validator(z.object({ id: id.optional(), patch: personInput.partial() }))
  .handler(async ({ data, context }) => {
    const actor = actorOf(context.user)
    const { fields, ...rest } = data.patch
    const result = await db.transaction(async (tx) => {
      let row: typeof housingPeople.$inferSelect | undefined
      if (data.id) {
        ;[row] = await tx
          .update(housingPeople)
          .set({
            ...rest,
            ...(fields && {
              fields: sql`${housingPeople.fields} || ${JSON.stringify(fields)}::jsonb`,
            }),
            updatedAt: new Date(),
          })
          .where(eq(housingPeople.id, data.id))
          .returning()
        if (!row) throw new Error("Personen finns inte längre.")
      } else {
        if (!rest.name) throw new Error("Skriv ett namn.")
        ;[row] = await tx
          .insert(housingPeople)
          .values({ ...rest, name: rest.name, fields: fields ?? {} })
          .returning()
      }
      const summary = data.id ? `Ändrade ${row.name}` : `Lade till ${row.name}`
      const version = await record(
        tx,
        actor,
        data.id ? "person.update" : "person.create",
        summary,
        { id: row.id }
      )
      // A new or renamed person may be someone's unmatched wish.
      const wishes = rest.name ? await matchOpenWishes(tx) : []
      return { version, summary, person: toPerson(row), wishes }
    })
    await broadcast({
      version: result.version,
      by: actor,
      kind: data.id ? "person.update" : "person.create",
      summary: result.summary,
      upsert: { people: [result.person], wishes: result.wishes },
    })
    return result.person
  })

/** Removes people from the board (and everyone's wishes for them). */
export const deletePeople = createServerFn({ method: "POST" })
  .middleware([housing])
  .validator(z.object({ ids }))
  .handler(async ({ data, context }) => {
    const actor = actorOf(context.user)
    const result = await db.transaction(async (tx) => {
      await lockPlacement(tx)
      const gone = await tx
        .delete(housingPeople)
        .where(inArray(housingPeople.id, data.ids))
        .returning({ id: housingPeople.id, name: housingPeople.name })
      // Wishes for them added by hand (no text) go; written ones are kept
      // as text, unmatched again.
      const dropped = await tx
        .delete(housingWishes)
        .where(
          and(
            isNull(housingWishes.targetId),
            eq(housingWishes.raw, ""),
            inArray(housingWishes.status, ["auto", "confirmed"])
          )
        )
        .returning({ id: housingWishes.id })
      const reopened = await tx
        .update(housingWishes)
        .set({ status: "open" })
        .where(
          and(
            isNull(housingWishes.targetId),
            inArray(housingWishes.status, ["auto", "confirmed"])
          )
        )
        .returning()
      const alone = await tidyBundles(tx)
      const summary = `Tog bort ${listNames(gone.map((p) => p.name))}`
      const version = await record(tx, actor, "person.delete", summary, {
        ids: gone.map((p) => p.id),
      })
      return {
        version,
        summary,
        gone,
        dropped: dropped.map((w) => w.id),
        reopened: reopened.map(toWish),
        alone,
      }
    })
    await broadcast({
      version: result.version,
      by: actor,
      kind: "person.delete",
      summary: result.summary,
      remove: { people: result.gone.map((p) => p.id), wishes: result.dropped },
      upsert: { wishes: result.reopened, people: result.alone },
    })
  })

const houseInput = z.object({
  name: z.string().trim().min(1).max(200),
  code: z.string().trim().max(50).nullable(),
  building: z.string().trim().max(200).nullable(),
  beds: z.number().int().min(0).max(100),
  extraBeds: z.number().int().min(0).max(100),
  url: z.url().max(1000).nullable(),
  address: z.string().trim().max(300).nullable(),
  details: z.string().max(10_000),
  facts: z.object({
    size: z.number().nullable().optional(),
    bedrooms: z.number().int().nullable().optional(),
    liftDistance: z.number().nullable().optional(),
    capacity: z.string().max(50).nullable().optional(),
  }),
  notes: z.string().max(5000),
  fields: fieldValues,
})

/** Adds a house, or changes some of its details. */
export const saveHouse = createServerFn({ method: "POST" })
  .middleware([housing])
  .validator(z.object({ id: id.optional(), patch: houseInput.partial() }))
  .handler(async ({ data, context }) => {
    const actor = actorOf(context.user)
    const { fields, facts, ...rest } = data.patch
    const result = await db.transaction(async (tx) => {
      let row: typeof housingHouses.$inferSelect | undefined
      let urlChanged = false
      if (data.id) {
        const [before] = await tx
          .select({ url: housingHouses.url })
          .from(housingHouses)
          .where(eq(housingHouses.id, data.id))
        urlChanged = rest.url !== undefined && rest.url !== before?.url
        ;[row] = await tx
          .update(housingHouses)
          .set({
            ...rest,
            ...(fields && {
              fields: sql`${housingHouses.fields} || ${JSON.stringify(fields)}::jsonb`,
            }),
            ...(facts && {
              facts: sql`${housingHouses.facts} || ${JSON.stringify(facts)}::jsonb`,
            }),
            ...(urlChanged && { skistarStatus: "pending" as const }),
            updatedAt: new Date(),
          })
          .where(eq(housingHouses.id, data.id))
          .returning()
        if (!row) throw new Error("Boendet finns inte längre.")
      } else {
        if (!rest.name) throw new Error("Skriv ett namn.")
        urlChanged = Boolean(rest.url)
        ;[row] = await tx
          .insert(housingHouses)
          .values({
            ...rest,
            name: rest.name,
            building: rest.building ?? buildingFromName(rest.name),
            fields: fields ?? {},
            facts: facts ?? {},
            skistarStatus: rest.url ? "pending" : "none",
          })
          .returning()
      }
      const summary = data.id ? `Ändrade ${row.name}` : `Lade till ${row.name}`
      const version = await record(
        tx,
        actor,
        data.id ? "house.update" : "house.create",
        summary,
        { id: row.id }
      )
      return { version, summary, id: row.id, urlChanged }
    })
    const [house] = await readHouses([result.id])
    await broadcast({
      version: result.version,
      by: actor,
      kind: data.id ? "house.update" : "house.create",
      summary: result.summary,
      upsert: { houses: [house] },
    })
    if (result.urlChanged)
      void refreshSkistarFor([result.id], actor).catch((error) =>
        console.error("SkiStar refresh failed", error)
      )
    return house
  })

/** Removes a house; the people in it become unplaced. */
export const deleteHouse = createServerFn({ method: "POST" })
  .middleware([housing])
  .validator(z.object({ id }))
  .handler(async ({ data, context }) => {
    const actor = actorOf(context.user)
    const result = await db.transaction(async (tx) => {
      const unplaced = await tx
        .update(housingPeople)
        .set({ houseId: null, placedAt: null, placedBy: null })
        .where(eq(housingPeople.houseId, data.id))
        .returning()
      const [gone] = await tx
        .delete(housingHouses)
        .where(eq(housingHouses.id, data.id))
        .returning({ name: housingHouses.name })
      if (!gone) throw new Error("Boendet finns inte längre.")
      const summary = `Tog bort ${gone.name}`
      const version = await record(tx, actor, "house.delete", summary, {
        id: data.id,
      })
      return { version, summary, unplaced: unplaced.map(toPerson) }
    })
    await broadcast({
      version: result.version,
      by: actor,
      kind: "house.delete",
      summary: result.summary,
      remove: { houses: [data.id] },
      upsert: { people: result.unplaced },
    })
  })

const fieldInput = z.object({
  entity: z.enum(["house", "person"]),
  name: z.string().trim().min(1).max(60),
  kind: z.enum(["bool", "number", "choice", "text"]),
  options: z.array(z.string().trim().min(1).max(60)).max(30),
  color: z.enum(MARKER_COLORS),
  onCard: z.boolean(),
  position: z.number().int(),
})

/** Adds one of staben's own fields, or changes one. */
export const saveField = createServerFn({ method: "POST" })
  .middleware([housing])
  .validator(z.object({ id: id.optional(), patch: fieldInput.partial() }))
  .handler(async ({ data, context }) => {
    const actor = actorOf(context.user)
    const result = await db.transaction(async (tx) => {
      const [row] = data.id
        ? await tx
            .update(housingFields)
            .set(data.patch)
            .where(eq(housingFields.id, data.id))
            .returning()
        : await tx
            .insert(housingFields)
            .values(
              fieldInput.parse({
                options: [],
                color: "blue",
                onCard: true,
                position: 0,
                ...data.patch,
              })
            )
            .returning()
      if (!row) throw new Error("Fältet finns inte längre.")
      const summary = data.id
        ? `Ändrade fältet ${row.name}`
        : `Lade till fältet ${row.name}`
      const version = await record(tx, actor, "field", summary, { id: row.id })
      return { version, summary, field: toField(row) }
    })
    await broadcast({
      version: result.version,
      by: actor,
      kind: "field",
      summary: result.summary,
      upsert: { fields: [result.field] },
    })
    return result.field
  })

/** Removes a field and its values. */
export const deleteField = createServerFn({ method: "POST" })
  .middleware([housing])
  .validator(z.object({ id }))
  .handler(async ({ data, context }) => {
    const actor = actorOf(context.user)
    const key = String(data.id)
    const version = await db.transaction(async (tx) => {
      const [gone] = await tx
        .delete(housingFields)
        .where(eq(housingFields.id, data.id))
        .returning()
      if (!gone) throw new Error("Fältet finns inte längre.")
      const table = gone.entity === "house" ? housingHouses : housingPeople
      await tx
        .update(table)
        .set({ fields: sql`${table.fields} - ${key}` })
        .where(sql`${table.fields} ? ${key}`)
      return record(tx, actor, "field", `Tog bort fältet ${gone.name}`, {
        id: gone.id,
      })
    })
    await broadcast({
      version,
      by: actor,
      kind: "field",
      summary: "Tog bort ett fält",
      reload: true,
    })
  })

/** Sets one field to the same value on several people or houses. */
export const setFieldValue = createServerFn({ method: "POST" })
  .middleware([housing])
  .validator(z.object({ fieldId: id, ids, value: fieldValue }))
  .handler(async ({ data, context }) => {
    const actor = actorOf(context.user)
    const result = await db.transaction(async (tx) => {
      const [field] = await tx
        .select()
        .from(housingFields)
        .where(eq(housingFields.id, data.fieldId))
      if (!field) throw new Error("Fältet finns inte längre.")
      const table = field.entity === "house" ? housingHouses : housingPeople
      const patch = JSON.stringify({ [field.id]: data.value })
      await tx
        .update(table)
        .set({ fields: sql`${table.fields} || ${patch}::jsonb` })
        .where(inArray(table.id, data.ids))
      const summary = `Satte ${field.name} på ${data.ids.length} st`
      const version = await record(tx, actor, "field.value", summary, {
        field: field.id,
        ids: data.ids,
      })
      return { version, summary, entity: field.entity }
    })
    const upsert: BoardPatch["upsert"] =
      result.entity === "house"
        ? { houses: await readHouses(data.ids) }
        : { people: await readPeople(data.ids) }
    await broadcast({
      version: result.version,
      by: actor,
      kind: "field.value",
      summary: result.summary,
      upsert,
    })
  })

/** Matches unmatched wishes whose text is exactly someone's name. */
async function matchOpenWishes(tx: Tx) {
  const open = await tx
    .select()
    .from(housingWishes)
    .where(and(eq(housingWishes.status, "open"), ne(housingWishes.raw, "")))
  if (!open.length) return []
  const people = await tx
    .select({ id: housingPeople.id, name: housingPeople.name })
    .from(housingPeople)
  const matched = []
  for (const wish of open) {
    const hit = exactMatch(wish.raw, people, (p) => p.name)
    if (!hit || hit.id === wish.personId) continue
    const [row] = await tx
      .update(housingWishes)
      .set({ targetId: hit.id, status: "auto" })
      .where(eq(housingWishes.id, wish.id))
      .returning()
    matched.push(toWish(row))
  }
  return matched
}

/**
 * Resolves wishes: matches them to people (`targetId`), or marks them as not
 * a person (`ignored`), or back to unmatched (`open`).
 */
export const resolveWishes = createServerFn({ method: "POST" })
  .middleware([housing])
  .validator(
    z.object({
      changes: z
        .array(
          z.object({
            id,
            targetId: id.nullable(),
            status: z.enum(["confirmed", "open", "ignored"]),
          })
        )
        .min(1)
        .max(500),
    })
  )
  .handler(async ({ data, context }) => {
    const actor = actorOf(context.user)
    const result = await db.transaction(async (tx) => {
      const wishes = []
      for (const change of data.changes) {
        const [row] = await tx
          .update(housingWishes)
          .set({
            targetId: change.status === "confirmed" ? change.targetId : null,
            status: change.status,
          })
          .where(eq(housingWishes.id, change.id))
          .returning()
        if (row) wishes.push(toWish(row))
      }
      const summary =
        wishes.length === 1
          ? `Matchade ett önskemål`
          : `Matchade ${wishes.length} önskemål`
      const version = await record(tx, actor, "wish", summary, {
        ids: wishes.map((w) => w.id),
      })
      return { version, summary, wishes }
    })
    await broadcast({
      version: result.version,
      by: actor,
      kind: "wish",
      summary: result.summary,
      upsert: { wishes: result.wishes },
    })
  })

/** Adds a wish by hand: `personId` wants to live with `targetId`. */
export const addWish = createServerFn({ method: "POST" })
  .middleware([housing])
  .validator(z.object({ personId: id, targetId: id }))
  .handler(async ({ data, context }) => {
    const actor = actorOf(context.user)
    if (data.personId === data.targetId)
      throw new Error("Man bor alltid med sig själv.")
    const result = await db.transaction(async (tx) => {
      const [row] = await tx
        .insert(housingWishes)
        .values({
          personId: data.personId,
          targetId: data.targetId,
          status: "confirmed",
          position: 100,
        })
        .returning()
      const version = await record(tx, actor, "wish", "La till ett önskemål", {
        id: row.id,
      })
      return { version, wish: toWish(row) }
    })
    await broadcast({
      version: result.version,
      by: actor,
      kind: "wish",
      summary: "La till ett önskemål",
      upsert: { wishes: [result.wish] },
    })
    return result.wish
  })

export const deleteWish = createServerFn({ method: "POST" })
  .middleware([housing])
  .validator(z.object({ id }))
  .handler(async ({ data, context }) => {
    const actor = actorOf(context.user)
    const version = await db.transaction(async (tx) => {
      await tx.delete(housingWishes).where(eq(housingWishes.id, data.id))
      return record(tx, actor, "wish", "Tog bort ett önskemål", { id: data.id })
    })
    await broadcast({
      version,
      by: actor,
      kind: "wish",
      summary: "Tog bort ett önskemål",
      remove: { wishes: [data.id] },
    })
  })

const tag = z.string().trim().min(1).max(40)

/** Tags as people already spell them ("nlg" becomes "NLG"), without repeats. */
async function canonicalTags(tx: Tx, tags: string[]) {
  const rows = await tx.execute<{ tag: string }>(
    sql`select distinct unnest(${housingPeople.tags}) as tag from ${housingPeople}`
  )
  const known = new Map(rows.map((r) => [normalizeKey(r.tag), r.tag]))
  const out = new Map<string, string>()
  for (const t of tags) {
    const key = normalizeKey(t)
    if (key && !out.has(key)) out.set(key, known.get(key) ?? t.trim())
  }
  return [...out.values()]
}

/** Adds and removes tags on people. */
async function retag(
  tx: Tx,
  personIds: number[],
  add: string[],
  remove: string[]
) {
  const adding = await canonicalTags(tx, add)
  const gone = new Set(remove.map(normalizeKey))
  const rows = await tx
    .select({ id: housingPeople.id, tags: housingPeople.tags })
    .from(housingPeople)
    .where(inArray(housingPeople.id, personIds))
  const changed: Person[] = []
  for (const row of rows) {
    const kept = row.tags.filter((t) => !gone.has(normalizeKey(t)))
    const next = [
      ...kept,
      ...adding.filter(
        (t) => !kept.some((k) => normalizeKey(k) === normalizeKey(t))
      ),
    ]
    if (next.join("\u0000") === row.tags.join("\u0000")) continue
    const [saved] = await tx
      .update(housingPeople)
      .set({ tags: next, updatedAt: new Date() })
      .where(eq(housingPeople.id, row.id))
      .returning()
    changed.push(toPerson(saved))
  }
  return { changed, adding }
}

/** Tags people ("NLG", "DKM"), or takes tags off them. */
export const tagPeople = createServerFn({ method: "POST" })
  .middleware([housing])
  .validator(
    z.object({
      ids,
      add: z.array(tag).max(20).default([]),
      remove: z.array(tag).max(20).default([]),
    })
  )
  .handler(async ({ data, context }) => {
    const actor = actorOf(context.user)
    const result = await db.transaction(async (tx) => {
      const { changed, adding } = await retag(
        tx,
        data.ids,
        data.add,
        data.remove
      )
      if (!changed.length) return null
      const who =
        changed.length === 1 ? changed[0].name : `${changed.length} personer`
      const summary = [
        adding.length && `Taggade ${who} ${adding.join(", ")}`,
        data.remove.length && `Tog bort ${data.remove.join(", ")} från ${who}`,
      ]
        .filter(Boolean)
        .join("; ")
      const version = await record(tx, actor, "tag", summary, {
        ids: changed.map((p) => p.id),
      })
      return { version, summary, changed }
    })
    if (!result) return
    await broadcast({
      version: result.version,
      by: actor,
      kind: "tag",
      summary: result.summary,
      upsert: { people: result.changed },
    })
  })

/**
 * Turns a group name people wished for ("NLG", "DKM") into a tag on everyone
 * who wrote it, and sets those wishes aside.
 */
export const makeGroup = createServerFn({ method: "POST" })
  .middleware([housing])
  .validator(z.object({ name: tag, wishIds: ids }))
  .handler(async ({ data, context }) => {
    const actor = actorOf(context.user)
    const result = await db.transaction(async (tx) => {
      await lockPlacement(tx)
      const wishes = await tx
        .update(housingWishes)
        .set({ status: "ignored", targetId: null })
        .where(inArray(housingWishes.id, data.wishIds))
        .returning()
      const members = [...new Set(wishes.map((w) => w.personId))]
      const { changed, adding } = members.length
        ? await retag(tx, members, [data.name], [])
        : { changed: [], adding: [data.name] }
      const summary = `Taggade ${members.length} personer ${adding[0] ?? data.name}`
      const version = await record(tx, actor, "tag", summary, {
        ids: members,
      })
      return { version, summary, changed, wishes }
    })
    await broadcast({
      version: result.version,
      by: actor,
      kind: "tag",
      summary: result.summary,
      upsert: { wishes: result.wishes.map(toWish), people: result.changed },
    })
  })

/**
 * Links people to always live together: moving one moves them all. Linking
 * someone already linked to others joins the groups. If they live in
 * different places, everyone moves in with the first person who has a home.
 */
export const linkPeople = createServerFn({ method: "POST" })
  .middleware([housing])
  .validator(z.object({ ids: z.array(id).min(2).max(200) }))
  .handler(async ({ data, context }) => {
    const actor = actorOf(context.user)
    const result = await db.transaction(async (tx) => {
      await lockPlacement(tx)
      const all = await withBundles(tx, data.ids)
      const people = await tx
        .select()
        .from(housingPeople)
        .where(inArray(housingPeople.id, all))
        .for("update")
      if (people.length < 2) throw new Error("Välj minst två personer.")
      const bundle = Math.min(...people.map((p) => p.id))
      const home =
        data.ids
          .map((pid) => people.find((p) => p.id === pid)?.houseId)
          .find((h) => h != null) ?? null
      const moved = people.filter((p) => p.houseId !== home && home !== null)
      const rows = await tx
        .update(housingPeople)
        .set({
          bundle,
          ...(home !== null && { houseId: home }),
          updatedAt: new Date(),
        })
        .where(inArray(housingPeople.id, all))
        .returning()
      const summary = `Satte ihop ${listNames(people.map((p) => p.name))}${moved.length ? " (flyttade ihop dem)" : ""}`
      const version = await record(tx, actor, "link", summary, {
        ids: all,
        bundle,
      })
      return { version, summary, people: rows.map(toPerson) }
    })
    await broadcast({
      version: result.version,
      by: actor,
      kind: "link",
      summary: result.summary,
      upsert: { people: result.people },
    })
  })

/** Takes people out of their together-group; they can then move alone. */
export const unlinkPeople = createServerFn({ method: "POST" })
  .middleware([housing])
  .validator(z.object({ ids }))
  .handler(async ({ data, context }) => {
    const actor = actorOf(context.user)
    const result = await db.transaction(async (tx) => {
      await lockPlacement(tx)
      const rows = await tx
        .update(housingPeople)
        .set({ bundle: null, updatedAt: new Date() })
        .where(inArray(housingPeople.id, data.ids))
        .returning()
      const alone = await tidyBundles(tx)
      const summary = `Delade på ${listNames(rows.map((p) => p.name))}`
      const version = await record(tx, actor, "link", summary, {
        ids: data.ids,
      })
      return { version, summary, people: rows.map(toPerson), alone }
    })
    await broadcast({
      version: result.version,
      by: actor,
      kind: "link",
      summary: result.summary,
      upsert: { people: [...result.people, ...result.alone] },
    })
  })

/**
 * Your stars and a line on a house; one each, replaced every time. Both
 * empty takes it back.
 */
export const reviewHouse = createServerFn({ method: "POST" })
  .middleware([housing])
  .validator(
    z.object({
      houseId: id,
      /** Left out: kept as it is (stars and words are saved separately). */
      rating: z.number().int().min(1).max(5).nullable().optional(),
      text: z.string().max(1000).optional(),
    })
  )
  .handler(async ({ data, context }) => {
    const actor = actorOf(context.user)
    const text = data.text?.trim()
    const result = await db.transaction(async (tx) => {
      const [house] = await tx
        .select({ name: housingHouses.name })
        .from(housingHouses)
        .where(eq(housingHouses.id, data.houseId))
      if (!house) throw new Error("Boendet finns inte längre.")
      const mine = and(
        eq(housingReviews.houseId, data.houseId),
        eq(housingReviews.kthid, actor.kthid)
      )
      const [before] = await tx
        .select()
        .from(housingReviews)
        .where(mine)
        .for("update")
      const rating =
        data.rating === undefined ? (before?.rating ?? null) : data.rating
      const words = text ?? before?.text ?? ""
      if (rating === null && !words) {
        if (!before) return null
        await tx.delete(housingReviews).where(mine)
        const summary = `Tog tillbaka sitt omdöme om ${house.name}`
        const version = await record(tx, actor, "review", summary, {
          house: data.houseId,
        })
        return { version, summary, upsert: [], remove: [before.id] }
      }
      if (before && before.rating === rating && before.text === words)
        return null
      // Only what was sent is written, so two saves at once both count.
      const [row] = await tx
        .insert(housingReviews)
        .values({
          houseId: data.houseId,
          kthid: actor.kthid,
          name: actor.name,
          rating,
          text: words,
        })
        .onConflictDoUpdate({
          target: [housingReviews.houseId, housingReviews.kthid],
          set: {
            name: actor.name,
            ...(data.rating !== undefined && { rating: data.rating }),
            ...(text !== undefined && { text }),
            updatedAt: new Date(),
          },
        })
        .returning()
      const summary =
        row.rating !== null && row.rating !== before?.rating
          ? `Gav ${house.name} ${row.rating} av 5`
          : `Skrev om ${house.name}`
      const version = await record(tx, actor, "review", summary, {
        house: data.houseId,
        rating: row.rating,
      })
      return { version, summary, upsert: [toReview(row)], remove: [] }
    })
    if (!result) return
    await broadcast({
      version: result.version,
      by: actor,
      kind: "review",
      summary: result.summary,
      upsert: { reviews: result.upsert },
      remove: { reviews: result.remove },
    })
  })

/** Picks the KTH account (face) for a person, or none. */
export const setFace = createServerFn({ method: "POST" })
  .middleware([housing])
  .validator(
    z.object({
      id,
      kthid: z
        .string()
        .trim()
        .toLowerCase()
        .regex(/^[a-z0-9]{2,16}$/)
        .nullable(),
    })
  )
  .handler(async ({ data, context }) => {
    const actor = actorOf(context.user)
    const result = await db.transaction(async (tx) => {
      const [row] = await tx
        .update(housingPeople)
        .set({
          kthid: data.kthid,
          kthidStatus: data.kthid ? "confirmed" : "none",
          updatedAt: new Date(),
        })
        .where(eq(housingPeople.id, data.id))
        .returning()
      if (!row) throw new Error("Personen finns inte längre.")
      const summary = data.kthid
        ? `Valde ansikte för ${row.name}`
        : `${row.name} har inget KTH-konto`
      const version = await record(tx, actor, "face", summary, { id: row.id })
      return { version, summary, person: toPerson(row) }
    })
    await broadcast({
      version: result.version,
      by: actor,
      kind: "face",
      summary: result.summary,
      upsert: { people: [result.person] },
    })
    return result.person
  })

/** Accepts the computer's face matches for these people. */
export const confirmFaces = createServerFn({ method: "POST" })
  .middleware([housing])
  .validator(z.object({ ids }))
  .handler(async ({ data, context }) => {
    const actor = actorOf(context.user)
    const result = await db.transaction(async (tx) => {
      const rows = await tx
        .update(housingPeople)
        .set({ kthidStatus: "confirmed" })
        .where(
          and(
            inArray(housingPeople.id, data.ids),
            eq(housingPeople.kthidStatus, "auto")
          )
        )
        .returning()
      const summary = `Godkände ${rows.length} ansikten`
      const version = await record(tx, actor, "face", summary, {})
      return { version, summary, people: rows.map(toPerson) }
    })
    await broadcast({
      version: result.version,
      by: actor,
      kind: "face",
      summary: result.summary,
      upsert: { people: result.people },
    })
  })

async function inBatches<T>(
  items: T[],
  size: number,
  run: (item: T) => Promise<void>
) {
  for (let i = 0; i < items.length; i += size)
    await Promise.all(items.slice(i, i + size).map(run))
}

/** Looks up faces for everyone not yet decided by a person. */
async function matchFacesFor(personIds: number[] | null, actor: Actor) {
  if (!facesAvailable()) return { found: 0, looked: 0 }
  const rows = await db
    .select()
    .from(housingPeople)
    .where(
      personIds
        ? inArray(housingPeople.id, personIds)
        : and(isNull(housingPeople.kthidStatus), isNull(housingPeople.kthid))
    )
  let found = 0
  const changed: number[] = []
  await inBatches(rows, 4, async (person) => {
    if (person.kthidStatus === "confirmed" || person.kthidStatus === "none")
      return
    const match = await findFace(person.name, person.year).catch((error) => {
      console.error("Face lookup failed", person.id, error)
      return null
    })
    if (!match) return
    // Someone may have picked their face by hand while this was looking.
    const [saved] = await db
      .update(housingPeople)
      .set({
        kthid: match.kthid,
        kthidStatus: match.status,
        kthidCandidates: match.candidates,
      })
      .where(
        and(
          eq(housingPeople.id, person.id),
          or(
            isNull(housingPeople.kthidStatus),
            eq(housingPeople.kthidStatus, "auto")
          )
        )
      )
      .returning({ id: housingPeople.id })
    if (!saved) return
    if (match.kthid) found++
    changed.push(person.id)
  })
  if (changed.length) {
    const summary = `Hittade ${found} av ${rows.length} ansikten`
    const version = await db.transaction((tx) =>
      record(tx, actor, "face", summary, {})
    )
    // In chunks, so each fits through NOTIFY.
    const people = await readPeople(changed)
    for (let i = 0; i < people.length; i += 15)
      await broadcast({
        version,
        by: actor,
        kind: "face",
        summary,
        upsert: { people: people.slice(i, i + 15) },
      })
  }
  return { found, looked: rows.length }
}

/** Finds faces (KTH accounts) for people by name. */
export const matchFaces = createServerFn({ method: "POST" })
  .middleware([housing])
  .validator(z.object({ ids: ids.optional() }))
  .handler(async ({ data, context }) => {
    if (!facesAvailable())
      throw new Error("Ansikten går bara att hämta på den riktiga sajten.")
    return matchFacesFor(data.ids ?? null, actorOf(context.user))
  })

/** Fetches photos and facts from SkiStar for some houses. */
async function refreshSkistarFor(houseIds: number[], actor: Actor) {
  const rows = await db
    .select({
      id: housingHouses.id,
      url: housingHouses.url,
      name: housingHouses.name,
    })
    .from(housingHouses)
    .where(inArray(housingHouses.id, houseIds))
  await inBatches(rows, 3, async (row) => {
    const { status, info, listingUrl } = await fetchSkistar(row.url, row.name)
    const [updated] = await db
      .update(housingHouses)
      .set({
        skistarStatus: status,
        skistarFetchedAt: new Date(),
        // Found the apartment's own listing from its building's page.
        ...(listingUrl && { url: listingUrl }),
        // A failed fetch keeps what we had.
        ...(status !== "failed" && { skistar: info }),
        // SkiStar's name for the building beats the guess from the name.
        ...(info?.building && { building: info.building }),
      })
      .where(eq(housingHouses.id, row.id))
      .returning({ id: housingHouses.id })
    if (!updated) return
    const [house] = await readHouses([row.id])
    // Deleted while SkiStar was answering.
    if (!house) return
    await broadcast({
      version: await readVersion(),
      by: actor,
      kind: "skistar",
      summary: `Hämtade ${house.name} från SkiStar`,
      upsert: { houses: [house] },
    })
  })
}

/** Fetches SkiStar photos and facts again (for all houses by default). */
export const refreshSkistar = createServerFn({ method: "POST" })
  .middleware([housing])
  .validator(z.object({ ids: ids.optional() }))
  .handler(async ({ data, context }) => {
    const houseIds =
      data.ids ??
      (await db.select({ id: housingHouses.id }).from(housingHouses)).map(
        (h) => h.id
      )
    await refreshSkistarFor(houseIds, actorOf(context.user))
    return { count: houseIds.length }
  })

const columnPlan = z.object({
  role: z.enum([
    "skip",
    "field",
    "name",
    "code",
    "beds",
    "url",
    "address",
    "building",
    "notes",
    "size",
    "info",
    "tags",
    "year",
    "time",
    "wish",
    "wishText",
  ]),
  fieldName: z.string().trim().max(60),
  fieldKind: z.enum(["bool", "number", "choice", "text"]),
})

/**
 * Imports a sheet. Houses match on SkiStar number or name, people on name;
 * matches are updated and the rest added. Nothing missing from the sheet is
 * removed, and placements are never touched. For form answers, `links` says
 * who each row is (a person's id, `new`, or `skip`); a later answer from the
 * same person replaces their earlier wishes.
 */
export const importTable = createServerFn({ method: "POST" })
  .middleware([housing])
  .validator(
    z.object({
      kind: z.enum(["houses", "people", "responses"]),
      filename: z.string().max(200).optional(),
      headers: z.array(z.string().max(500)).max(60),
      rows: z.array(z.array(z.string().max(20_000)).max(60)).max(3000),
      columns: z.array(columnPlan).max(60),
      links: z
        .array(z.union([id, z.literal("new"), z.literal("skip")]))
        .optional(),
    })
  )
  .handler(async ({ data, context }) => {
    const actor = actorOf(context.user)
    const cols = (role: string) =>
      data.columns.flatMap((c, i) => (c.role === role ? [i] : []))
    const one = (role: string) => cols(role)[0]
    const cell = (row: string[], i: number | undefined) =>
      i === undefined ? "" : (row[i] ?? "").trim()
    const entity = data.kind === "houses" ? "house" : "person"

    const result = await db.transaction(async (tx) => {
      // Staben's own fields from the sheet's extra columns.
      const existingFields = await tx
        .select()
        .from(housingFields)
        .where(eq(housingFields.entity, entity))
      const fieldIds = new Map<number, number>()
      for (const i of cols("field")) {
        const plan = data.columns[i]
        const name = plan.fieldName || data.headers[i]
        let field = existingFields.find(
          (f) => normalizeName(f.name) === normalizeName(name)
        )
        if (!field) {
          const options =
            plan.fieldKind === "choice"
              ? choicesOf(data.rows.map((r) => r[i] ?? ""))
              : []
          ;[field] = await tx
            .insert(housingFields)
            .values({
              entity,
              name,
              kind: plan.fieldKind,
              options,
              color:
                MARKER_COLORS[existingFields.length % MARKER_COLORS.length],
              onCard: plan.fieldKind === "bool" || plan.fieldKind === "choice",
              position: existingFields.length,
            })
            .returning()
          existingFields.push(field)
        } else if (field.kind === "choice") {
          const options = choicesOf([
            ...field.options,
            ...data.rows.map((r) => r[i] ?? ""),
          ])
          if (options.length !== field.options.length)
            await tx
              .update(housingFields)
              .set({ options })
              .where(eq(housingFields.id, field.id))
        }
        fieldIds.set(i, field.id)
      }
      const fieldsOf = (row: string[]) => {
        const values: Record<string, FieldValue> = {}
        for (const [i, fieldId] of fieldIds) {
          const field = existingFields.find((f) => f.id === fieldId)
          if (!field) continue
          let value = toFieldValue(field.kind, row[i] ?? "")
          // "ja" is the option "Ja".
          if (field.kind === "choice" && typeof value === "string") {
            const typed = value.toLowerCase()
            value =
              field.options.find((o) => o.toLowerCase() === typed) ?? value
          }
          if (value !== null) values[fieldId] = value
        }
        return values
      }

      let created = 0
      let updated = 0
      const skistarIds: number[] = []
      const newPeople: number[] = []

      if (data.kind === "houses") {
        const houses = await tx.select().from(housingHouses)
        const hasInfo = cols("info").length > 0 || one("size") !== undefined
        for (const row of data.rows) {
          const name = cell(row, one("name"))
          if (!name) continue
          const code = cell(row, one("code")) || null
          const bedsCell = cell(row, one("beds"))
          const url = firstUrl(cell(row, one("url")))
          // Empty cells (or no such column) keep what the house has.
          const values = {
            name,
            ...(code && { code }),
            ...(bedsCell && parseBeds(bedsCell)),
            ...(url && { url }),
            ...(cell(row, one("address")) && {
              address: cell(row, one("address")),
            }),
            ...(cell(row, one("building")) && {
              building: cell(row, one("building")),
            }),
            ...(cell(row, one("notes")) && { notes: cell(row, one("notes")) }),
          }
          const fields = fieldsOf(row)
          // Size and the list's other info (pets, the sheet's own counts).
          const info: InfoLine[] = []
          const sizeCell = cell(row, one("size"))
          const size = sizeCell ? parseNumber(sizeCell) : null
          if (sizeCell && size === null)
            info.push(
              ...infoFrom(data.headers[one("size") ?? 0], sizeCell, {
                name,
                beds: bedsCell,
              })
            )
          for (const i of cols("info"))
            info.push(
              ...infoFrom(data.headers[i], cell(row, i), {
                name,
                beds: bedsCell,
              })
            )
          const facts = {
            ...(size !== null && { size }),
            // The list's info replaces what an earlier import of it said.
            ...(hasInfo && { info }),
          }
          const match = houses.find(
            (h) =>
              (code && h.code && normalizeKey(h.code) === normalizeKey(code)) ||
              normalizeKey(h.name) === normalizeKey(name)
          )
          if (match) {
            const [saved] = await tx
              .update(housingHouses)
              .set({
                ...values,
                fields: sql`${housingHouses.fields} || ${JSON.stringify(fields)}::jsonb`,
                facts: sql`${housingHouses.facts} || ${JSON.stringify(facts)}::jsonb`,
                ...(url &&
                  url !== match.url && { skistarStatus: "pending" as const }),
                updatedAt: new Date(),
              })
              .where(eq(housingHouses.id, match.id))
              .returning()
            updated++
            if (saved.skistarStatus === "pending") skistarIds.push(saved.id)
          } else {
            const [saved] = await tx
              .insert(housingHouses)
              .values({
                ...values,
                building: values.building ?? buildingFromName(name),
                fields,
                facts,
                skistarStatus: url ? "pending" : "none",
              })
              .returning()
            houses.push(saved)
            created++
            if (url) skistarIds.push(saved.id)
          }
        }
      }

      // Someone new who's in the file twice is still one person.
      const added = new Map<string, typeof housingPeople.$inferSelect>()
      if (data.kind === "people") {
        const people = await tx.select().from(housingPeople)
        for (const [r, row] of data.rows.entries()) {
          const name = cell(row, one("name"))
          const link = data.links?.[r]
          if (!name || link === "skip") continue
          const year = cell(row, one("year"))
          const notes = cell(row, one("notes"))
          const fields = fieldsOf(row)
          const tags = cols("tags").flatMap((i) => parseTags(cell(row, i)))
          const match =
            typeof link === "number"
              ? people.find((p) => p.id === link)
              : link === "new"
                ? added.get(normalizeName(name))
                : exactMatch(name, people, (p) => p.name)
          if (match) {
            await tx
              .update(housingPeople)
              .set({
                ...(year && { year }),
                ...(notes && { notes }),
                fields: sql`${housingPeople.fields} || ${JSON.stringify(fields)}::jsonb`,
                updatedAt: new Date(),
              })
              .where(eq(housingPeople.id, match.id))
            if (tags.length) await retag(tx, [match.id], tags, [])
            updated++
          } else {
            const [saved] = await tx
              .insert(housingPeople)
              .values({ name, year, notes, fields })
              .returning()
            if (tags.length) await retag(tx, [saved.id], tags, [])
            people.push(saved)
            added.set(normalizeName(name), saved)
            newPeople.push(saved.id)
            created++
          }
        }
      }

      if (data.kind === "responses") {
        const people = await tx.select().from(housingPeople)
        // The latest answer per person wins.
        const answers = new Map<number, { at: Date | null; row: string[] }>()
        for (const [r, row] of data.rows.entries()) {
          const name = cell(row, one("name"))
          let link = data.links?.[r]
          if (!name || link === "skip") continue
          if (link === undefined)
            link = exactMatch(name, people, (p) => p.name)?.id ?? "new"
          let personId: number
          const again = link === "new" && added.get(normalizeName(name))
          if (again) personId = again.id
          else if (link === "new") {
            const [saved] = await tx
              .insert(housingPeople)
              .values({ name, year: "" })
              .returning()
            people.push(saved)
            added.set(normalizeName(name), saved)
            newPeople.push(saved.id)
            personId = saved.id
            created++
          } else {
            if (!people.some((p) => p.id === link)) continue
            personId = link
          }
          const at = parseTime(cell(row, one("time")))
          const prev = answers.get(personId)
          if (!prev?.at || !at || at >= prev.at)
            answers.set(personId, { at, row })
        }
        for (const [personId, { at, row }] of answers) {
          const person = people.find((p) => p.id === personId)
          // An older export (or the same one again) doesn't replace an answer.
          if (person?.respondedAt && at && at <= person.respondedAt) continue
          // Choices already made about a name ("Kalle" is Karl, "NLG" is a
          // group) carry over when the same name is written again.
          const decided = new Map(
            (
              await tx
                .delete(housingWishes)
                .where(
                  and(
                    eq(housingWishes.personId, personId),
                    ne(housingWishes.raw, "")
                  )
                )
                .returning()
            )
              .filter((w) => w.status === "confirmed" || w.status === "ignored")
              .map((w) => [normalizeName(w.raw), w])
          )
          const raws = cols("wish").flatMap((i) => splitNames(cell(row, i)))
          const seen = new Set<string>()
          const unique = raws.filter((raw) => {
            const key = normalizeName(raw)
            if (seen.has(key)) return false
            seen.add(key)
            return true
          })
          if (unique.length)
            await tx.insert(housingWishes).values(
              unique.map((raw, position) => {
                const before = decided.get(normalizeName(raw))
                return {
                  personId,
                  raw,
                  position,
                  ...(before && {
                    status: before.status,
                    targetId: before.targetId,
                  }),
                }
              })
            )
          const wishText = cols("wishText")
            .map((i) => cell(row, i))
            .filter(Boolean)
            .join("\n")
          await tx
            .update(housingPeople)
            .set({
              wishText,
              respondedAt: at,
              fields: sql`${housingPeople.fields} || ${JSON.stringify(fieldsOf(row))}::jsonb`,
              updatedAt: new Date(),
            })
            .where(eq(housingPeople.id, personId))
          const tags = cols("tags").flatMap((i) => parseTags(cell(row, i)))
          if (tags.length) await retag(tx, [personId], tags, [])
          updated++
        }
      }

      await matchOpenWishes(tx)
      const what = {
        houses: "boenden",
        people: "deltagare",
        responses: "formulärsvar",
      }[data.kind]
      const summary = `Importerade ${what}${data.filename ? ` från ${data.filename}` : ""}: ${created} nya, ${updated} uppdaterade`
      const version = await record(tx, actor, "import", summary, {
        kind: data.kind,
        created,
        updated,
      })
      return { version, summary, created, updated, skistarIds, newPeople }
    })

    await broadcast({
      version: result.version,
      by: actor,
      kind: "import",
      summary: result.summary,
      reload: true,
    })
    // Slow lookups run after answering; their results stream in.
    if (result.skistarIds.length)
      void refreshSkistarFor(result.skistarIds, actor).catch((error) =>
        console.error("SkiStar refresh failed", error)
      )
    if (result.newPeople.length && facesAvailable())
      void matchFacesFor(result.newPeople, actor).catch((error) =>
        console.error("Face matching failed", error)
      )
    return {
      created: result.created,
      updated: result.updated,
      skistar: result.skistarIds.length,
    }
  })

/**
 * Starts over: `placements` makes everyone unplaced; `everything` deletes
 * all people, houses, wishes and fields (for after the trip).
 */
export const resetBoard = createServerFn({ method: "POST" })
  .middleware([housing])
  .validator(z.object({ what: z.enum(["placements", "everything"]) }))
  .handler(async ({ data, context }) => {
    const actor = actorOf(context.user)
    const version = await db.transaction(async (tx) => {
      if (data.what === "placements") {
        await tx
          .update(housingPeople)
          .set({ houseId: null, placedAt: null, placedBy: null })
        return record(tx, actor, "reset", "Gjorde alla oplacerade")
      }
      await tx.delete(housingWishes)
      await tx.delete(housingDocuments)
      await tx.delete(housingPeople)
      await tx.delete(housingHouses)
      await tx.delete(housingFields)
      // The log names people too, so it goes as well.
      await tx
        .delete(housingEvents)
        .where(notInArray(housingEvents.kind, ["reset"]))
      return record(tx, actor, "reset", "Raderade allt på tavlan")
    })
    await broadcast({
      version,
      by: actor,
      kind: "reset",
      summary:
        data.what === "placements"
          ? "Gjorde alla oplacerade"
          : "Raderade allt på tavlan",
      reload: true,
    })
  })
