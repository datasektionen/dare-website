import { asc, desc, getTableColumns, inArray, max, sql } from "drizzle-orm"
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
import { publish } from "./bus.server"
import type {
  Actor,
  Board,
  BoardPatch,
  Field,
  House,
  HouseDocument,
  MarkerColor,
  Person,
  Review,
  Wish,
} from "./types"

/* Reading the board, and recording and sending out changes to it. */

type HouseRow = typeof housingHouses.$inferSelect
type PersonRow = typeof housingPeople.$inferSelect
type WishRow = typeof housingWishes.$inferSelect
type FieldRow = typeof housingFields.$inferSelect
type ReviewRow = typeof housingReviews.$inferSelect

export function toHouse(row: HouseRow, documents: HouseDocument[] = []): House {
  return {
    id: row.id,
    code: row.code,
    name: row.name,
    building: row.building,
    beds: row.beds,
    extraBeds: row.extraBeds,
    url: row.url,
    address: row.address,
    details: row.details,
    facts: row.facts,
    documents,
    notes: row.notes,
    fields: row.fields,
    skistar: row.skistar,
    skistarStatus: row.skistarStatus,
  }
}

export function toPerson(row: PersonRow): Person {
  return {
    id: row.id,
    name: row.name,
    year: row.year,
    houseId: row.houseId,
    kthid: row.kthid,
    kthidStatus: row.kthidStatus,
    kthidCandidates: row.kthidCandidates,
    wishText: row.wishText,
    respondedAt: row.respondedAt?.toISOString() ?? null,
    notes: row.notes,
    fields: row.fields,
    tags: row.tags,
    bundle: row.bundle,
    placedBy: row.placedBy,
  }
}

export function toWish(row: WishRow): Wish {
  return {
    id: row.id,
    personId: row.personId,
    raw: row.raw,
    targetId: row.targetId,
    status: row.status,
    position: row.position,
  }
}

export function toField(row: FieldRow): Field {
  return {
    id: row.id,
    entity: row.entity,
    name: row.name,
    kind: row.kind,
    options: row.options,
    color: row.color as MarkerColor,
    onCard: row.onCard,
    position: row.position,
  }
}

export function toReview(row: ReviewRow): Review {
  return {
    id: row.id,
    houseId: row.houseId,
    kthid: row.kthid,
    name: row.name,
    rating: row.rating,
    text: row.text,
    updatedAt: row.updatedAt.toISOString(),
  }
}

/** Documents per house, without their contents. */
async function documentsOf(houseIds?: number[]) {
  const { content: _content, ...columns } = getTableColumns(housingDocuments)
  const rows = await db
    .select(columns)
    .from(housingDocuments)
    .where(houseIds ? inArray(housingDocuments.houseId, houseIds) : sql`true`)
    .orderBy(asc(housingDocuments.id))
  const byHouse = new Map<number, HouseDocument[]>()
  for (const d of rows) {
    const list = byHouse.get(d.houseId) ?? []
    list.push({ id: d.id, filename: d.filename, size: d.size })
    byHouse.set(d.houseId, list)
  }
  return byHouse
}

export async function readHouses(ids: number[]): Promise<House[]> {
  if (!ids.length) return []
  const [rows, docs] = await Promise.all([
    db.select().from(housingHouses).where(inArray(housingHouses.id, ids)),
    documentsOf(ids),
  ])
  return rows.map((r) => toHouse(r, docs.get(r.id)))
}

export async function readPeople(ids: number[]): Promise<Person[]> {
  if (!ids.length) return []
  const rows = await db
    .select()
    .from(housingPeople)
    .where(inArray(housingPeople.id, ids))
  return rows.map(toPerson)
}

export async function readVersion() {
  const [row] = await db
    .select({ v: max(housingEvents.id) })
    .from(housingEvents)
  return row?.v ?? 0
}

export async function readBoard(): Promise<Board> {
  const [version, houses, people, wishes, fields, docs, reviews] =
    await Promise.all([
      readVersion(),
      db.select().from(housingHouses).orderBy(asc(housingHouses.id)),
      db.select().from(housingPeople).orderBy(asc(housingPeople.name)),
      db
        .select()
        .from(housingWishes)
        .orderBy(asc(housingWishes.personId), asc(housingWishes.position)),
      db
        .select()
        .from(housingFields)
        .orderBy(asc(housingFields.position), asc(housingFields.id)),
      documentsOf(),
      db.select().from(housingReviews).orderBy(asc(housingReviews.updatedAt)),
    ])
  return {
    version,
    houses: houses.map((h) => toHouse(h, docs.get(h.id))),
    people: people.map(toPerson),
    wishes: wishes.map(toWish),
    fields: fields.map(toField),
    reviews: reviews.map(toReview),
  }
}

export type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0]

/** Logs a change (inside its transaction) and returns its version. */
export async function record(
  tx: Tx,
  actor: Actor,
  kind: string,
  summary: string,
  data: Record<string, unknown> = {}
) {
  const [row] = await tx
    .insert(housingEvents)
    .values({ by: actor.kthid, byName: actor.name, kind, summary, data })
    .returning({ id: housingEvents.id })
  return row.id
}

/** Sends a change to everyone with the board open. */
export async function broadcast(patch: BoardPatch) {
  await publish({ type: "patch", patch })
}

export async function readHistory(limit = 60) {
  return db
    .select()
    .from(housingEvents)
    .orderBy(desc(housingEvents.id))
    .limit(limit)
}
