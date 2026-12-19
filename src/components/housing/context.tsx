import { createContext, type ReactNode, useContext } from "react"
import type { Derived } from "@/lib/housing/board"
import type {
  Actor,
  Board,
  Field,
  FieldValue,
  FieldValues,
  House,
} from "@/lib/housing/types"
import type { MyPresence } from "@/lib/housing/use-live"
import { MARKER } from "./look"
import type { PresenceSummary } from "./presence"

/* What every piece of the board can reach: the data and the shared actions. */

export type Drag = {
  ids: number[]
  /** The droppable under the pointer: `house:12` or `pool`. */
  over: string | null
}

export type BoardContext = {
  /** Whoever is signed in here. */
  me: Actor
  board: Board
  derived: Derived
  personFields: Field[]
  houseFields: Field[]
  /** Selected people (to move several at once). */
  selected: Set<number>
  select: (id: number, mode: "only" | "toggle") => void
  setSelected: (ids: number[]) => void
  /** The person whose wished roommates are lit up (hovered). */
  spotlight: number | null
  setHover: (id: number | null) => void
  /** Matches the search and filters. */
  visible: (personId: number) => boolean
  visibleHouse: (house: House) => boolean
  filtering: boolean
  move: (ids: number[], houseId: number | null) => void
  openPerson: (id: number) => void
  openHouse: (id: number) => void
  send: (state: Partial<MyPresence>) => void
  /** What I look at when no sheet is open, for anyone following me. */
  rest: (focus: string | null) => void
  others: PresenceSummary
  drag: Drag | null
}

const Context = createContext<BoardContext | null>(null)

export function BoardProvider({
  value,
  children,
}: {
  value: BoardContext
  children: ReactNode
}) {
  return <Context.Provider value={value}>{children}</Context.Provider>
}

export function useBoard() {
  const value = useContext(Context)
  if (!value) throw new Error("useBoard outside BoardProvider")
  return value
}

const YES = /^(ja|yes|j|y|sant|true|x)$/i
const NO = /^(nej|no|n|falskt|false|-|0)$/i

export type Chip = { key: string; label: string; color: string }

/** Field name without a trailing question mark ("Bastu?" → "Bastu"). */
export const fieldLabel = (name: string) => name.replace(/\s*\?\s*$/, "")

/** A field's value as a short chip, or nothing when there's nothing to show. */
export function chipFor(
  field: Field,
  value: FieldValue | undefined
): Chip | null {
  if (value === null || value === undefined || value === "") return null
  const color = MARKER[field.color]
  const key = String(field.id)
  const name = fieldLabel(field.name)
  if (field.kind === "bool")
    return value === true ? { key, label: name, color } : null
  if (field.kind === "number") return { key, label: `${name} ${value}`, color }
  const text = String(value)
  if (YES.test(text)) return { key, label: name, color }
  if (NO.test(text)) return null
  if (field.kind === "choice") return { key, label: text, color }
  return {
    key,
    label: text.length > 18 ? `${text.slice(0, 17)}…` : text,
    color,
  }
}

/** Chips for the fields shown on cards. */
export function chipsFor(fields: Field[], values: FieldValues): Chip[] {
  return fields
    .filter((f) => f.onCard)
    .map((f) => chipFor(f, values[f.id]))
    .filter((c): c is Chip => c !== null)
}

/** A value as text: "Ja"/"Nej" for yes/no, numbers as they are. */
export function fieldText(field: Field, value: FieldValue | undefined) {
  if (value === null || value === undefined || value === "") return ""
  if (field.kind === "bool") return value ? "Ja" : "Nej"
  return String(value)
}
