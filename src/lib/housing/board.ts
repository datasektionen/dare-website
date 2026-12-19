import type { Board, BoardPatch, House, Person, Review, Wish } from "./types"

/*
 * The board in the browser: applying live changes, and what the cards show
 * (who's where, whose wishes are met). Pure functions, shared by the page
 * and the tests.
 */

function merge<T extends { id: number }>(
  list: T[],
  upsert: T[] | undefined,
  remove: number[] | undefined
): T[] {
  if (!upsert?.length && !remove?.length) return list
  const gone = new Set(remove)
  const byId = new Map(upsert?.map((item) => [item.id, item]))
  const out: T[] = []
  for (const item of list) {
    if (gone.has(item.id)) continue
    const next = byId.get(item.id)
    out.push(next ?? item)
    byId.delete(item.id)
  }
  for (const item of byId.values()) if (!gone.has(item.id)) out.push(item)
  return out
}

/** The board with a live change applied. */
export function applyPatch(board: Board, patch: BoardPatch): Board {
  const { upsert, remove } = patch
  const removedPeople = new Set(remove?.people)
  let wishes = merge(board.wishes, upsert?.wishes, remove?.wishes)
  if (removedPeople.size)
    wishes = wishes.filter((w) => !removedPeople.has(w.personId))
  return {
    version: Math.max(board.version, patch.version),
    houses: merge(board.houses, upsert?.houses, remove?.houses),
    people: merge(board.people, upsert?.people, remove?.people),
    wishes,
    fields: merge(board.fields, upsert?.fields, remove?.fields),
    reviews: remove?.houses?.length
      ? merge(board.reviews, upsert?.reviews, remove.reviews).filter(
          (r) => !remove.houses?.includes(r.houseId)
        )
      : merge(board.reviews, upsert?.reviews, remove?.reviews),
  }
}

/** The board with people moved, before the server has confirmed it. */
export function movePeopleLocally(
  board: Board,
  ids: number[],
  houseId: number | null
): Board {
  const moving = new Set(ids)
  return {
    ...board,
    people: board.people.map((p) => (moving.has(p.id) ? { ...p, houseId } : p)),
  }
}

/** Wishes that point at a person (matched automatically or by hand). */
export function isMatched(wish: Wish): wish is Wish & { targetId: number } {
  return (
    wish.targetId !== null &&
    (wish.status === "auto" || wish.status === "confirmed")
  )
}

export type WishState = "none" | "all" | "some" | "nothing"

export type PersonInfo = {
  /** People they wished for (matched). */
  wants: number[]
  /** People who wished for them. */
  wantedBy: number[]
  /** Those who want each other. */
  mutual: number[]
  /** How many of `wants` live in the same house. */
  met: number
  /** Wishes not yet matched to anyone. */
  open: number
  state: WishState
}

export type HouseInfo = {
  people: Person[]
  /** Beds in use: ordinary first, then extra. */
  usedBeds: number
  usedExtra: number
  over: number
  free: number
  /** Wishes met inside the house, out of wishes its people have. */
  met: number
  wished: number
  /** Staben's reviews, newest first, and their average stars. */
  reviews: Review[]
  rating: number | null
}

export type Derived = {
  person: Map<number, PersonInfo>
  house: Map<number, HouseInfo>
  unplaced: Person[]
  peopleById: Map<number, Person>
  housesById: Map<number, House>
  /** People linked to live together, by bundle (two or more each). */
  bundles: Map<number, number[]>
  /** Every tag in use, with how many have it, most used first. */
  tags: [string, number][]
}

/** What the cards show, worked out once per board change. */
export function derive(board: Board): Derived {
  const peopleById = new Map(board.people.map((p) => [p.id, p]))
  const housesById = new Map(board.houses.map((h) => [h.id, h]))
  const wants = new Map<number, Set<number>>()
  const wantedBy = new Map<number, Set<number>>()
  const open = new Map<number, number>()
  for (const wish of board.wishes) {
    if (!peopleById.has(wish.personId)) continue
    if (isMatched(wish) && peopleById.has(wish.targetId)) {
      if (wish.targetId === wish.personId) continue
      const set = wants.get(wish.personId) ?? new Set()
      set.add(wish.targetId)
      wants.set(wish.personId, set)
      const back = wantedBy.get(wish.targetId) ?? new Set()
      back.add(wish.personId)
      wantedBy.set(wish.targetId, back)
    } else if (wish.status === "open" && wish.raw) {
      open.set(wish.personId, (open.get(wish.personId) ?? 0) + 1)
    }
  }

  const person = new Map<number, PersonInfo>()
  for (const p of board.people) {
    const w = [...(wants.get(p.id) ?? [])]
    const by = [...(wantedBy.get(p.id) ?? [])]
    const met =
      p.houseId === null
        ? 0
        : w.filter((id) => peopleById.get(id)?.houseId === p.houseId).length
    const state: WishState = !w.length
      ? "none"
      : met === w.length
        ? "all"
        : met > 0
          ? "some"
          : "nothing"
    person.set(p.id, {
      wants: w,
      wantedBy: by,
      mutual: w.filter((id) => by.includes(id)),
      met,
      open: open.get(p.id) ?? 0,
      state,
    })
  }

  const house = new Map<number, HouseInfo>()
  for (const h of board.houses)
    house.set(h.id, {
      people: [],
      usedBeds: 0,
      usedExtra: 0,
      over: 0,
      free: h.beds + h.extraBeds,
      met: 0,
      wished: 0,
      reviews: [],
      rating: null,
    })
  for (const r of board.reviews) house.get(r.houseId)?.reviews.unshift(r)
  for (const info of house.values()) {
    const stars = info.reviews.flatMap((r) => (r.rating ? [r.rating] : []))
    if (stars.length)
      info.rating = stars.reduce((a, b) => a + b, 0) / stars.length
  }
  const unplaced: Person[] = []
  for (const p of board.people) {
    const info = p.houseId === null ? undefined : house.get(p.houseId)
    if (!info) {
      unplaced.push(p)
      continue
    }
    info.people.push(p)
    const pi = person.get(p.id)
    if (pi) {
      info.met += pi.met
      info.wished += pi.wants.length
    }
  }
  for (const h of board.houses) {
    const info = house.get(h.id)
    if (!info) continue
    const n = info.people.length
    info.usedBeds = Math.min(n, h.beds)
    info.usedExtra = Math.min(Math.max(n - h.beds, 0), h.extraBeds)
    info.over = Math.max(n - h.beds - h.extraBeds, 0)
    info.free = Math.max(h.beds + h.extraBeds - n, 0)
  }
  const bundles = new Map<number, number[]>()
  const tagCounts = new Map<string, number>()
  for (const p of board.people) {
    if (p.bundle !== null)
      bundles.set(p.bundle, [...(bundles.get(p.bundle) ?? []), p.id])
    for (const t of p.tags) tagCounts.set(t, (tagCounts.get(t) ?? 0) + 1)
  }
  for (const [key, members] of bundles)
    if (members.length < 2) bundles.delete(key)
  const tags = [...tagCounts].sort(
    ([a, x], [b, y]) => y - x || a.localeCompare(b, "sv")
  )
  return { person, house, unplaced, peopleById, housesById, bundles, tags }
}

/** Who moves with `id`: everyone linked to live with them, or just them. */
export function together(id: number, derived: Derived): number[] {
  const bundle = derived.peopleById.get(id)?.bundle
  return (bundle != null && derived.bundles.get(bundle)) || [id]
}

/** `ids` and everyone linked to live with them. */
export function withBundles(ids: number[], derived: Derived): number[] {
  return [...new Set(ids.flatMap((id) => together(id, derived)))]
}

/**
 * Everyone connected to `id` through matched wishes (either way), among
 * `candidates`: their friend group, to pick up and move together.
 */
export function friendGroup(
  id: number,
  derived: Derived,
  candidates: Set<number>
): number[] {
  const seen = new Set([id])
  const queue = [id]
  while (queue.length) {
    const current = queue.shift() as number
    const info = derived.person.get(current)
    if (!info) continue
    for (const next of [...info.wants, ...info.wantedBy]) {
      if (seen.has(next) || !candidates.has(next)) continue
      seen.add(next)
      queue.push(next)
    }
  }
  return [...seen]
}

/**
 * Splits people into friend gangs that could share a house: pairs who want
 * each other join first, then one-way wishes, and a gang never grows past
 * `maxSize`. (Following every wish would chain half the trip together.)
 */
export function gangs(
  ids: number[],
  derived: Derived,
  maxSize: number,
  only: "all" | "mutual" = "all"
): number[][] {
  const inside = new Set(ids)
  const parent = new Map(ids.map((id) => [id, id]))
  const size = new Map(ids.map((id) => [id, 1]))
  const root = (id: number): number => {
    let r = id
    while (parent.get(r) !== r) r = parent.get(r) as number
    parent.set(id, r)
    return r
  }
  const edges: { a: number; b: number; weight: number }[] = []
  // People linked to live together are always in the same gang.
  for (const members of derived.bundles.values()) {
    const here = members.filter((m) => inside.has(m))
    for (const m of here.slice(1)) edges.push({ a: here[0], b: m, weight: 3 })
  }
  for (const id of ids) {
    const info = derived.person.get(id)
    if (!info) continue
    for (const other of info.wants) {
      if (!inside.has(other)) continue
      const mutual = info.wantedBy.includes(other)
      if (only === "mutual" && !mutual) continue
      // Each mutual pair once, as the stronger link.
      if (mutual && other < id) continue
      edges.push({ a: id, b: other, weight: mutual ? 2 : 1 })
    }
  }
  edges.sort((x, y) => y.weight - x.weight || x.a - y.a || x.b - y.b)
  for (const { a, b, weight } of edges) {
    const ra = root(a)
    const rb = root(b)
    if (ra === rb) continue
    const merged = (size.get(ra) ?? 1) + (size.get(rb) ?? 1)
    if (merged > maxSize && weight < 3) continue
    parent.set(rb, ra)
    size.set(ra, merged)
  }
  const groups = new Map<number, number[]>()
  for (const id of ids) {
    const r = root(id)
    groups.set(r, [...(groups.get(r) ?? []), id])
  }
  return [...groups.values()]
}

/**
 * People who wished for each other and aren't linked yet, as groups to link
 * so they always live together: pairs, or a few who all chose each other
 * (never more than `maxSize`).
 */
export function mutualGroups(derived: Derived, maxSize: number): number[][] {
  const ids = [...derived.person.keys()].filter(
    (id) => (derived.person.get(id)?.mutual.length ?? 0) > 0
  )
  return gangs(ids, derived, maxSize, "mutual").filter((group) => {
    if (group.length < 2) return false
    const bundles = new Set(
      group.map((id) => derived.peopleById.get(id)?.bundle ?? null)
    )
    // Already linked as one group: nothing to suggest.
    return !(bundles.size === 1 && !bundles.has(null))
  })
}
