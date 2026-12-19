import { and, eq, inArray, isNull, ne, or, sql } from "drizzle-orm"
import { db } from "@/db"
import {
  housingFields,
  housingHouses,
  housingPeople,
  housingWishes,
} from "@/db/schema"
import {
  broadcast,
  readHouses,
  readPeople,
  readVersion,
  record,
  type Tx,
  toPerson,
  toWish,
} from "./board.server"
import { facesAvailable, findFace } from "./faces.server"
import { exactMatch, normalizeKey, normalizeName, splitNames } from "./names"
import { fetchSkistar } from "./skistar.server"
import {
  buildingFromName,
  type ColumnPlan,
  choicesOf,
  firstUrl,
  type ImportKind,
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
  type FieldValue,
  MARKER_COLORS,
  type Person,
} from "./types"

/*
 * Board changes shared by the server functions and the sheet sync.
 */

/**
 * Moves, links and deletes take turns, so who's linked to whom can't change
 * halfway through someone else's move (and split linked people).
 */
export async function lockPlacement(tx: Tx) {
  await tx.execute(sql`select pg_advisory_xact_lock(2027, 1)`)
}

/** The people asked for, and everyone linked to live with them. */
export async function withBundles(tx: Tx, personIds: number[]) {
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
export async function tidyBundles(tx: Tx) {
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

/** Matches unmatched wishes whose text is exactly someone's name. */
export async function matchOpenWishes(tx: Tx) {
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

/** Tags as people already spell them ("nlg" becomes "NLG"), without repeats. */
export async function canonicalTags(tx: Tx, tags: string[]) {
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
export async function retag(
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

export async function inBatches<T>(
  items: T[],
  size: number,
  run: (item: T) => Promise<void>
) {
  for (let i = 0; i < items.length; i += size)
    await Promise.all(items.slice(i, i + size).map(run))
}

/** Looks up faces for everyone not yet decided by a person. */
export async function matchFacesFor(personIds: number[] | null, actor: Actor) {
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

/** Fetches photos and facts from SkiStar for some houses. */
export async function refreshSkistarFor(houseIds: number[], actor: Actor) {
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

export type ImportInput = {
  kind: ImportKind
  filename?: string
  headers: string[]
  rows: string[][]
  columns: ColumnPlan[]
  /** Per row: who it is, a new person, or left out (names not on the board). */
  links?: (number | "new" | "skip")[]
}

/** Adds and updates houses, people or form answers from a table. */
export async function importRows(data: ImportInput, actor: Actor) {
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
            color: MARKER_COLORS[existingFields.length % MARKER_COLORS.length],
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
          value = field.options.find((o) => o.toLowerCase() === typed) ?? value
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
}
