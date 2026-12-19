import { describe, expect, it } from "vitest"
import {
  exactMatch,
  initials,
  nameScore,
  normalizeName,
  shortYear,
  splitNames,
  suggest,
} from "./names"

// Made-up names, shaped like the real form answers.
const people = [
  "Ada Lindqvist",
  "Bertil “Bert” Ekström",
  "Josefin Jonsson",
  "Josefin Karlsson",
  "Gustav Nordgren",
  "Kalle Svensson",
  "Örjan Åberg",
]

describe("normalizeName", () => {
  it("drops case, accents, punctuation and extra spaces", () => {
    expect(normalizeName("  Örjan  ÅBERG <3 ")).toBe("orjan aberg")
    expect(normalizeName("Anna-Karin Ek")).toBe("anna karin ek")
  })
})

describe("nameScore", () => {
  it("is 1 for the same name typed differently", () => {
    expect(nameScore("örjan åberg", "Örjan Åberg")).toBe(1)
    expect(nameScore("Kalle Svensson ", "Kalle Svensson")).toBe(1)
  })

  it("is high for a left-out nickname or a typo", () => {
    expect(
      nameScore("Bertil Ekström", "Bertil “Bert” Ekström")
    ).toBeGreaterThan(0.9)
    expect(nameScore("Gustav Nordgen", "Gustav Nordgren")).toBeGreaterThan(0.85)
  })

  it("knows people by their nickname, with or without the rest", () => {
    expect(nameScore("Bert", "Bertil “Bert” Ekström")).toBeGreaterThan(0.85)
    expect(nameScore("Bert Ekström", "Bertil “Bert” Ekström")).toBeGreaterThan(
      0.85
    )
    expect(nameScore("Bert", "Bertil (Bert) Ekström")).toBeGreaterThan(0.85)
    expect(
      nameScore("Bertil Ekström", "Bertil (Bert) Ekström")
    ).toBeGreaterThan(0.9)
    expect(
      nameScore("Bertil Ekström", "Bertil Kungen Ekström")
    ).toBeGreaterThan(0.9)
    expect(nameScore("Bertil", "Bertil “Bert” Ekström")).toBeLessThan(0.85)
  })

  it("is a decent guess for a first name and initial", () => {
    const score = nameScore("Josefin J", "Josefin Jonsson")
    expect(score).toBeGreaterThanOrEqual(0.8)
    expect(score).toBeLessThan(1)
    expect(nameScore("Josefin J", "Josefin Karlsson")).toBeLessThan(score)
  })

  it("finds a name inside a longer text", () => {
    expect(
      nameScore("Kim Ek (Kalle Svenssons biljett)", "Kalle Svensson")
    ).toBeGreaterThanOrEqual(0.85)
  })

  it("is low for someone else", () => {
    expect(nameScore("Kalle Svensson", "Ada Lindqvist")).toBeLessThan(0.6)
  })
})

describe("suggest", () => {
  it("puts the most likely person first", () => {
    const [best] = suggest("josefin j", people, (p) => p)
    expect(best.item).toBe("Josefin Jonsson")
  })

  it("suggests nothing for a group name", () => {
    expect(suggest("Staben", people, (p) => p)).toEqual([])
  })
})

describe("exactMatch", () => {
  it("only matches one exact name", () => {
    expect(exactMatch("ada LINDQVIST", people, (p) => p)).toBe("Ada Lindqvist")
    expect(exactMatch("Ada", people, (p) => p)).toBeNull()
    expect(
      exactMatch("Ada Lindqvist", [...people, "Ada Lindqvist"], (p) => p)
    ).toBeNull()
  })
})

describe("splitNames", () => {
  it("splits several names in one field", () => {
    expect(splitNames("Ada Lindqvist och Kalle Svensson")).toEqual([
      "Ada Lindqvist",
      "Kalle Svensson",
    ])
    expect(splitNames("Ada & Kalle, Örjan")).toEqual(["Ada", "Kalle", "Örjan"])
  })

  it("leaves one name alone", () => {
    expect(splitNames("Ada Lindqvist <3")).toEqual(["Ada Lindqvist <3"])
    expect(splitNames("🫶")).toEqual([])
  })
})

describe("shortYear", () => {
  it("shortens the years from the sign-up", () => {
    expect(shortYear("D-23")).toBe("D-23")
    expect(shortYear("d24")).toBe("D-24")
    expect(shortYear("International student")).toBe("INT")
    expect(shortYear("Jag är gammal ( I am old)")).toBe("Äldre")
  })
})

describe("initials", () => {
  it("skips nicknames", () => {
    expect(initials("Bertil “Bert” Ekström")).toBe("BE")
    expect(initials("Ada")).toBe("A")
  })
})
