import {
  type CollisionDetection,
  DndContext,
  type DragEndEvent,
  DragOverlay,
  type DragStartEvent,
  KeyboardSensor,
  type Modifier,
  MouseSensor,
  rectIntersection,
  TouchSensor,
  useSensor,
  useSensors,
} from "@dnd-kit/core"
import { getEventCoordinates } from "@dnd-kit/utilities"
import { useQueryClient, useSuspenseQuery } from "@tanstack/react-query"
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react"
import { toast } from "sonner"
import { derive, withBundles } from "@/lib/housing/board"
import { undoMove } from "@/lib/housing/functions"
import { listNames, normalizeKey, shortYear } from "@/lib/housing/names"
import { errorText, isNetworkError, patience } from "@/lib/housing/net"
import { withPending } from "@/lib/housing/outbox"
import { boardQuery, historyQuery } from "@/lib/housing/queries"
import {
  type Board,
  type BoardPatch,
  type CursorSpot,
  EMOTES,
  type Person,
} from "@/lib/housing/types"
import { useLive } from "@/lib/housing/use-live"
import { CursorChat, FollowFrame, spotAt, spotOf, TITLE_SPOT } from "./chat"
import { CheerLayer, useCheer } from "./cheer"
import {
  type BoardContext,
  BoardProvider,
  createSpotlight,
  type Drag,
} from "./context"
import { Cursors } from "./cursors"
import { type DialogName, Dialogs } from "./dialogs"
import { Flares, findAnchor } from "./flares"
import { HouseSheet } from "./house-sheet"
import { buildingsOf } from "./layout"
import { ListView } from "./list-view"
import { MARKER } from "./look"
import { type FollowSpot, MapView } from "./map"
import { DragToken } from "./person-card"
import { PersonSheet } from "./person-sheet"
import { firstName, usePresenceSummary } from "./presence"
import { Queue } from "./queue"
import { SelectionBar } from "./selection-bar"
import { Stage } from "./stage"
import {
  type BoardView,
  type Filters,
  NO_FILTERS,
  TitleRow,
  Toolbar,
} from "./toolbar"
import { type Saved, useMoves } from "./use-moves"

/*
 * Boende: the whole board. Owns the selection, filters, drag and drop and
 * the live connection; the pieces read it all from the board context.
 */

const reducedMotion = () =>
  typeof window !== "undefined" &&
  window.matchMedia("(prefers-reduced-motion: reduce)").matches

/** The person's face on screen (not the one being dragged). */
function faceOf(id: number) {
  for (const el of document.querySelectorAll<HTMLElement>(
    `[data-face="${id}"]`
  ))
    if (!el.closest("[data-overlay]")) return el
  return null
}

/**
 * Faces fly from where they were to where they land when someone moves
 * people: measured before the board changes, animated after.
 */
function useFlight(board: Board) {
  const from = useRef(new Map<number, DOMRect>())
  const capture = useCallback((ids: number[], rect?: DOMRect | null) => {
    if (reducedMotion()) return
    for (const id of ids) {
      const r = rect ?? faceOf(id)?.getBoundingClientRect()
      if (r?.width) from.current.set(id, r)
    }
  }, [])
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs after each board change
  useLayoutEffect(() => {
    if (!from.current.size) return
    const list = [...from.current]
    from.current.clear()
    for (const [id, old] of list) {
      const el = faceOf(id)
      if (!el) continue
      const now = el.getBoundingClientRect()
      if (!now.width) continue
      const dx = old.left + old.width / 2 - (now.left + now.width / 2)
      const dy = old.top + old.height / 2 - (now.top + now.height / 2)
      if (Math.abs(dx) < 2 && Math.abs(dy) < 2) continue
      const scale = old.width / now.width
      // Flies in, lands a touch big, and settles: the landing everyone sees.
      el.animate(
        [
          {
            transform: `translate(${dx}px, ${dy}px) scale(${scale})`,
            zIndex: 30,
            easing: "cubic-bezier(.22, 1, .36, 1)",
          },
          {
            transform: "scale(1.16)",
            zIndex: 30,
            offset: 0.72,
            easing: "ease-in-out",
          },
          { transform: "none", zIndex: 30 },
        ],
        { duration: 620 }
      )
    }
  }, [board])
  return capture
}

/** A puff of snow over a window. */
function snowBurst(el: Element) {
  if (reducedMotion()) return
  const rect = el.getBoundingClientRect()
  for (let i = 0; i < 14; i++) {
    const flake = document.createElement("i")
    flake.className = "housing-snow"
    const angle = (Math.PI * 2 * i) / 14 + Math.random() * 0.4
    const dist = 36 + Math.random() * 40
    flake.style.left = `${rect.left + rect.width / 2}px`
    flake.style.top = `${rect.top + rect.height / 2}px`
    flake.style.setProperty("--dx", `${Math.cos(angle) * dist}px`)
    flake.style.setProperty("--dy", `${Math.sin(angle) * dist - 12}px`)
    flake.style.animationDelay = `${Math.random() * 80}ms`
    document.body.append(flake)
    setTimeout(() => flake.remove(), 1100)
  }
}

/** The drag token sits just below-right of the pointer, like a drag image. */
const besidePointer: Modifier = ({
  activatorEvent,
  draggingNodeRect,
  transform,
}) => {
  if (!activatorEvent || !draggingNodeRect) return transform
  const start = getEventCoordinates(activatorEvent)
  if (!start) return transform
  return {
    ...transform,
    x: transform.x + start.x - draggingNodeRect.left + 12,
    y: transform.y + start.y - draggingNodeRect.top + 8,
  }
}

type Tick = { key: number; name: string; color: string; summary: string }
let tickCount = 0

export function HousingBoard({ me }: { me: { kthid: string; name: string } }) {
  const queryClient = useQueryClient()
  const { data: server } = useSuspenseQuery(boardQuery)

  // Others' moves fly across the board (set up below, once the board is).
  const captureRef = useRef<(ids: number[], from?: DOMRect | null) => void>(
    () => {}
  )
  const [ticks, setTicks] = useState<Tick[]>([])
  const othersRef = useRef<Map<string, string>>(new Map())
  const onPatch = useCallback(
    (patch: BoardPatch) => {
      if (patch.by.kthid === me.kthid) return
      if (patch.upsert?.people && /^(move|undo)/.test(patch.kind))
        captureRef.current(patch.upsert.people.map((p) => p.id))
      // Several changes can share a version (SkiStar, faces).
      const key = ++tickCount
      setTicks((list) =>
        [
          ...list,
          {
            key,
            name: firstName(patch.by.name),
            color: othersRef.current.get(patch.by.kthid) ?? "#13213a",
            summary: patch.summary,
          },
        ].slice(-3)
      )
      setTimeout(
        () => setTicks((list) => list.filter((t) => t.key !== key)),
        6000
      )
    },
    [me.kthid]
  )
  const { tab, store, link, send, flares, flare, self } = useLive(onPatch)

  // My moves: on the board at once, saved in the background.
  const myMoves = useRef<number[]>([])
  const boardRef = useRef(server)
  const undoRef = useRef<(event?: number) => void>(() => {})
  const onSaved = useCallback(({ move, event, moved, skipped }: Saved) => {
    const names = (ids: number[]) =>
      ids.map((id) =>
        firstName(boardRef.current.people.find((p) => p.id === id)?.name ?? "")
      )
    if (skipped.length)
      toast(
        `${listNames(names(skipped))} hade redan flyttats av någon annan, så de stannar där.`,
        { id: `housing-skipped-${event}` }
      )
    if (!event || !moved.length) return
    myMoves.current = [...myMoves.current.slice(-30), event]
    const house =
      move.to === null
        ? "oplacerade"
        : (boardRef.current.houses.find((h) => h.id === move.to)?.name ??
          "boendet")
    const who =
      moved.length === 1 ? names(moved)[0] : `${moved.length} personer`
    toast(`${who} → ${house}`, {
      id: "housing-move",
      action: { label: "Ångra", onClick: () => undoRef.current(event) },
    })
  }, [])
  const moves = useMoves({ kthid: me.kthid, link, onSaved })
  const board = useMemo(
    () => (moves.pending.length ? withPending(server, moves.pending) : server),
    [server, moves.pending]
  )
  boardRef.current = board
  const derived = useMemo(() => derive(board), [board])
  const [cheer, cheered] = useCheer(
    board.people.length - derived.unplaced.length,
    board.people.length
  )
  const buildings = useMemo(() => buildingsOf(board.houses), [board.houses])
  const fieldsOf = (entity: "person" | "house") =>
    board.fields
      .filter((f) => f.entity === entity)
      .sort((a, b) => a.position - b.position || a.id - b.id)
  // biome-ignore lint/correctness/useExhaustiveDependencies: only when fields change
  const personFields = useMemo(() => fieldsOf("person"), [board.fields])
  // biome-ignore lint/correctness/useExhaustiveDependencies: only when fields change
  const houseFields = useMemo(() => fieldsOf("house"), [board.fields])

  const capture = useFlight(board)
  captureRef.current = capture
  const others = usePresenceSummary(store)
  othersRef.current = new Map(others.people.map((p) => [p.kthid, p.color]))

  // Selection and spotlight.
  const [selected, setSelectedState] = useState<Set<number>>(new Set())
  const setSelected = useCallback(
    (ids: number[]) => setSelectedState(new Set(ids)),
    []
  )
  const select = useCallback((id: number, mode: "only" | "toggle") => {
    setSelectedState((prev) => {
      const next = new Set(mode === "toggle" ? prev : [])
      if (prev.has(id) && (mode === "toggle" || prev.size === 1))
        next.delete(id)
      else next.add(id)
      return next
    })
  }, [])
  // People who are gone can't stay selected.
  useEffect(() => {
    setSelectedState((prev) => {
      const next = new Set([...prev].filter((id) => derived.peopleById.has(id)))
      return next.size === prev.size ? prev : next
    })
  }, [derived])
  const [spotlight] = useState(createSpotlight)
  const setHover = spotlight.set

  // Search and filters.
  const [query, setQuery] = useState("")
  const [filters, setFilters] = useState<Filters>(NO_FILTERS)
  // Digits count ("D-23", "23").
  const qKey = normalizeKey(query)
  const filtering =
    qKey.length > 0 ||
    filters.years.size > 0 ||
    filters.wishes !== null ||
    filters.fields.size > 0 ||
    filters.tags.size > 0
  const visible = useCallback(
    (id: number) => {
      const p = derived.peopleById.get(id)
      if (!p) return false
      if (
        qKey &&
        !normalizeKey(`${p.name} ${p.year} ${p.tags.join(" ")}`).includes(qKey)
      )
        return false
      if (filters.years.size && !filters.years.has(shortYear(p.year) || "?"))
        return false
      if (filters.tags.size && !p.tags.some((t) => filters.tags.has(t)))
        return false
      const info = derived.person.get(id)
      if (filters.wishes === "unmet")
        if (!info || info.state === "all" || info.state === "none") return false
      if (filters.wishes === "open" && !info?.open) return false
      if (filters.wishes === "text" && !p.wishText) return false
      if (filters.wishes === "none" && (info?.wants.length || info?.open))
        return false
      for (const key of filters.fields) {
        const [fieldId, value] = key.split("=")
        const v = p.fields[fieldId]
        if (value === undefined ? v !== true : String(v) !== value) return false
      }
      return true
    },
    [derived, qKey, filters]
  )
  // A filter on a field, option or tag that's gone would hide everyone.
  useEffect(() => {
    setFilters((prev) => {
      const fields = new Set(
        [...prev.fields].filter((key) => {
          const [id, value] = key.split("=")
          const field = board.fields.find((f) => String(f.id) === id)
          if (!field) return false
          return (
            value === undefined ||
            field.kind !== "choice" ||
            field.options.includes(value)
          )
        })
      )
      const known = new Set(derived.tags.map(([tag]) => tag))
      const tags = new Set([...prev.tags].filter((t) => known.has(t)))
      return fields.size === prev.fields.size && tags.size === prev.tags.size
        ? prev
        : { ...prev, fields, tags }
    })
  }, [board.fields, derived.tags])
  const visibleHouse = useCallback<BoardContext["visibleHouse"]>(
    (house) => {
      if (
        qKey &&
        normalizeKey(`${house.name} ${house.code ?? ""}`).includes(qKey)
      )
        return true
      const info = derived.house.get(house.id)
      if (info?.people.some((p) => visible(p.id))) return true
      return !qKey && (info?.free ?? 0) > 0
    },
    [derived, visible, qKey]
  )

  // Ctrl+Z or Ångra: an unsent move is just dropped, a saved one undone.
  const takeBack = moves.takeBack
  const undo = useCallback(
    async (event?: number) => {
      if (event === undefined && takeBack()) return
      const id = event ?? myMoves.current.pop()
      if (!id) return
      myMoves.current = myMoves.current.filter((m) => m !== id)
      try {
        const result = await undoMove({ data: { id }, signal: patience() })
        if (result.moved < result.of)
          toast(
            `${result.of - result.moved} flyttades inte tillbaka, någon har flyttat dem sedan dess.`
          )
        void queryClient.invalidateQueries({ queryKey: historyQuery.queryKey })
      } catch (error) {
        // Not reached the server: it can be tried again.
        if (isNetworkError(error)) myMoves.current.push(id)
        toast.error(errorText(error, "Kunde inte ångra."))
      }
    },
    [queryClient, takeBack]
  )
  undoRef.current = (event) => void undo(event)
  const addMove = moves.add
  const move = useCallback(
    (ids: number[], houseId: number | null, from?: DOMRect | null) => {
      const current = boardRef.current
      // People linked to live together move together (the server agrees).
      const asked = new Set(ids)
      const bundles = new Set(
        current.people.flatMap((p) =>
          asked.has(p.id) && p.bundle !== null ? [p.bundle] : []
        )
      )
      const moving = current.people
        .filter(
          (p) =>
            (asked.has(p.id) || (p.bundle !== null && bundles.has(p.bundle))) &&
            p.houseId !== houseId
        )
        .map((p) => p.id)
      if (!moving.length) return
      if (houseId !== null && !current.houses.some((h) => h.id === houseId))
        return
      capture(moving, from)
      addMove(current, moving, houseId)
      setSelectedState(new Set())
    },
    [capture, addMove]
  )

  // Full, happy windows get a puff of snow.
  const happy = useRef<Set<number> | null>(null)
  useEffect(() => {
    const now = new Set<number>()
    for (const h of board.houses) {
      const info = derived.house.get(h.id)
      if (
        info?.people.length &&
        info.free === 0 &&
        !info.over &&
        info.wished > 0 &&
        info.met === info.wished
      )
        now.add(h.id)
    }
    const before = happy.current
    happy.current = now
    if (!before) return
    for (const id of now)
      if (!before.has(id)) {
        const el = document.querySelector(`[data-anchor="house:${id}"]`)
        if (el) setTimeout(() => snowBurst(el), 380)
      }
  }, [board.houses, derived])

  // Sheets and dialogs.
  const [personId, setPersonId] = useState<number | null>(null)
  const [houseId, setHouseId] = useState<number | null>(null)
  const [dialog, setDialog] = useState<DialogName | null>(null)
  const [view, setView] = useState<BoardView>("street")
  // The building to bring into view on the street (from the map).
  const [followSpot, setFollowSpot] = useState<FollowSpot | null>(null)
  const [focusBuilding, setFocusBuilding] = useState<{ key: string } | null>(
    null
  )
  const openPerson = useCallback(
    (id: number) => {
      setHouseId(null)
      setPersonId(id)
      send({ focus: `person:${id}` })
    },
    [send]
  )
  const openHouse = useCallback(
    (id: number) => {
      setPersonId(null)
      setHouseId(id)
      send({ focus: `house:${id}` })
    },
    [send]
  )
  // What I look at when no sheet is open (a building on the map).
  const restFocus = useRef<string | null>(null)
  const sheetOpen = useRef(false)
  sheetOpen.current = personId !== null || houseId !== null
  const rest = useCallback(
    (focus: string | null) => {
      restFocus.current = focus
      if (!sheetOpen.current) send({ focus })
    },
    [send]
  )
  const closeSheets = () => {
    setPersonId(null)
    setHouseId(null)
    send({ focus: restFocus.current })
  }

  // My pointer, for everyone else's screens.
  const scroller = useRef<HTMLDivElement | null>(null)
  const pointer = useRef<{ x: number; y: number } | null>(null)
  const mySpot = useRef<CursorSpot | null>(null)
  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      pointer.current = { x: e.clientX, y: e.clientY }
      const target = e.target instanceof Element ? e.target : null
      const cursor = spotAt(e.clientX, e.clientY, target)
      mySpot.current = cursor
      send({ cursor })
    }
    const away = () => send({ cursor: null })
    const onOut = (e: PointerEvent) => {
      if (!e.relatedTarget) away()
    }
    const onVisibility = () => {
      if (document.visibilityState === "hidden") away()
    }
    addEventListener("pointermove", onMove, { passive: true })
    document.addEventListener("pointerout", onOut)
    addEventListener("blur", away)
    document.addEventListener("visibilitychange", onVisibility)
    return () => {
      removeEventListener("pointermove", onMove)
      document.removeEventListener("pointerout", onOut)
      removeEventListener("blur", away)
      document.removeEventListener("visibilitychange", onVisibility)
    }
  }, [send])

  // Drag and drop.
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, {
      activationConstraint: { delay: 220, tolerance: 8 },
    }),
    useSensor(KeyboardSensor)
  )
  const [drag, setDrag] = useState<Drag | null>(null)
  const dragRef = useRef<Drag | null>(null)
  dragRef.current = drag
  const collision = useCallback<CollisionDetection>((args) => {
    const { pointerCoordinates } = args
    if (!pointerCoordinates) return rectIntersection(args)
    for (const el of document.elementsFromPoint(
      pointerCoordinates.x,
      pointerCoordinates.y
    )) {
      const id = el.closest<HTMLElement>("[data-drop]")?.dataset.drop
      if (id && args.droppableContainers.some((c) => c.id === id))
        return [{ id }]
    }
    return []
  }, [])

  // Near the street's edges while dragging, it scrolls by itself.
  useEffect(() => {
    if (!drag) return
    let frame = 0
    const tick = () => {
      frame = requestAnimationFrame(tick)
      const el = scroller.current
      const p = pointer.current
      if (!el || !p) return
      const rect = el.getBoundingClientRect()
      if (p.y < rect.top || p.y > rect.bottom) return
      const edge = 72
      if (p.x < rect.left + edge)
        el.scrollLeft -= Math.ceil((rect.left + edge - p.x) / 5)
      else if (p.x > rect.right - edge)
        el.scrollLeft += Math.ceil((p.x - (rect.right - edge)) / 5)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [drag])

  const onDragStart = (e: DragStartEvent) => {
    const id = e.active.data.current?.personId as number | undefined
    if (!id) return
    // Friends linked to live together come along.
    const ids = withBundles(selected.has(id) ? [...selected] : [id], derived)
    setDrag({ ids, over: null })
    send({ dragging: ids, over: null })
    setHover(null)
  }
  const onDragOver = (over: string | null) => {
    if (dragRef.current?.over === over) return
    setDrag((d) => (d ? { ...d, over } : d))
    send({ over })
  }
  const onDragEnd = (e: DragEndEvent) => {
    const current = dragRef.current
    setDrag(null)
    send({ dragging: null, over: null })
    const over = e.over?.id
    if (!current || typeof over !== "string") return
    const rect = document
      .querySelector("[data-overlay] [data-face]")
      ?.getBoundingClientRect()
    if (over === "pool") void move(current.ids, null, rect)
    else if (over.startsWith("house:"))
      void move(current.ids, Number(over.slice(6)), rect)
  }

  // Keyboard: Escape clears the selection, Ctrl+Z undoes my last move.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null
      if (target?.closest("input, textarea, select, [contenteditable]")) return
      // Sheets, dialogs and menus have their own keys.
      if (
        document.querySelector(
          "[role=dialog], [role=alertdialog], [role=menu], [role=listbox]"
        )
      )
        return
      if (e.key === "Escape") setSelectedState(new Set())
      if (e.metaKey || e.ctrlKey || e.altKey) {
        // handled below (undo)
      } else if (e.key === "/") {
        e.preventDefault()
        setChatting(true)
      } else if (/^[1-6]$/.test(e.key) && !e.repeat) {
        const emote = EMOTES[Number(e.key) - 1]
        flare("emote", mySpot.current ?? TITLE_SPOT, emote)
      }
      if (
        (e.metaKey || e.ctrlKey) &&
        !e.shiftKey &&
        e.key.toLowerCase() === "z"
      ) {
        e.preventDefault()
        void undo()
      }
    }
    addEventListener("keydown", onKey)
    return () => removeEventListener("keydown", onKey)
  }, [undo, flare])

  // Alt-click points at something for everyone.
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (!e.altKey || e.button !== 0) return
      const spot = spotAt(e.clientX, e.clientY, e.target as Element | null)
      if (!spot) return
      e.preventDefault()
      e.stopPropagation()
      flare("ping", spot)
    }
    addEventListener("click", onClick, true)
    return () => removeEventListener("click", onClick, true)
  }, [flare])

  // Cursor chat ("/").
  const [chatting, setChatting] = useState(false)

  // Which view I'm in, for anyone following me.
  useEffect(() => send({ view }), [view, send])

  // Following someone: their view, what they open, and their pointer.
  const [following, setFollowing] = useState<string | null>(null)
  const follow = useRef({ openHouse, openPerson, closeSheets: () => {} })
  follow.current = { openHouse, openPerson, closeSheets }
  useEffect(() => {
    if (!following) return
    let lastFocus: string | null | undefined
    let lastView: string | null = null
    let lastLook = 0
    const update = () => {
      const them = store
        .get()
        .filter((p) => p.kthid === following)
        .sort((a, b) => b.at - a.at)[0]
      if (!them) {
        setFollowing(null)
        return
      }
      if (them.view && them.view !== lastView) {
        lastView = them.view
        setView(them.view)
      }
      if (them.focus !== lastFocus) {
        lastFocus = them.focus
        const [kind, id] = (them.focus ?? "").split(":")
        if (kind === "house") follow.current.openHouse(Number(id))
        else if (kind === "person") follow.current.openPerson(Number(id))
        else follow.current.closeSheets()
        if (kind === "spot" || !kind)
          setFollowSpot({ id: kind ? Number(id) : null })
      }
      const now = Date.now()
      if (!them.cursor || now - lastLook < 700) return
      if (them.cursor.anchor === "map") {
        lastLook = now
        dispatchEvent(new CustomEvent("boende:look", { detail: them.cursor }))
        return
      }
      const el = findAnchor(them.cursor.anchor)
      const clip = el?.closest("[data-clip]")?.getBoundingClientRect()
      const r = el?.getBoundingClientRect()
      if (
        el &&
        clip &&
        r &&
        (r.right < clip.left ||
          r.left > clip.right ||
          r.bottom < clip.top ||
          r.top > clip.bottom)
      ) {
        lastLook = now
        el.scrollIntoView({
          behavior: "smooth",
          block: "nearest",
          inline: "center",
        })
      }
    }
    update()
    const stop = (e: Event) => {
      if ((e.target as Element | null)?.closest?.("[data-follow-ui]")) return
      setFollowing(null)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setFollowing(null)
    }
    addEventListener("pointerdown", stop, true)
    addEventListener("wheel", stop, { capture: true, passive: true })
    addEventListener("keydown", onKey)
    const unsubscribe = store.subscribe(update)
    return () => {
      unsubscribe()
      removeEventListener("pointerdown", stop, true)
      removeEventListener("wheel", stop, true)
      removeEventListener("keydown", onKey)
    }
  }, [following, store])
  const followed = following
    ? others.people.find((p) => p.kthid === following)
    : undefined

  const context: BoardContext = {
    me,
    board,
    derived,
    personFields,
    houseFields,
    selected,
    select,
    setSelected,
    spotlight,
    setHover,
    visible,
    visibleHouse,
    filtering,
    move: (ids, houseId) => void move(ids, houseId),
    openPerson,
    openHouse,
    send,
    rest,
    others,
    drag,
  }

  const dragged = drag?.ids
    .map((id) => derived.peopleById.get(id))
    .filter((p): p is Person => !!p)

  return (
    <BoardProvider value={context}>
      <DndContext
        id="housing-board"
        sensors={sensors}
        collisionDetection={collision}
        onDragStart={onDragStart}
        onDragOver={(e) =>
          onDragOver(typeof e.over?.id === "string" ? e.over.id : null)
        }
        onDragEnd={onDragEnd}
        onDragCancel={() => {
          setDrag(null)
          send({ dragging: null, over: null })
        }}
        autoScroll={{ threshold: { x: 0, y: 0.12 } }}
      >
        {/* Fills the screen under the header: the street grows, the queue stays docked. */}
        <div
          data-housing-board
          className="-mb-6 flex h-[calc(100dvh-5rem)] min-h-[34rem] min-w-0 flex-col gap-3 max-sm:h-auto max-sm:min-h-[calc(100dvh-4rem)] squat:h-auto md:-mb-8 md:h-[calc(100dvh-5.5rem)] md:gap-4 md:short:gap-2.5"
        >
          <TitleRow
            me={me}
            following={following}
            onFollow={(kthid) =>
              setFollowing(kthid === following ? null : kthid)
            }
            onReact={(emote, el) => flare("emote", spotOf(el), emote)}
            link={link}
            waiting={moves.pending.length}
            stuck={moves.stuck}
          />
          <Toolbar
            query={query}
            setQuery={setQuery}
            filters={filters}
            setFilters={setFilters}
            view={view}
            setView={setView}
            open={setDialog}
            onAddPerson={() => setDialog("add-person")}
          />
          {view === "street" ? (
            <Stage
              buildings={buildings}
              scroller={scroller}
              focus={focusBuilding}
            />
          ) : view === "map" ? (
            <MapView
              follow={followSpot}
              onShowStreet={(key) => {
                setView("street")
                setFocusBuilding({ key })
              }}
            />
          ) : (
            <ListView />
          )}
          {/* Phones scroll the page; the queue stays in reach at the bottom. */}
          <div className="relative z-20 -mx-4 shrink-0 max-sm:sticky max-sm:bottom-0 md:-mx-8">
            <SelectionBar />
            <Queue
              years={filters.years}
              setYears={(years) => setFilters({ ...filters, years })}
            />
          </div>
        </div>
        <DragOverlay
          dropAnimation={null}
          zIndex={70}
          modifiers={[besidePointer]}
          className="pointer-events-none"
        >
          {dragged?.length ? (
            <div data-overlay className="pointer-events-none w-max">
              <DragToken people={dragged} />
            </div>
          ) : null}
        </DragOverlay>
      </DndContext>

      {ticks.length > 0 && (
        <output className="pointer-events-none fixed top-16 right-4 z-40 flex flex-col items-end gap-1.5">
          {ticks.map((t) => (
            <span
              key={t.key}
              className="flex max-w-sm items-center gap-2 bg-white px-2.5 py-1.5 text-xs shadow-[0_8px_24px_-16px_rgb(19_33_58/45%)] ring-1 ring-foreground/5 animate-in fade-in-0 slide-in-from-right-4"
            >
              <b
                className="px-1.5 text-[11px] leading-4 text-white"
                style={{ background: t.color }}
              >
                {t.name}
              </b>
              <span className="truncate">{t.summary}</span>
            </span>
          ))}
        </output>
      )}

      <Cursors store={store} peopleById={derived.peopleById} />
      <Flares bus={flares} me={tab} />
      <CheerLayer cheer={cheer} onDone={cheered} />
      {chatting && (
        <CursorChat
          pointer={pointer}
          color={MARKER[self.current?.color ?? "blue"]}
          send={send}
          onClose={() => setChatting(false)}
        />
      )}
      {followed && (
        <FollowFrame viewer={followed} onStop={() => setFollowing(null)} />
      )}
      <PersonSheet
        id={personId}
        onClose={closeSheets}
        onOpenHouse={openHouse}
        onOpenPerson={openPerson}
      />
      <HouseSheet
        id={houseId}
        onClose={closeSheets}
        onOpenPerson={openPerson}
      />
      <Dialogs
        open={dialog}
        setOpen={setDialog}
        onOpenPerson={openPerson}
        onUndo={(id) => void undo(id)}
      />
    </BoardProvider>
  )
}
