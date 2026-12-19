import { describe, expect, it } from "vitest"
import { tagColor } from "./look"

describe("tagColor", () => {
  it("keeps tags apart until every colour is taken", () => {
    const tags: [string, number][] = [
      ["dkm", 3],
      ["nlg", 2],
    ]
    // Both hash to the same colour on their own.
    expect(tagColor("dkm")).toBe(tagColor("nlg"))
    expect(tagColor("dkm", tags)).not.toBe(tagColor("nlg", tags))
  })

  it("falls back to the tag's own colour", () => {
    expect(tagColor("ny", [["dkm", 1]])).toBe(tagColor("ny"))
  })
})
