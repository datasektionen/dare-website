import { env } from "@/env"
import { nameScore, normalizeName, shortYear } from "./names"
import type { FaceCandidate, KthidStatus } from "./types"

/*
 * Finding everyone's KTH account by name, so the board can show their face
 * from rfinger (through /api/avatar). Uses SSO's internal search, which
 * matches parts of first and family names (case-insensitively, but not
 * ignoring accents). Only an exact name, ideally in the right year, is taken
 * without asking; the rest become candidates to pick from.
 */

type SsoUser = {
  kthid: string
  firstName?: string
  familyName?: string
  yearTag?: string
}

async function search(query: string, year?: string): Promise<SsoUser[]> {
  if (!env.SSO_API_URL || !query.trim()) return []
  const params = new URLSearchParams({ query: query.trim(), limit: "15" })
  if (year) params.set("year", year)
  const res = await fetch(`${env.SSO_API_URL}/api/search?${params}`, {
    signal: AbortSignal.timeout(5000),
  })
  if (!res.ok) throw new Error(`SSO search answered ${res.status}`)
  return (await res.json()) as SsoUser[]
}

/** Names without quoted nicknames, split into words. */
function words(name: string) {
  return name
    .replace(/[“”"'‘’«»][^“”"'‘’«»]*[“”"'‘’«»]/g, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean)
}

export type FaceMatch = {
  kthid: string | null
  status: KthidStatus | null
  candidates: FaceCandidate[]
}

/** Looks up a person's KTH account by their name and year. */
export async function findFace(name: string, year: string): Promise<FaceMatch> {
  const parts = words(name)
  if (!parts.length) return { kthid: null, status: null, candidates: [] }
  const first = parts[0]
  const last = parts[parts.length - 1]
  const yearTag = /^[A-Z]{1,3}-\d{2}$/.test(shortYear(year))
    ? shortYear(year)
    : undefined

  const found = new Map<string, SsoUser>()
  const add = (users: SsoUser[]) => {
    for (const u of users) if (u.kthid) found.set(u.kthid, u)
  }
  add(await search(parts.length > 1 ? `${first} ${last}` : first))
  if (!found.size && parts.length > 1) {
    // A different spelling or a missing middle name: try each name on its
    // own, within their year when we know it.
    add(await search(last, yearTag))
    if (!found.size) add(await search(first, yearTag))
  }

  const scored = [...found.values()]
    .map((u) => {
      const full = `${u.firstName ?? ""} ${u.familyName ?? ""}`.trim()
      let score = nameScore(name, full)
      if (yearTag && u.yearTag) score += u.yearTag === yearTag ? 0.05 : -0.05
      return { user: u, full, score }
    })
    .filter((c) => c.score >= 0.55)
    .sort((a, b) => b.score - a.score)

  const candidates = scored.slice(0, 6).map((c) => ({
    kthid: c.user.kthid,
    name: c.full || c.user.kthid,
    yearTag: c.user.yearTag || undefined,
  }))
  const [best, next] = scored
  const exact =
    best &&
    normalizeName(best.full) === normalizeName(parts.join(" ")) &&
    (!next || best.score - next.score >= 0.04)
  const nearCertain =
    best &&
    best.score >= 0.95 &&
    (!next || best.score - next.score >= 0.08) &&
    (!yearTag || best.user.yearTag === yearTag)
  if (exact || nearCertain)
    return { kthid: best.user.kthid, status: "auto", candidates }
  return { kthid: null, status: null, candidates }
}

export function facesAvailable() {
  return Boolean(env.SSO_API_URL)
}
