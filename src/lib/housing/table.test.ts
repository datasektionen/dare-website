import { describe, expect, it } from "vitest"
import {
  buildingFromName,
  choicesOf,
  detectKind,
  firstUrl,
  guessColumns,
  infoFrom,
  parseBeds,
  parseTable,
  parseTags,
  parseTime,
  toFieldValue,
} from "./table"

// Shaped like staben's exports, with made-up people.
const houses = `﻿Källrad;Skistar nummer;Boende;Antal bäddar (Boenden);Antal personer (Utplacering);Länk;Kvadratmeter;Bastu?
2;AZP04;Åreparken 04;6;6;https://www.skistar.com/sv/x/areparken-04-6812/;83;Ja
4;ADD308;Dähliehuset Åre Torg 308;4 + 1;4 + 1 (4.5);"Husets sida: https://www.skistar.com/sv/x/";77;Delad
`

describe("parseTable", () => {
  it("reads semicolon CSV with a BOM", () => {
    const t = parseTable(houses)
    expect(t.headers[1]).toBe("Skistar nummer")
    expect(t.rows).toHaveLength(2)
    expect(t.rows[1][3]).toBe("4 + 1")
  })

  it("reads quoted cells over several lines", () => {
    const t = parseTable(
      'Namn,Kommentar\nAda,"rad ett\nrad två, med ""citat"""\n'
    )
    expect(t.rows).toEqual([["Ada", 'rad ett\nrad två, med "citat"']])
  })

  it("reads cells pasted from Google Sheets", () => {
    const t = parseTable("Namn / Name\tÅrskurs / Year\nAda Lindqvist\tD-24\n")
    expect(t.rows).toEqual([["Ada Lindqvist", "D-24"]])
  })
})

describe("detectKind and guessColumns", () => {
  it("recognises the house list", () => {
    const t = parseTable(houses)
    expect(detectKind(t.headers)).toBe("houses")
    const roles = guessColumns("houses", t).map((c) => c.role)
    expect(roles).toEqual([
      "skip",
      "code",
      "name",
      "beds",
      "info",
      "url",
      "size",
      "field",
    ])
    const bastu = guessColumns("houses", t)[7]
    expect(bastu.fieldName).toBe("Bastu")
    expect(bastu.fieldKind).toBe("choice")
  })

  it("recognises the participant list", () => {
    const t = parseTable("Namn / Name;Årskurs / Year\nAda;D-24\n")
    expect(detectKind(t.headers)).toBe("people")
    expect(guessColumns("people", t).map((c) => c.role)).toEqual([
      "name",
      "year",
    ])
  })

  it("recognises form answers", () => {
    const t = parseTable(
      "Källrad;Tid;Ditt namn;Person 1;Person 2;Andra önskemål;Svar på lagringsfrågan\n2;26/11/2026 21:16:05;Ada;Kalle;;Bastu;okej då...!\n"
    )
    expect(detectKind(t.headers)).toBe("responses")
    expect(guessColumns("responses", t).map((c) => c.role)).toEqual([
      "skip",
      "time",
      "name",
      "wish",
      "skip",
      "wishText",
      "skip",
    ])
  })
})

describe("cell parsing", () => {
  it("splits beds and extra beds", () => {
    expect(parseBeds("4 + 1")).toEqual({ beds: 4, extraBeds: 1 })
    expect(parseBeds("4 + 1 (4.5)")).toEqual({ beds: 4, extraBeds: 1 })
    expect(parseBeds("6")).toEqual({ beds: 6, extraBeds: 0 })
    expect(parseBeds("")).toEqual({ beds: 0, extraBeds: 0 })
  })

  it("finds the link in a cell", () => {
    expect(firstUrl("Husets sida: https://a.se/b/")).toBe("https://a.se/b/")
    expect(firstUrl("ingen")).toBeNull()
  })

  it("reads Google Forms times as Swedish time", () => {
    expect(parseTime("26/11/2026 21:16:05")?.toISOString()).toBe(
      "2026-11-26T20:16:05.000Z"
    )
    expect(parseTime("2026-06-01 10:00")?.toISOString()).toBe(
      "2026-06-01T08:00:00.000Z"
    )
    // Google Sheets with Swedish formatting shows the time with dots.
    expect(parseTime("2026-11-26 21.16.05")?.toISOString()).toBe(
      "2026-11-26T20:16:05.000Z"
    )
    expect(parseTime("igår")).toBeNull()
  })

  it("turns cells into field values", () => {
    expect(toFieldValue("bool", "Ja")).toBe(true)
    expect(toFieldValue("bool", "nej")).toBe(false)
    expect(toFieldValue("number", "83,5")).toBe(83.5)
    expect(toFieldValue("choice", " Delad ")).toBe("Delad")
    expect(toFieldValue("text", "")).toBeNull()
    expect(choicesOf(["Ja", "ja", "Nej", "", "Delad"])).toEqual([
      "Ja",
      "Nej",
      "Delad",
    ])
  })

  it("names the building", () => {
    expect(buildingFromName("Dähliehuset Åre Torg 306")).toBe(
      "Dähliehuset Åre Torg"
    )
    expect(buildingFromName("Årevägen 120:3")).toBe("Årevägen")
    expect(buildingFromName("Årevägen 128C")).toBe("Årevägen")
    expect(buildingFromName("Stugan")).toBeNull()
  })
})

describe("infoFrom", () => {
  const house = { name: "Exempelhuset 12", beds: "4 + 1" }

  it("keeps labelled lines, but not the name or beds again", () => {
    expect(
      infoFrom(
        "Skistar info",
        "Antal bäddar: 4 + 1\nHusdjursförbud: Ja\nBeskrivning: Exempelhuset 12",
        house
      )
    ).toEqual([{ label: "Husdjursförbud", text: "Ja" }])
  })

  it("keeps a column's text under its name when it adds something", () => {
    expect(infoFrom("Antal personer", "4 + 1 (4.5)", house)).toEqual([
      { label: "Antal personer", text: "4 + 1 (4.5)" },
    ])
    expect(infoFrom("Antal personer", "4 + 1", house)).toEqual([])
  })
})

describe("parseTags", () => {
  it("splits on commas and semicolons", () => {
    expect(parseTags("NLG, DKM;Staben")).toEqual(["NLG", "DKM", "Staben"])
  })
})
