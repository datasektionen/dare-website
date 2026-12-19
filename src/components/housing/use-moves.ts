import { useQueryClient } from "@tanstack/react-query"
import { useCallback, useEffect, useRef, useState } from "react"
import { toast } from "sonner"
import { movePeople } from "@/lib/housing/functions"
import {
  errorText,
  isLoggedOut,
  isNetworkError,
  patience,
} from "@/lib/housing/net"
import {
  backoff,
  loadOutbox,
  type PendingMove,
  saveOutbox,
} from "@/lib/housing/outbox"
import { boardQuery } from "@/lib/housing/queries"
import type { Board } from "@/lib/housing/types"
import { type Link, landPatch } from "@/lib/housing/use-live"

/*
 * Sending moves, one at a time, through a bad connection. A move is shown
 * at once (see `withPending`); here it's sent, tried again while the server
 * can't be reached, and dropped (and so undone on screen) if it's refused.
 */

export type Saved = {
  move: PendingMove
  event: number
  moved: number[]
  skipped: number[]
}

export function useMoves({
  kthid,
  link,
  onSaved,
}: {
  kthid: string
  link: Link
  onSaved: (saved: Saved) => void
}) {
  const queryClient = useQueryClient()
  const [pending, setPending] = useState<PendingMove[]>([])
  const queue = useRef<PendingMove[]>([])
  const update = useCallback(
    (change: (list: PendingMove[]) => PendingMove[]) => {
      queue.current = change(queue.current)
      setPending(queue.current)
      saveOutbox(kthid, queue.current)
    },
    [kthid]
  )
  // Moves left unsent by a reload, or before signing in again.
  useEffect(() => {
    const saved = loadOutbox(kthid)
    if (saved.length) update((list) => [...saved, ...list])
  }, [kthid, update])

  const onSavedRef = useRef(onSaved)
  onSavedRef.current = onSaved
  const wait = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const [stuck, setStuck] = useState(false)

  const pump = useRef(() => {})
  pump.current = () => {
    const head = queue.current[0]
    if (!head || head.sending || wait.current) return
    if (typeof navigator !== "undefined" && navigator.onLine === false) return
    update((list) =>
      list.map((m) => (m.key === head.key ? { ...m, sending: true } : m))
    )
    movePeople({
      data: { ids: head.ids, houseId: head.to, from: head.from },
      signal: patience(),
    }).then(
      (result) => {
        if (result.event !== null)
          landPatch(queryClient, {
            version: result.event,
            by: { kthid, name: "" },
            kind: "move",
            summary: "",
            upsert: { people: result.people },
          })
        update((list) => list.filter((m) => m.key !== head.key))
        setStuck(false)
        onSavedRef.current({
          move: head,
          event: result.event ?? 0,
          moved: result.people.map((p) => p.id),
          skipped: result.skipped,
        })
      },
      (error: unknown) => {
        if (isNetworkError(error) || isLoggedOut(error)) {
          // Keep it and try again; the board still shows it.
          update((list) =>
            list.map((m) =>
              m.key === head.key
                ? { ...m, sending: false, tries: m.tries + 1 }
                : m
            )
          )
          setStuck(true)
          wait.current = setTimeout(() => {
            wait.current = undefined
            pump.current()
          }, backoff(head.tries))
          return
        }
        update((list) => list.filter((m) => m.key !== head.key))
        toast.error(errorText(error, "Kunde inte flytta."))
        void queryClient.invalidateQueries({ queryKey: boardQuery.queryKey })
      }
    )
  }

  // Next in line, and straight away when the connection is back.
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs whenever the queue or the connection changes
  useEffect(() => {
    if (link === "live" && wait.current) {
      clearTimeout(wait.current)
      wait.current = undefined
    }
    pump.current()
  }, [pending, link])
  useEffect(() => {
    const now = () => {
      clearTimeout(wait.current)
      wait.current = undefined
      pump.current()
    }
    addEventListener("online", now)
    return () => {
      removeEventListener("online", now)
      clearTimeout(wait.current)
    }
  }, [])

  // Leaving with moves unsent: ask first (they'd be kept for this tab anyway).
  useEffect(() => {
    if (!pending.length) return
    const warn = (e: BeforeUnloadEvent) => e.preventDefault()
    addEventListener("beforeunload", warn)
    return () => removeEventListener("beforeunload", warn)
  }, [pending.length])

  const add = useCallback(
    (board: Board, ids: number[], to: number | null) => {
      const from: Record<string, number | null> = {}
      for (const p of board.people)
        if (ids.includes(p.id)) from[p.id] = p.houseId
      update((list) => [
        ...list,
        {
          key: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
          ids,
          to,
          from,
          sending: false,
          tries: 0,
          at: Date.now(),
        },
      ])
    },
    [update]
  )

  /** Takes back the newest move that hasn't been sent yet. */
  const takeBack = useCallback(() => {
    const last = queue.current.at(-1)
    if (!last || last.sending) return false
    update((list) => list.filter((m) => m.key !== last.key))
    return true
  }, [update])

  return { pending, stuck: stuck && pending.length > 0, add, takeBack }
}
