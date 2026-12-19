import { type QueryClient, useQueryClient } from "@tanstack/react-query"
import { useEffect, useRef, useState, useSyncExternalStore } from "react"
import { applyPatch } from "./board"
import { boardQuery, historyQuery } from "./queries"
import type {
  Board,
  BoardPatch,
  BoardViewName,
  CursorSpot,
  Emote,
  Flare,
  LiveMessage,
  Presence,
} from "./types"

/*
 * The board's live connection: changes from others land in the query cache,
 * and everyone's cursors and drags in a small store the overlay reads.
 *
 * One stream per tab (each tab is its own cursor). If the connection drops,
 * EventSource reconnects by itself, or it's reopened by hand after an HTTP
 * error; the server says hello with its version every time, and a board
 * that fell behind is fetched again.
 */

/** The live connection: opening, open, lost, or signed out. */
export type Link = "connecting" | "live" | "down" | "out"

/**
 * A change from the server into the cached board. One that comes in after a
 * newer one (two saves finishing at once, or a save that read more before
 * sending) could undo it, so the board is fetched again instead.
 */
export function landPatch(queryClient: QueryClient, patch: BoardPatch) {
  const board = queryClient.getQueryData<Board>(boardQuery.queryKey)
  if (!board || patch.reload || patch.version < board.version) {
    void queryClient.invalidateQueries({ queryKey: boardQuery.queryKey })
    return
  }
  queryClient.setQueryData<Board>(boardQuery.queryKey, (b) =>
    b ? applyPatch(b, patch) : b
  )
  // A fetch on its way may have left before this change: ask again.
  if (queryClient.isFetching({ queryKey: boardQuery.queryKey }))
    void queryClient.invalidateQueries({ queryKey: boardQuery.queryKey })
}

type Listener = () => void

/** Others' cursors, by tab. A store, so moving cursors don't re-render the board. */
export class PresenceStore {
  private map = new Map<string, Presence>()
  private listeners = new Set<Listener>()
  private snapshot: Presence[] = []
  me: string

  constructor(me: string) {
    this.me = me
  }

  subscribe = (listener: Listener) => {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }
  get = () => this.snapshot

  private changed() {
    this.snapshot = [...this.map.values()]
    for (const listener of this.listeners) listener()
  }
  set(presence: Presence) {
    if (presence.id === this.me) return
    this.map.set(presence.id, presence)
    this.changed()
  }
  remove(id: string) {
    if (this.map.delete(id)) this.changed()
  }
  reset(list: Presence[]) {
    this.map = new Map(
      list.filter((p) => p.id !== this.me).map((p) => [p.id, p])
    )
    this.changed()
  }
}

export type MyPresence = {
  cursor: CursorSpot | null
  dragging: number[] | null
  over: string | null
  focus: string | null
  view: BoardViewName | null
  say: string | null
}

/** Reactions and pings as they come in (mine too, straight away). */
export class FlareBus {
  private listeners = new Set<(flare: Flare) => void>()
  subscribe = (listener: (flare: Flare) => void) => {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }
  emit(flare: Flare) {
    for (const listener of this.listeners) listener(flare)
  }
}

const SEND_EVERY_MS = 70

export function useLive(onPatch?: (patch: BoardPatch) => void) {
  const queryClient = useQueryClient()
  const [tab] = useState(() =>
    typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID()
      : Math.random().toString(36).slice(2) + Date.now().toString(36)
  )
  const [store] = useState(() => new PresenceStore(tab))
  const [flares] = useState(() => new FlareBus())
  const self = useRef<Presence | null>(null)
  const [link, setLink] = useState<Link>("connecting")
  const live = useRef(false)
  const onPatchRef = useRef(onPatch)
  onPatchRef.current = onPatch
  // Called once the stream is open again, to send my cursor and view.
  const resend = useRef(() => {})
  // The server forgot this tab (it restarted, or dropped it): open again.
  const rejoin = useRef(() => {})

  useEffect(() => {
    let source: EventSource | null = null
    let retry: ReturnType<typeof setTimeout> | undefined
    let attempt = 0
    let lastSeen = Date.now()
    let stopped = false

    const handle = (message: LiveMessage) => {
      if (message.type === "hello") {
        self.current = message.presences.find((p) => p.id === tab) ?? null
        store.reset(message.presences)
        const board = queryClient.getQueryData<Board>(boardQuery.queryKey)
        if (!board || board.version !== message.version)
          void queryClient.invalidateQueries({ queryKey: boardQuery.queryKey })
        resend.current()
        return
      }
      if (message.type === "presence") return store.set(message.presence)
      if (message.type === "leave") return store.remove(message.id)
      if (message.type === "flare") {
        if (message.flare.tab !== tab) flares.emit(message.flare)
        return
      }
      const { patch } = message
      landPatch(queryClient, patch)
      void queryClient.invalidateQueries({ queryKey: historyQuery.queryKey })
      onPatchRef.current?.(patch)
    }

    const open = () => {
      if (stopped) return
      clearTimeout(retry)
      source?.close()
      lastSeen = Date.now()
      const s = new EventSource(`/api/boende/events?tab=${tab}`)
      source = s
      s.onopen = () => {
        attempt = 0
        lastSeen = Date.now()
        live.current = true
        setLink("live")
      }
      s.addEventListener("ping", () => {
        lastSeen = Date.now()
      })
      s.onmessage = (e) => {
        lastSeen = Date.now()
        try {
          handle(JSON.parse(e.data))
        } catch {
          // Malformed; ignore.
        }
      }
      s.onerror = () => {
        live.current = false
        setLink((now) => (now === "out" ? now : "down"))
        if (s.readyState === EventSource.CLOSED) {
          const delay = Math.min(1000 * 2 ** attempt++, 15_000)
          retry = setTimeout(open, delay)
          void whyClosed()
        }
      }
    }
    // The stream was refused: find out if it's because we're signed out.
    const whyClosed = async () => {
      try {
        const res = await fetch("/api/boende/presence", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: "{}",
        })
        if (res.status === 401) setLink("out")
      } catch {
        // Offline; the retries go on.
      }
    }
    const lost = () => {
      live.current = false
      setLink((now) => (now === "out" ? now : "down"))
    }
    let rejoined = 0
    rejoin.current = () => {
      if (Date.now() - rejoined < 10_000) return
      rejoined = Date.now()
      open()
    }
    const watchdog = setInterval(() => {
      if (Date.now() - lastSeen > 40_000) open()
    }, 5000)
    const wake = () => {
      if (
        document.visibilityState === "visible" &&
        Date.now() - lastSeen > 20_000
      )
        open()
    }
    // Back online: don't wait for the next retry.
    const back = () => {
      // A stream that looks open after going offline may be dead.
      if (!live.current || source?.readyState !== EventSource.OPEN) {
        attempt = 0
        open()
      }
    }
    document.addEventListener("visibilitychange", wake)
    addEventListener("online", back)
    addEventListener("offline", lost)
    open()
    return () => {
      stopped = true
      clearInterval(watchdog)
      clearTimeout(retry)
      document.removeEventListener("visibilitychange", wake)
      removeEventListener("online", back)
      removeEventListener("offline", lost)
      source?.close()
    }
  }, [queryClient, store, flares, tab])

  // Long gone: the others' cursors and faces are out of date, so let go of
  // them (the stream's hello brings them back).
  useEffect(() => {
    if (link === "live") return
    const t = setTimeout(() => store.reset([]), 5000)
    return () => clearTimeout(t)
  }, [link, store])

  // Sending my cursor: at most every 70 ms, latest state wins.
  const mine = useRef<MyPresence>({
    cursor: null,
    dragging: null,
    over: null,
    focus: null,
    view: null,
    say: null,
  })
  const pending = useRef(false)
  const inFlight = useRef(false)
  const lastSent = useRef(0)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)

  const flush = useRef(() => {})
  flush.current = () => {
    if (inFlight.current) return
    // Nobody can see it while the stream is down; sent again once it's back.
    if (!live.current) return
    pending.current = false
    inFlight.current = true
    lastSent.current = Date.now()
    fetch("/api/boende/presence", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ tab, ...mine.current }),
      keepalive: true,
    })
      .then((res) => {
        if (res.status === 409) rejoin.current()
      })
      .catch(() => {})
      .finally(() => {
        inFlight.current = false
        if (pending.current) schedule.current()
      })
  }
  const schedule = useRef(() => {})
  schedule.current = () => {
    pending.current = true
    if (timer.current || inFlight.current) return
    const wait = Math.max(0, SEND_EVERY_MS - (Date.now() - lastSent.current))
    timer.current = setTimeout(() => {
      timer.current = undefined
      flush.current()
    }, wait)
  }

  const [send] = useState(() => (next: Partial<MyPresence>) => {
    mine.current = { ...mine.current, ...next }
    schedule.current()
  })
  resend.current = () => schedule.current()

  // A reaction or ping: shown here at once, sent to everyone else.
  const [flare] = useState(
    () =>
      (kind: Flare["kind"], spot: CursorSpot, emote: Emote | null = null) => {
        const me = self.current
        if (!me) return
        const next: Flare = {
          id: Math.random().toString(36).slice(2, 12),
          tab,
          kthid: me.kthid,
          name: me.name,
          color: me.color,
          kind,
          emote,
          spot,
        }
        flares.emit(next)
        void fetch("/api/boende/flare", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ tab, id: next.id, kind, emote, spot }),
        }).catch(() => {})
      }
  )

  return { tab, store, link, send, flares, flare, self }
}

const NOBODY: Presence[] = []

/** Everyone else with the board open. */
export function usePresences(store: PresenceStore) {
  return useSyncExternalStore(store.subscribe, store.get, () => NOBODY)
}
