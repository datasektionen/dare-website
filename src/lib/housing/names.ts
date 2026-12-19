/*
 * Matching names as people actually type them: "kalle svenson", "Gustav
 * Nordgen", "Josefin J", "Bertil Ekström" or just "Bert" for Bertil “Bert”
 * Ekström. Only
 * exact matches (after tidying case, accents and punctuation) are taken
 * without asking; everything else is a suggestion for a person to confirm.
 */

/** Lowercase, no accents, letters and single spaces only. */
export function normalizeName(name: string): string {
  return name
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\s-]/gu, " ")
    .replace(/[-\s]+/g, " ")
    .trim()
}

/** Like `normalizeName`, but keeps digits: for houses ("Grand 5"). */
export function normalizeKey(name: string): string {
  return name
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s-]/gu, " ")
    .replace(/[-\s]+/g, " ")
    .trim()
}

function tokens(name: string) {
  return normalizeName(name).split(" ").filter(Boolean)
}

// A nickname in a name: Bertil “Bert” Ekström, Bertil (Bert) Ekström.
const NICKNAME = /[“”"'‘’«»][^“”"'‘’«»]*[“”"'‘’«»]|\([^()]*\)/g

/** Nicknames left out, for comparing first and last names. */
function withoutNickname(name: string) {
  return name.replace(NICKNAME, " ")
}

function nicknamesOf(name: string) {
  return (name.match(NICKNAME) ?? []).map(normalizeName).filter(Boolean)
}

function levenshtein(a: string, b: string) {
  if (a === b) return 0
  if (!a.length) return b.length
  if (!b.length) return a.length
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i++) {
    const cur = [i]
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(
        prev[j] + 1,
        cur[j - 1] + 1,
        prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)
      )
    }
    prev = cur
  }
  return prev[b.length]
}

/** 0–1, how alike two strings are by edit distance. */
function similarity(a: string, b: string) {
  const longest = Math.max(a.length, b.length)
  return longest ? 1 - levenshtein(a, b) / longest : 1
}

/**
 * How likely it is that `typed` means the person called `name`, from 0 to 1.
 * 1 is an exact match; around 0.9 a near-certain one ("Bertil Ekström",
 * "Gustav Nordgen"); 0.7–0.85 a decent guess ("Josefin J"); below 0.6
 * not worth showing.
 */
export function nameScore(typed: string, name: string): number {
  const a = normalizeName(typed)
  const b = normalizeName(name)
  if (!a || !b) return 0
  if (a === b) return 1
  const bPlain = normalizeName(withoutNickname(name))
  if (a === bPlain) return 0.97

  const ta = tokens(typed)
  const tb = tokens(withoutNickname(name))
  const tbAll = tokens(name)
  let best = similarity(a, bPlain) * 0.95

  // The whole name written inside something longer:
  // "Kim (Kalle Svenssons biljett)", "Ada Lind och Bo Ek".
  if (bPlain.includes(" ") && ` ${a} `.includes(` ${bPlain} `))
    best = Math.max(best, 0.9)
  else if (bPlain.includes(" ") && a.includes(bPlain))
    best = Math.max(best, 0.85)

  if (ta.length >= 2 && tb.length >= 2) {
    const first = similarity(ta[0], tb[0])
    const last = similarity(ta[ta.length - 1], tb[tb.length - 1])
    // First and last name, ignoring middle names, with small typos.
    if (first >= 0.8 && last >= 0.8)
      best = Math.max(best, 0.8 + 0.15 * Math.min(first, last))
    // "Josefin J": first name and the last name's initial.
    const lastTyped = ta[ta.length - 1]
    if (
      first === 1 &&
      lastTyped.length <= 2 &&
      tb[tb.length - 1].startsWith(lastTyped)
    )
      best = Math.max(best, 0.8)
  }
  // Every typed word is one of the person's words (middle names, nicknames).
  if (ta.length >= 2 && ta.every((t) => tbAll.includes(t)))
    best = Math.max(best, 0.9)
  // Just a first name ("Ada"): only a weak hint.
  if (ta.length === 1 && tbAll.includes(ta[0])) best = Math.max(best, 0.6)
  // Just the nickname ("Bert"), maybe misspelt: they go by it.
  for (const nick of nicknamesOf(name))
    best = Math.max(best, nick === a ? 0.9 : similarity(a, nick) * 0.9)
  return Math.min(best, 0.99)
}

export type Suggestion<T> = { item: T; score: number }

/** The best matches for `typed` among `items`, best first. */
export function suggest<T>(
  typed: string,
  items: T[],
  nameOf: (item: T) => string,
  { limit = 3, min = 0.6 } = {}
): Suggestion<T>[] {
  return items
    .map((item) => ({ item, score: nameScore(typed, nameOf(item)) }))
    .filter((s) => s.score >= min)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
}

/**
 * The one item whose name is exactly `typed` (after normalising), if exactly
 * one is.
 */
export function exactMatch<T>(
  typed: string,
  items: T[],
  nameOf: (item: T) => string
): T | null {
  const key = normalizeName(typed)
  if (!key) return null
  const hits = items.filter((item) => normalizeName(nameOf(item)) === key)
  return hits.length === 1 ? hits[0] : null
}

/**
 * Splits a form field that names several people ("Ada Lind och Bo
 * Ek", "Ada & Grace") into one entry per name. Leaves
 * single names alone.
 */
export function splitNames(field: string): string[] {
  return field
    .split(/\s+(?:och|and|o)\s+|\s*[&+,;/]\s*|\n/i)
    .map((part) => part.trim())
    .filter((part) => normalizeName(part).length > 0)
}

/**
 * The year as a short label: "D-23", "INT" for international students,
 * "Äldre" for "Jag är gammal", otherwise what was written.
 */
export function shortYear(year: string): string {
  const d = year.match(/\b([a-zåäö]{1,3})[-\s]?(\d{2})\b/i)
  if (d) return `${d[1].toUpperCase()}-${d[2]}`
  if (/international|utbyte|exchange/i.test(year)) return "INT"
  if (/gammal|old/i.test(year)) return "Äldre"
  return year.trim()
}

/** First letters of the first and last names, for avatars without a face. */
export function initials(name: string): string {
  const parts = withoutNickname(name).trim().split(/\s+/).filter(Boolean)
  if (!parts.length) return "?"
  const first = parts[0][0] ?? ""
  const last = parts.length > 1 ? parts[parts.length - 1][0] : ""
  return (first + last).toUpperCase()
}

/** "Ada och Bo", or "Ada, Bo och 3 till". */
export function listNames(names: string[]) {
  if (names.length <= 2) return names.join(" och ")
  return `${names.slice(0, 2).join(", ")} och ${names.length - 2} till`
}

/**
 * Who a typed name (from an import or the sheet) is on the board: the same
 * name, or one close match (`sure`). Two just as close are `tied` and left
 * for a person to pick.
 */
export function linkName<T extends { id: number; name: string }>(
  typed: string,
  people: T[]
) {
  const exact = exactMatch(typed, people, (p) => p.name)
  if (exact) return { exact, hits: [], sure: exact.id, tied: false }
  const hits = suggest(typed, people, (p) => p.name, { limit: 4, min: 0.6 })
  const [top, next] = hits
  const tied = Boolean(
    top && next && top.score >= 0.85 && next.score >= top.score
  )
  return {
    exact: null,
    hits,
    sure: top && top.score >= 0.85 && !tied ? top.item.id : null,
    tied,
  }
}
