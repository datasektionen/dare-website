import { describe, expect, it } from "vitest"
import { milestonesAt } from "./cheer"

describe("milestonesAt", () => {
  it("counts a quarter only once it's reached", () => {
    expect(milestonesAt(34, 138)).toBe(0)
    expect(milestonesAt(35, 138)).toBe(1)
    expect(milestonesAt(69, 138)).toBe(2)
    expect(milestonesAt(103, 138)).toBe(2)
    expect(milestonesAt(104, 138)).toBe(3)
    expect(milestonesAt(137, 138)).toBe(3)
    expect(milestonesAt(138, 138)).toBe(4)
  })

  it("has nothing to cheer on an empty board", () => {
    expect(milestonesAt(0, 0)).toBe(0)
  })
})
