import { useRef, useSyncExternalStore } from "react"
import type { Presence } from "@/lib/housing/types"
import type { PresenceStore } from "@/lib/housing/use-live"
import { MARKER } from "./look"

/*
 * What the board needs from everyone else's presence, without their cursors:
 * who holds which people, which window they're dragging over, what they have
 * open. Changes far less often than cursors, so the board only re-renders
 * when one of these does.
 */

export type Viewer = {
  kthid: string
  name: string
  color: string
  /** Where they are: their view and what they have open. */
  view?: string | null
  focus?: string | null
}

export type PresenceSummary = {
  /** Person id → colour of whoever is dragging them. */
  held: Map<number, string>
  /** Droppable (`house:12`, `pool`) → colour of whoever drags over it. */
  over: Map<string, string>
  /** `house:12` / `person:5` → who has it open. */
  focus: Map<string, Viewer[]>
  /** Everyone online, once per person (several tabs count once). */
  people: Viewer[]
}

const EMPTY: PresenceSummary = {
  held: new Map(),
  over: new Map(),
  focus: new Map(),
  people: [],
}

const keyOf = (p: Presence) =>
  `${p.id}|${p.kthid}|${p.color}|${p.dragging?.join(",") ?? ""}|${p.over ?? ""}|${p.focus ?? ""}|${p.view ?? ""}`

function summarize(list: Presence[]): PresenceSummary {
  const held = new Map<number, string>()
  const over = new Map<string, string>()
  const focus = new Map<string, Viewer[]>()
  const people = new Map<string, Viewer & { at?: number }>()
  for (const p of list) {
    const color = MARKER[p.color] ?? MARKER.blue
    const viewer = { kthid: p.kthid, name: p.name, color }
    // Their most recent tab says where they are.
    const known = people.get(p.kthid)
    if (!known || (known.at ?? 0) < p.at)
      people.set(p.kthid, { ...viewer, view: p.view, focus: p.focus, at: p.at })
    for (const id of p.dragging ?? []) held.set(id, color)
    if (p.dragging?.length && p.over) over.set(p.over, color)
    if (p.focus) {
      const list = focus.get(p.focus) ?? []
      if (!list.some((v) => v.kthid === p.kthid)) list.push(viewer)
      focus.set(p.focus, list)
    }
  }
  return { held, over, focus, people: [...people.values()] }
}

export function usePresenceSummary(store: PresenceStore): PresenceSummary {
  const cache = useRef<{ key: string; value: PresenceSummary } | null>(null)
  const get = () => {
    const list = store.get()
    const key = list.map(keyOf).join(";")
    if (cache.current?.key === key) return cache.current.value
    const value = list.length ? summarize(list) : EMPTY
    cache.current = { key, value }
    return value
  }
  return useSyncExternalStore(store.subscribe, get, () => EMPTY)
}

export const firstName = (name: string) => name.trim().split(/\s+/)[0] ?? name
