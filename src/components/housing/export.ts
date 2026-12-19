import { derive, together } from "@/lib/housing/board"
import type { Board, Field, FieldValue } from "@/lib/housing/types"
import { fieldText } from "./context"
import { buildingsOf } from "./layout"
import { mapLink } from "./look"

/*
 * Getting the placement out: CSV for Excel/Sheets (semicolons and a BOM, so
 * Swedish Excel opens it right), a table to paste, and a printable list.
 */

type Table = { headers: string[]; rows: string[][] }

const byPosition = (a: Field, b: Field) =>
  a.position - b.position || a.id - b.id

function peopleTable(board: Board): Table {
  const derived = derive(board)
  const fields = board.fields
    .filter((f) => f.entity === "person")
    .sort(byPosition)
  const houses = new Map(board.houses.map((h) => [h.id, h]))
  const name = (id: number) => derived.peopleById.get(id)?.name ?? ""
  const rows = [...board.people]
    .sort((a, b) => {
      const ha = a.houseId ? (houses.get(a.houseId)?.name ?? "") : "~"
      const hb = b.houseId ? (houses.get(b.houseId)?.name ?? "") : "~"
      return (
        ha.localeCompare(hb, "sv", { numeric: true }) ||
        a.name.localeCompare(b.name, "sv")
      )
    })
    .map((p) => {
      const house = p.houseId ? houses.get(p.houseId) : undefined
      const info = derived.person.get(p.id)
      return [
        p.name,
        p.year,
        house?.name ?? "",
        house?.code ?? "",
        house?.building ?? "",
        info?.wants.map(name).join(", ") ?? "",
        info?.wants.length ? `${info.met}/${info.wants.length}` : "",
        p.wishText,
        p.tags.join(", "),
        together(p.id, derived)
          .filter((id) => id !== p.id)
          .map(name)
          .join(", "),
        p.notes,
        ...fields.map((f) => fieldText(f, p.fields[f.id] as FieldValue)),
      ]
    })
  return {
    headers: [
      "Namn",
      "Årskurs",
      "Boende",
      "SkiStar-nummer",
      "Byggnad",
      "Önskade",
      "Uppfyllda",
      "Andra önskemål",
      "Taggar",
      "Bor ihop med",
      "Anteckningar",
      ...fields.map((f) => f.name),
    ],
    rows,
  }
}

function housesTable(board: Board): Table {
  const derived = derive(board)
  const fields = board.fields
    .filter((f) => f.entity === "house")
    .sort(byPosition)
  const rows = [...board.houses]
    .sort((a, b) => a.name.localeCompare(b.name, "sv", { numeric: true }))
    .map((h) => {
      const info = derived.house.get(h.id)
      return [
        h.name,
        h.code ?? "",
        h.building ?? "",
        String(h.beds),
        String(h.extraBeds),
        String(h.skistar?.size ?? h.facts.size ?? ""),
        String(info?.people.length ?? 0),
        info?.rating ? info.rating.toFixed(1).replace(".", ",") : "",
        (info?.reviews ?? [])
          .filter((r) => r.text)
          .map((r) => `${r.name.split(" ")[0]}: ${r.text}`)
          .join(" | "),
        (info?.people ?? [])
          .map((p) => p.name)
          .sort((a, b) => a.localeCompare(b, "sv"))
          .join(", "),
        h.address ?? "",
        h.url ?? "",
        h.facts.checkIn ?? "",
        h.facts.checkOut ?? "",
        h.facts.keys ?? "",
        h.facts.keyReturn ?? "",
        mapLink(h) ?? "",
        h.notes,
        ...fields.map((f) => fieldText(f, h.fields[f.id] as FieldValue)),
      ]
    })
  return {
    headers: [
      "Boende",
      "SkiStar-nummer",
      "Byggnad",
      "Bäddar",
      "Extrabäddar",
      "m²",
      "Antal",
      "Betyg",
      "Omdömen",
      "Personer",
      "Adress",
      "Länk",
      "Incheckning",
      "Utcheckning",
      "Nycklar",
      "Lämna nycklar",
      "Karta",
      "Anteckningar",
      ...fields.map((f) => f.name),
    ],
    rows,
  }
}

const csvCell = (value: string) =>
  /[;"\n\r]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value

function toCsv({ headers, rows }: Table) {
  return `﻿${[headers, ...rows].map((r) => r.map(csvCell).join(";")).join("\r\n")}\r\n`
}

const tsvCell = (value: string) => value.replace(/[\t\r\n]+/g, " ")

export function downloadCsv(board: Board, kind: "people" | "houses") {
  const table = kind === "people" ? peopleTable(board) : housesTable(board)
  const blob = new Blob([toCsv(table)], { type: "text/csv;charset=utf-8" })
  const url = URL.createObjectURL(blob)
  const a = document.createElement("a")
  a.href = url
  a.download = `boende-${kind === "people" ? "personer" : "boenden"}-${new Date().toISOString().slice(0, 10)}.csv`
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

/** One row per person, tab-separated, for pasting into a sheet. */
export async function copyTable(board: Board) {
  const { headers, rows } = peopleTable(board)
  const text = [headers, ...rows]
    .map((r) => r.map(tsvCell).join("\t"))
    .join("\n")
  await navigator.clipboard.writeText(text)
}

const escapeHtml = (value: string) =>
  value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")

/** Who lives where, building by building, ready to print. */
export function printList(board: Board) {
  const derived = derive(board)
  const sections = buildingsOf(board.houses).map((building) => {
    const houses = building.houses
      .map((h) => {
        const people = (derived.house.get(h.id)?.people ?? [])
          .map((p) => p.name)
          .sort((a, b) => a.localeCompare(b, "sv"))
        return `<article><h3>${escapeHtml(h.name)}<small>${escapeHtml(h.code ?? "")} · ${people.length}/${h.beds + h.extraBeds}</small></h3><ol>${people
          .map((n) => `<li>${escapeHtml(n)}</li>`)
          .join("")}</ol></article>`
      })
      .join("")
    return `<section><h2>${escapeHtml(building.name)}</h2><div class="grid">${houses}</div></section>`
  })
  const unplaced = derived.unplaced
    .map((p) => p.name)
    .sort((a, b) => a.localeCompare(b, "sv"))
  const html = `<!doctype html><html lang="sv"><head><meta charset="utf-8"><title>Boende · dÅre 27</title><style>
body{font:12px/1.4 system-ui,sans-serif;color:#13213a;margin:24px}
h1{font-size:22px;margin:0 0 12px}h2{font-size:15px;margin:18px 0 8px;text-transform:uppercase;letter-spacing:.04em}
h3{font-size:13px;margin:0 0 4px;display:flex;justify-content:space-between;gap:8px}h3 small{font-weight:400;color:#5a6a82}
.grid{display:grid;grid-template-columns:repeat(3,1fr);gap:10px}
article{border:1px solid #d9e3ee;padding:8px 10px;break-inside:avoid}ol{margin:0;padding-left:18px}
section{break-inside:auto}@page{margin:14mm}
</style></head><body><h1>Boende · dÅre 27</h1>${sections.join("")}${
    unplaced.length
      ? `<section><h2>Oplacerade (${unplaced.length})</h2><p>${unplaced.map(escapeHtml).join(", ")}</p></section>`
      : ""
  }<script>window.onload=()=>window.print()</script></body></html>`
  const win = window.open("", "_blank")
  if (!win) return
  win.document.write(html)
  win.document.close()
}
