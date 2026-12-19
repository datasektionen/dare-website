import { fromSwedishTime } from "@/lib/time"
import { normalizeName } from "./names"
import type { FieldKind, FieldValue } from "./types"

/*
 * Reading staben's sheets: CSV exports (comma or semicolon, Excel's BOM) and
 * cells pasted straight from Google Sheets (tabs). Works out what kind of
 * list it is and what each column means, for the import dialog to show and
 * let people correct.
 */

export type Table = { headers: string[]; rows: string[][] }

/** Parses CSV or tab-separated text, with quoted cells spanning lines. */
export function parseTable(text: string): Table {
  const input = text.replace(/^﻿/, "").replace(/\r\n?/g, "\n")
  const delimiter = detectDelimiter(input)
  const rows: string[][] = []
  let row: string[] = []
  let cell = ""
  let quoted = false
  for (let i = 0; i < input.length; i++) {
    const c = input[i]
    if (quoted) {
      if (c === '"') {
        if (input[i + 1] === '"') {
          cell += '"'
          i++
        } else quoted = false
      } else cell += c
    } else if (c === '"' && cell === "") quoted = true
    else if (c === delimiter) {
      row.push(cell)
      cell = ""
    } else if (c === "\n") {
      row.push(cell)
      rows.push(row)
      row = []
      cell = ""
    } else cell += c
  }
  if (cell !== "" || row.length) {
    row.push(cell)
    rows.push(row)
  }
  const filled = rows.filter((r) => r.some((c) => c.trim() !== ""))
  const [headers = [], ...body] = filled
  const width = Math.max(headers.length, ...body.map((r) => r.length))
  const pad = (r: string[]) =>
    Array.from({ length: width }, (_, i) => (r[i] ?? "").trim())
  return {
    headers: pad(headers).map((h, i) => h || `Kolumn ${i + 1}`),
    rows: body.map(pad),
  }
}

/** The delimiter used most in the first line, outside quotes. */
function detectDelimiter(text: string) {
  const counts = { "\t": 0, ";": 0, ",": 0 }
  let quoted = false
  for (const c of text) {
    if (c === '"') quoted = !quoted
    else if (!quoted && c === "\n") break
    else if (!quoted && c in counts) counts[c as keyof typeof counts]++
  }
  if (counts["\t"]) return "\t"
  return counts[";"] >= counts[","] && counts[";"] > 0 ? ";" : ","
}

export type ImportKind = "houses" | "people" | "responses"

export const IMPORT_KINDS: Record<ImportKind, string> = {
  houses: "Boenden",
  people: "Deltagare",
  responses: "Formulärsvar",
}

/** What a column is used for. `field` makes it one of staben's own fields. */
export type ColumnRole =
  | "skip"
  | "field"
  | "name"
  | "code"
  | "beds"
  | "url"
  | "address"
  | "building"
  | "notes"
  | "size"
  | "info"
  | "tags"
  | "year"
  | "time"
  | "wish"
  | "wishText"

export const ROLE_LABELS: Record<ColumnRole, string> = {
  skip: "Hoppa över",
  field: "Eget fält",
  name: "Namn",
  code: "SkiStar-nummer",
  beds: "Bäddar",
  url: "Länk",
  address: "Adress",
  building: "Byggnad",
  notes: "Anteckningar",
  size: "Storlek (m²)",
  info: "Mer info",
  tags: "Taggar",
  year: "Årskurs",
  time: "Tidpunkt",
  wish: "Önskad person",
  wishText: "Andra önskemål",
}

export const KIND_ROLES: Record<ImportKind, ColumnRole[]> = {
  houses: [
    "name",
    "code",
    "beds",
    "url",
    "address",
    "building",
    "size",
    "info",
    "notes",
    "field",
    "skip",
  ],
  people: ["name", "year", "tags", "notes", "field", "skip"],
  responses: [
    "name",
    "time",
    "wish",
    "wishText",
    "tags",
    "notes",
    "field",
    "skip",
  ],
}

export type ColumnPlan = {
  role: ColumnRole
  /** For `field`: the field's name and kind. */
  fieldName: string
  fieldKind: FieldKind
}

const has = (header: string, ...words: string[]) => {
  const h = normalizeName(header)
  return words.some((w) => h.includes(w))
}

/** Guesses the kind of list from its headers. */
export function detectKind(headers: string[]): ImportKind | null {
  if (
    headers.some((h) => has(h, "person 1", "person1")) ||
    headers.some((h) => has(h, "ditt namn", "your name"))
  )
    return "responses"
  if (headers.some((h) => has(h, "skistar", "boende", "badd", "stuga")))
    return "houses"
  if (headers.some((h) => has(h, "namn", "name"))) return "people"
  return null
}

/** Guesses what each column is for. */
export function guessColumns(kind: ImportKind, table: Table): ColumnPlan[] {
  const taken = new Set<ColumnRole>()
  return table.headers.map((header, i) => {
    const values = table.rows.map((r) => r[i]).filter(Boolean)
    const plan = (role: ColumnRole): ColumnPlan => {
      if (!["wish", "field", "skip", "info", "notes", "tags"].includes(role))
        taken.add(role)
      return {
        role,
        fieldName: header.replace(/\?$/, "").trim(),
        fieldKind: guessFieldKind(values),
      }
    }
    const free = (role: ColumnRole) => !taken.has(role)
    // Row numbers from the sheet and copies of other columns.
    if (has(header, "kallrad", "rad nr", "radnummer") || !values.length)
      return plan("skip")
    if (kind === "houses") {
      if (has(header, "skistar nummer", "kod", "code") && free("code"))
        return plan("code")
      // What the list says beyond beds and links: kept as more info.
      if (has(header, "antal personer", "skistar info", "utplacering", "info"))
        return plan("info")
      if (has(header, "kvadrat", "kvm", "storlek", "m2") && free("size"))
        return plan("size")
      if (has(header, "badd", "beds", "platser") && free("beds"))
        return plan("beds")
      if (has(header, "lank", "link", "url") && free("url")) return plan("url")
      if (has(header, "adress", "address") && free("address"))
        return plan("address")
      if (has(header, "byggnad", "omrade", "building") && free("building"))
        return plan("building")
      if (has(header, "boende", "namn", "name", "stuga") && free("name"))
        return plan("name")
      if (has(header, "anteckning", "kommentar", "notes")) return plan("notes")
      return plan("field")
    }
    if (has(header, "tagg", "tags", "grupp", "group")) return plan("tags")
    if (kind === "people") {
      if (has(header, "namn", "name") && free("name")) return plan("name")
      if (has(header, "arskurs", "year", "arskull", "argang") && free("year"))
        return plan("year")
      if (has(header, "anteckning", "kommentar", "notes")) return plan("notes")
      return plan("field")
    }
    if (has(header, "ditt namn", "your name", "namn", "name") && free("name"))
      return plan("name")
    if (has(header, "person")) return plan("wish")
    if (has(header, "tid", "time", "datum", "date") && free("time"))
      return plan("time")
    if (has(header, "onskemal", "wishes") && free("wishText"))
      return plan("wishText")
    // Answers like the storage consent aren't needed on the board.
    return plan("skip")
  })
}

const YES = /^(ja|j|yes|y|true|sant|x|1)$/i
const NO = /^(nej|n|no|false|falskt|0|-)$/i

function guessFieldKind(values: string[]): FieldKind {
  if (!values.length) return "text"
  if (values.every((v) => YES.test(v) || NO.test(v))) return "bool"
  if (values.every((v) => parseNumber(v) !== null)) return "number"
  const distinct = new Set(values.map((v) => v.toLowerCase()))
  if (distinct.size <= 8 && values.every((v) => v.length <= 30)) return "choice"
  return "text"
}

export function parseNumber(value: string): number | null {
  const clean = value.replace(/\s/g, "").replace(",", ".")
  if (!/^-?\d+(\.\d+)?$/.test(clean)) return null
  return Number(clean)
}

/** A cell as a value of a field of `kind`. */
export function toFieldValue(kind: FieldKind, value: string): FieldValue {
  const v = value.trim()
  if (!v) return null
  if (kind === "bool") return YES.test(v) ? true : NO.test(v) ? false : null
  if (kind === "number") return parseNumber(v)
  return v
}

/** The distinct choices in a column, in the order they first appear. */
export function choicesOf(values: string[]): string[] {
  const seen = new Map<string, string>()
  for (const v of values.map((x) => x.trim()).filter(Boolean))
    if (!seen.has(v.toLowerCase())) seen.set(v.toLowerCase(), v)
  return [...seen.values()]
}

/** "4 + 1" is 4 beds and 1 extra bed; "6" is 6 beds. */
export function parseBeds(value: string): { beds: number; extraBeds: number } {
  const [beds, extra] = value
    .split(/\(/)[0]
    .split("+")
    .map((part) => Number.parseInt(part.trim(), 10))
  return {
    beds: Number.isFinite(beds) ? beds : 0,
    extraBeds: Number.isFinite(extra) ? extra : 0,
  }
}

/** The first web address in a cell ("Husets sida: https://…"). */
export function firstUrl(value: string): string | null {
  return value.match(/https?:\/\/[^\s"<>]+/)?.[0] ?? null
}

/**
 * When a form answer was sent. Google Sheets writes "26/11/2026 21:16:05"
 * (day first) or "2026-11-26 21:16:05", in Swedish time.
 */
export function parseTime(value: string): Date | null {
  const v = value.trim()
  let m = v.match(
    /^(\d{4})-(\d{1,2})-(\d{1,2})[ T](\d{1,2})[:.](\d{2})(?:[:.](\d{2}))?$/
  )
  let parts: number[] | null = null
  if (m) parts = [+m[1], +m[2], +m[3], +m[4], +m[5], +(m[6] ?? 0)]
  m = v.match(
    /^(\d{1,2})[/.](\d{1,2})[/.](\d{4}),?\s+(\d{1,2})[:.](\d{2})(?:[:.](\d{2}))?$/
  )
  if (m) parts = [+m[3], +m[2], +m[1], +m[4], +m[5], +(m[6] ?? 0)]
  if (!parts) {
    const iso = new Date(v)
    return Number.isNaN(iso.getTime()) ? null : iso
  }
  const [y, mo, d, h, mi, s] = parts
  const pad = (n: number) => String(n).padStart(2, "0")
  const at = fromSwedishTime(
    `${y}-${pad(mo)}-${pad(d)}`,
    `${pad(h)}:${pad(mi)}`
  )
  return Number.isNaN(at.getTime()) ? null : new Date(at.getTime() + s * 1000)
}

/** "Dähliehuset Åre Torg 306" is in "Dähliehuset Åre Torg". */
export function buildingFromName(name: string): string | null {
  const building = name.replace(/\s+[\d:]+[a-z]?$/i, "").trim()
  return building && building !== name.trim() ? building : null
}

/** "NLG, DKM" or "NLG; DKM" as tags. */
export function parseTags(value: string): string[] {
  return value
    .split(/[,;/\n]/)
    .map((t) => t.trim())
    .filter((t) => t && t.length <= 40)
}

export type InfoLine = { label: string; text: string }

/**
 * More info about a house from a column of the list: "Husdjursförbud: Ja"
 * lines become one line each, anything else one line under the column's
 * name. Lines that only repeat the name or the beds are left out.
 */
export function infoFrom(
  header: string,
  value: string,
  house: { name: string; beds: string }
): InfoLine[] {
  const v = value.trim()
  if (!v) return []
  const same = (a: string, b: string) =>
    a.toLowerCase().replace(/\s/g, "") === b.toLowerCase().replace(/\s/g, "")
  const lines = v
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean)
  const labelled = lines.every((l) => /^[^:]{1,40}:\s*\S/.test(l))
  const out: InfoLine[] = labelled
    ? lines.map((l) => {
        const [label, ...rest] = l.split(":")
        return { label: label.trim(), text: rest.join(":").trim() }
      })
    : [{ label: header.replace(/\?$/, "").trim(), text: v }]
  return out.filter(
    (line) =>
      !same(line.text, house.name) &&
      !(house.beds && same(line.text, house.beds)) &&
      !/^antal b(a|ä)ddar$/i.test(line.label)
  )
}
