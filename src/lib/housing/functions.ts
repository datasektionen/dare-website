import { createServerFn } from "@tanstack/react-start"
import { and, eq, inArray, isNull, notInArray, sql } from "drizzle-orm"
import { z } from "zod"
import { db } from "@/db"
import {
  housingDocuments,
  housingEvents,
  housingFields,
  housingHouses,
  housingPeople,
  housingReviews,
  housingSheet,
  housingWishes,
} from "@/db/schema"
import { requireFeature } from "@/lib/settings/functions"
import {
  broadcast,
  readBoard,
  readHistory,
  readHouses,
  readPeople,
  record,
  toField,
  toPerson,
  toReview,
  toWish,
} from "./board.server"
import { facesAvailable } from "./faces.server"
import { listNames } from "./names"
import {
  importRows,
  lockPlacement,
  matchFacesFor,
  matchOpenWishes,
  refreshSkistarFor,
  retag,
  tidyBundles,
  withBundles,
} from "./ops.server"
import {
  linkSheet,
  setSheetAlias,
  sheetInfo,
  unlinkSheet,
} from "./sheet.server"
import { buildingFromName } from "./table"
import {
  type Actor,
  type Board,
  type BoardPatch,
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

/** Finds faces (KTH accounts) for people by name. */
export const matchFaces = createServerFn({ method: "POST" })
  .middleware([housing])
  .validator(z.object({ ids: ids.optional() }))
  .handler(async ({ data, context }) => {
    if (!facesAvailable())
      throw new Error("Ansikten går bara att hämta på den riktiga sajten.")
    return matchFacesFor(data.ids ?? null, actorOf(context.user))
  })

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
  .handler(({ data, context }) => importRows(data, actorOf(context.user)))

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
        // The sheet has the say: its placements come back at the next sync.
        await tx.delete(housingSheet).where(eq(housingSheet.key, "placements"))
        return record(tx, actor, "reset", "Gjorde alla oplacerade")
      }
      await tx.delete(housingSheet)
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

/** The Google Sheet: its script's token, last sync and names to link. */
export const getSheetLink = createServerFn({ method: "GET" })
  .middleware([housing])
  .handler(() => sheetInfo())

/** Makes the token the sheet's script signs in with. */
export const linkSheetScript = createServerFn({ method: "POST" })
  .middleware([housing])
  .handler(({ context }) => linkSheet(actorOf(context.user)))

/** Stops the sync: the script's token no longer works. */
export const unlinkSheetScript = createServerFn({ method: "POST" })
  .middleware([housing])
  .handler(() => unlinkSheet())

/**
 * Who a name in the sheet is ("Bert", "Kungen"), from the next sync on:
 * a person, 0 for not a person ("stab"), or null to forget it.
 */
export const setSheetName = createServerFn({ method: "POST" })
  .middleware([housing])
  .validator(
    z.object({
      name: z.string().trim().min(1).max(200),
      personId: z.number().int().min(0).nullable(),
    })
  )
  .handler(({ data }) => setSheetAlias(data.name, data.personId))
