import { movePeopleLocally } from "./board"
import type { Board } from "./types"

/*
 * Moves that haven't reached the server yet. The board shows them straight
 * away on top of what the server last said, they're sent one at a time, and
 * on a bad connection they wait and try again. Each move says where its
 * people were, so a move sent late doesn't undo someone else's.
 */

export type PendingMove = {
  key: string
  /** Everyone moving, linked people included. */
  ids: number[]
  to: number | null
  /** Where each of them was when the move was made. */
  from: Record<string, number | null>
  sending: boolean
  tries: number
  at: number
}

/** The board as it will be once my moves have landed. */
export function withPending(board: Board, pending: PendingMove[]): Board {
  let next = board
  for (const move of pending) {
    if (move.to !== null && !board.houses.some((h) => h.id === move.to))
      continue
    next = movePeopleLocally(next, move.ids, move.to)
  }
  return next
}

/** How long to wait before the next try. */
export function backoff(tries: number) {
  return Math.min(1000 * 2 ** tries, 15_000)
}

const STORE = "boende:outbox"

/** Unsent moves survive a reload or a new login in the same tab. */
export function saveOutbox(kthid: string, pending: PendingMove[]) {
  try {
    if (pending.length)
      sessionStorage.setItem(STORE, JSON.stringify({ kthid, pending }))
    else sessionStorage.removeItem(STORE)
  } catch {
    // Private mode or full; they just won't survive a reload.
  }
}

export function loadOutbox(kthid: string): PendingMove[] {
  try {
    const saved = JSON.parse(sessionStorage.getItem(STORE) ?? "null") as {
      kthid: string
      pending: PendingMove[]
    } | null
    if (!saved || saved.kthid !== kthid || !Array.isArray(saved.pending))
      return []
    return saved.pending
      .filter((m) => Array.isArray(m.ids) && m.ids.length)
      .map((m) => ({ ...m, sending: false }))
  } catch {
    return []
  }
}
