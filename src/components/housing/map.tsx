import {
  CableCarIcon,
  KeyIcon,
  MapTrifoldIcon,
  MinusIcon,
  MountainsIcon,
  PlusIcon,
  StarIcon,
  TrainIcon,
  UsersThreeIcon,
  XIcon,
} from "@phosphor-icons/react"
import {
  memo,
  useEffect,
  useLayoutEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
} from "react"
import { isMatched } from "@/lib/housing/board"
import type { House } from "@/lib/housing/types"
import { cn } from "@/lib/utils"
import { Button } from "../ui/button"
import { useBoard } from "./context"
import { Unit } from "./facade"
import { Face } from "./face"
import { type AareMap, type AarePlace, EXTENT, metres } from "./map-geo"
import { landmark, type Spot, spotsOf } from "./map-match"
import { formatRating, ratingTone } from "./reviews"
import { Peek } from "./stage"

/*
 * Karta: Åre as a piste map, with our buildings on it. Each building gets a
 * sign at the side of the map with who lives there, tied to its roof by a
 * line; open one to see its apartments and move people in. The map itself
 * is OpenStreetMap's, drawn in the board's own colours.
 */

type View = { s: number; x: number; y: number }
type Box = { minX: number; minY: number; maxX: number; maxY: number }
type Region = { left: number; top: number; width: number; height: number }

let loaded: AareMap | null = null
let loading: Promise<AareMap> | null = null

/** The map's data (140 KB), once; a failed fetch can be tried again. */
function fetchAare() {
  // Asked again each time, so a new map shows up (304 when unchanged).
  loading ??= fetch("/boende/aare-map.json", { cache: "no-cache" })
    .then((res) => {
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      return res.json() as Promise<AareMap>
    })
    .then((map) => {
      loaded = map
      return map
    })
    .catch((error) => {
      loading = null
      throw error
    })
  return loading
}

function useAare() {
  const [data, setData] = useState(loaded)
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)
  // biome-ignore lint/correctness/useExhaustiveDependencies: `attempt` asks again
  useEffect(() => {
    if (loaded) return
    let live = true
    setFailed(false)
    fetchAare().then(
      (map) => live && setData(map),
      () => live && setFailed(true)
    )
    return () => {
      live = false
    }
  }, [attempt])
  // By itself after a while, or as soon as we're back online.
  useEffect(() => {
    if (!failed) return
    const again = () => setAttempt((n) => n + 1)
    const t = setTimeout(again, 8000)
    addEventListener("online", again)
    return () => {
      clearTimeout(t)
      removeEventListener("online", again)
    }
  }, [failed])
  return { data, failed, retry: () => setAttempt((n) => n + 1) }
}

const PISTES = {
  green: "#1f9d55",
  blue: "#1f6feb",
  red: "#d93b3b",
  black: "#13213a",
} as const

/** The map without our buildings: drawn once, moved as one. */
const Layers = memo(function Layers({ data }: { data: AareMap }) {
  const line = {
    fill: "none",
    vectorEffect: "non-scaling-stroke",
    strokeLinecap: "round",
    strokeLinejoin: "round",
  } as const
  return (
    <>
      <defs>
        <pattern
          id="aare-trees"
          width="26"
          height="24"
          patternUnits="userSpaceOnUse"
        >
          <path d="M7 2l5 10H2zM20 14l5 9h-10z" fill="#bcd2c3" />
        </pattern>
      </defs>
      <rect width={EXTENT.width} height={EXTENT.height} fill="#f6f9fc" />
      <g>
        {data.forest.map((d) => (
          <path key={d.slice(0, 24)} d={d} fill="#e1ece5" />
        ))}
      </g>
      <g fill="url(#aare-trees)">
        {data.forest.map((d) => (
          <path key={d.slice(0, 24)} d={d} />
        ))}
      </g>
      {data.water.map((d) => (
        <path key={d.slice(0, 24)} d={d} fill="#bdd8ee" fillRule="evenodd" />
      ))}
      <path d={data.buildings} fill="#d9e1ea" />
      <path
        d={data.roads.path}
        stroke="#bccadb"
        strokeWidth={1}
        strokeDasharray="2 3"
        {...line}
      />
      <path d={data.roads.minor} stroke="#d5dee8" strokeWidth={4} {...line} />
      <path d={data.roads.minor} stroke="#fff" strokeWidth={2.5} {...line} />
      <path d={data.roads.major} stroke="#d9c79f" strokeWidth={6} {...line} />
      <path d={data.roads.major} stroke="#fff7e3" strokeWidth={4} {...line} />
      <path d={data.rail} stroke="#13213a" strokeWidth={3} {...line} />
      <path
        d={data.rail}
        stroke="#fff"
        strokeWidth={1.5}
        strokeDasharray="6 6"
        {...line}
        strokeLinecap="butt"
      />
      {(Object.keys(PISTES) as (keyof typeof PISTES)[]).map((key) => (
        <path
          key={key}
          d={data.pistes[key]}
          stroke={PISTES[key]}
          strokeWidth={2.5}
          strokeOpacity={0.85}
          {...line}
        />
      ))}
      {data.lifts.map((lift) => (
        <g key={lift.d.slice(0, 24)}>
          <path d={lift.d} stroke="#13213a" strokeWidth={1.25} {...line} />
          <path
            d={lift.d}
            stroke="#13213a"
            strokeWidth={4}
            strokeDasharray="0 18"
            {...line}
          />
        </g>
      ))}
    </>
  )
})

const ease = (t: number) => 1 - (1 - t) ** 3

function boxOf(spots: Spot[], pad: number): Box {
  return {
    minX: Math.min(...spots.map((s) => s.x)) - pad,
    minY: Math.min(...spots.map((s) => s.y)) - pad,
    maxX: Math.max(...spots.map((s) => s.x)) + pad,
    maxY: Math.max(...spots.map((s) => s.y)) + pad,
  }
}

function fitBox(box: Box, region: Region, max = 4): View {
  const w = box.maxX - box.minX
  const h = box.maxY - box.minY
  const s = Math.min(region.width / w, region.height / h, max)
  return {
    s,
    x: region.left + (region.width - w * s) / 2 - box.minX * s,
    y: region.top + (region.height - h * s) / 2 - box.minY * s,
  }
}

/** Everyone placed in a spot's houses. */
function residents(spot: Spot, info: ReturnType<typeof useBoard>["derived"]) {
  return spot.houses.flatMap((h) => info.house.get(h.id)?.people ?? [])
}

function spotRating(
  spot: Spot,
  derived: ReturnType<typeof useBoard>["derived"]
) {
  const stars = spot.houses.flatMap(
    (h) =>
      derived.house
        .get(h.id)
        ?.reviews.flatMap((r) => (r.rating ? [r.rating] : [])) ?? []
  )
  return stars.length ? stars.reduce((a, b) => a + b, 0) / stars.length : null
}

const TONE_FILL = { good: "#1f9d55", ok: "#e2a10b", poor: "#d93b3b" } as const

/** The building someone I follow has open (a new object each time). */
export type FollowSpot = { id: number | null }

export function MapView({
  onShowStreet,
  follow,
}: {
  onShowStreet: (building: string) => void
  follow?: FollowSpot | null
}) {
  const ctx = useBoard()
  const { data, failed, retry } = useAare()
  const box = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState({ w: 0, h: 0 })
  const [view, setView] = useState<View | null>(null)
  const viewRef = useRef(view)
  viewRef.current = view
  const [open, setOpen] = useState<string | null>(null)
  const [hot, setHot] = useState<string | null>(null)
  const [friends, setFriends] = useState(true)
  const [byRating, setByRating] = useState(false)
  const [peek, setPeek] = useState<{ house: House; el: HTMLElement } | null>(
    null
  )
  const peekTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)

  const { spots, lost } = useMemo(
    () =>
      data
        ? spotsOf(ctx.board.houses, data.places)
        : { spots: [] as Spot[], lost: [] as House[] },
    [data, ctx.board.houses]
  )
  const openSpot = spots.find((s) => s.key === open) ?? null

  useLayoutEffect(() => {
    const el = box.current
    if (!el) return
    const measure = () => setSize({ w: el.clientWidth, h: el.clientHeight })
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  // How the signs sit: in a column on each side on wide maps, one on
  // narrow ones, a row along the bottom on phones, and out of the way of an
  // open building.
  const wide = size.w >= 680
  const strip = size.w > 0 && size.w < 640
  const cardW = size.w >= 1000 ? 236 : size.w >= 640 ? 196 : 150
  const drawerW = openSpot ? Math.min(size.w >= 900 ? 500 : size.w, size.w) : 0
  const phoneDrawer = openSpot && size.w < 900
  const region: Region = strip
    ? {
        left: 24,
        top: 40,
        width: size.w - 48,
        height: Math.max(
          120,
          phoneDrawer ? size.h * 0.42 - 40 - 24 : size.h - 40 - 48 - 116
        ),
      }
    : {
        left: wide ? cardW + 56 : 16,
        top: 56,
        width: Math.max(
          120,
          size.w -
            (phoneDrawer ? 0 : drawerW) -
            (wide ? 2 * (cardW + 56) : cardW + 72)
        ),
        height: Math.max(120, (phoneDrawer ? size.h * 0.42 : size.h) - 56 - 64),
      }

  const kabin = data ? landmark(data.places, /kabinbanan/i) : null
  const ago = data ? landmark(data.places, /^AGO\b/i) : null
  const station = data?.labels.find((l) => l.kind === "station") ?? null

  // The village: our buildings, Kabinbanan and the station.
  const village = () => {
    if (!spots.length) return null
    const box = boxOf(spots, 40)
    for (const p of [kabin, station])
      if (p && metres([p.x, p.y], [box.minX, box.minY]) < 1500) {
        box.minX = Math.min(box.minX, p.x - 40)
        box.maxX = Math.max(box.maxX, p.x + 40)
        box.minY = Math.min(box.minY, p.y - 30)
        box.maxY = Math.max(box.maxY, p.y + 30)
      }
    return fitBox(box, region, 3)
  }
  const everything = () =>
    fitBox(
      { minX: 0, minY: 0, maxX: EXTENT.width, maxY: EXTENT.height },
      { left: 0, top: 0, width: size.w, height: size.h }
    )
  const minScale = size.w
    ? Math.min(size.w / EXTENT.width, size.h / EXTENT.height) * 0.9
    : 0.05

  // Gliding between views: zoom in log space so it feels even, and move
  // the middle of the screen in a straight line.
  const frame = useRef(0)
  const glide = (to: View | null) => {
    cancelAnimationFrame(frame.current)
    const from = viewRef.current
    if (!to) return
    if (!from || window.matchMedia("(prefers-reduced-motion: reduce)").matches)
      return setView(to)
    const { w, h } = size
    const start = performance.now()
    const tick = (now: number) => {
      const t = ease(Math.min(1, (now - start) / 700))
      const s = from.s * (to.s / from.s) ** t
      const cx = (w / 2 - from.x) / from.s
      const cy = (h / 2 - from.y) / from.s
      const mx = cx + ((w / 2 - to.x) / to.s - cx) * t
      const my = cy + ((h / 2 - to.y) / to.s - cy) * t
      setView({ s, x: w / 2 - mx * s, y: h / 2 - my * s })
      if (t < 1) frame.current = requestAnimationFrame(tick)
    }
    frame.current = requestAnimationFrame(tick)
  }

  // Starts on the village; follows the window size until someone pans.
  const moved = useRef(false)
  // biome-ignore lint/correctness/useExhaustiveDependencies: re-fit when the layout changes
  useEffect(() => {
    if (!size.w) return
    // Nothing of ours on the map (yet): all of Åre.
    if (!spots.length) {
      if (!viewRef.current) setView(everything())
      return
    }
    if (!viewRef.current) setView(village())
    else if (!moved.current) glide(village())
  }, [size.w, size.h, spots.length, open])

  // Which building I have open, for anyone following me; and theirs.
  const rest = ctx.rest
  useEffect(() => {
    const first = spots.find((s) => s.key === open)?.houses[0]
    rest(first ? `spot:${first.id}` : null)
  }, [open, spots, rest])
  useEffect(() => () => rest(null), [rest])
  const shown = useRef<FollowSpot | null>(null)
  useEffect(() => {
    if (!follow || follow === shown.current || !spots.length) return
    shown.current = follow
    const spot = spots.find((s) => s.houses.some((h) => h.id === follow.id))
    setOpen(spot?.key ?? null)
  }, [follow, spots])

  // Following someone on the map: keep their pointer in view.
  const glideRef = useRef(glide)
  glideRef.current = glide
  useEffect(() => {
    const onLook = (e: Event) => {
      const spot = (e as CustomEvent<{ x: number; y: number }>).detail
      const v = viewRef.current
      if (!v || !box.current) return
      const { clientWidth: w, clientHeight: h } = box.current
      const sx = spot.x * EXTENT.width * v.s + v.x
      const sy = spot.y * EXTENT.height * v.s + v.y
      if (sx > w * 0.15 && sx < w * 0.85 && sy > h * 0.15 && sy < h * 0.85)
        return
      moved.current = true
      glideRef.current({
        s: v.s,
        x: w / 2 - spot.x * EXTENT.width * v.s,
        y: h / 2 - spot.y * EXTENT.height * v.s,
      })
    }
    addEventListener("boende:look", onLook)
    return () => removeEventListener("boende:look", onLook)
  }, [])

  const zoomAt = (factor: number, px: number, py: number) => {
    const v = viewRef.current
    if (!v) return
    moved.current = true
    const s = Math.min(8, Math.max(minScale, v.s * factor))
    const k = s / v.s
    setView({ s, x: px - (px - v.x) * k, y: py - (py - v.y) * k })
  }

  // Wheel to zoom (needs a non-passive listener to keep the page still).
  useEffect(() => {
    const el = box.current
    if (!el) return
    const onWheel = (e: WheelEvent) => {
      if ((e.target as Element).closest("[data-map-ui]")) return
      e.preventDefault()
      const rect = el.getBoundingClientRect()
      cancelAnimationFrame(frame.current)
      zoomAt(
        Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0018)),
        e.clientX - rect.left,
        e.clientY - rect.top
      )
    }
    el.addEventListener("wheel", onWheel, { passive: false })
    return () => el.removeEventListener("wheel", onWheel)
  })

  // Drag to pan, pinch to zoom.
  const pointers = useRef(new Map<number, { x: number; y: number }>())
  const gesture = useRef<{
    dist: number
    view: View
    mid: { x: number; y: number }
  } | null>(null)
  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if ((e.target as Element).closest("[data-map-ui]")) return
    if (e.pointerType === "mouse" && e.button !== 0) return
    cancelAnimationFrame(frame.current)
    e.currentTarget.setPointerCapture(e.pointerId)
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
    gesture.current = null
  }
  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const last = pointers.current.get(e.pointerId)
    const v = viewRef.current
    if (!last || !v) return
    const rect = e.currentTarget.getBoundingClientRect()
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
    moved.current = true
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()]
      const dist = Math.hypot(a.x - b.x, a.y - b.y)
      const mid = {
        x: (a.x + b.x) / 2 - rect.left,
        y: (a.y + b.y) / 2 - rect.top,
      }
      if (!gesture.current) gesture.current = { dist, view: v, mid }
      const g = gesture.current
      const s = Math.min(8, Math.max(minScale, (g.view.s * dist) / g.dist))
      const k = s / g.view.s
      setView({
        s,
        x: mid.x - (g.mid.x - g.view.x) * k,
        y: mid.y - (g.mid.y - g.view.y) * k,
      })
      return
    }
    setView({ ...v, x: v.x + e.clientX - last.x, y: v.y + e.clientY - last.y })
  }
  const onPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    pointers.current.delete(e.pointerId)
    gesture.current = null
  }

  // Lines from each sign to its roof, redrawn without re-rendering (and when
  // a column of signs scrolls).
  const leaders = useRef<SVGSVGElement>(null)
  const [, redraw] = useReducer((n: number) => n + 1, 0)
  useLayoutEffect(() => {
    const svg = leaders.current
    const root = box.current
    if (!svg || !root || !view) return
    const origin = root.getBoundingClientRect()
    for (const path of svg.querySelectorAll<SVGPathElement>("[data-leader]")) {
      const spot = spots.find((s) => s.key === path.dataset.leader)
      const card = root.querySelector<HTMLElement>(
        `[data-card="${CSS.escape(path.dataset.leader ?? "")}"]`
      )
      if (!spot || !card) {
        path.setAttribute("d", "")
        continue
      }
      const r = card.getBoundingClientRect()
      const column = card.parentElement?.getBoundingClientRect()
      if (column && (r.bottom < column.top + 8 || r.top > column.bottom - 8)) {
        path.setAttribute("d", "")
        continue
      }
      const tx = spot.x * view.s + view.x
      const ty = spot.y * view.s + view.y
      const left = r.left - origin.left
      const right = r.right - origin.left
      const fromLeft = right < tx
      const sx = fromLeft ? right : left
      const sy = r.top - origin.top + Math.min(26, r.height / 2)
      const bend = fromLeft ? sx + 18 : sx - 18
      path.setAttribute("d", `M${sx} ${sy}H${bend}L${tx} ${ty}`)
    }
  })

  // Friends living apart: lines between their buildings.
  const apart = useMemo(() => {
    const spotOf = new Map<number, number>()
    spots.forEach((spot, i) => {
      for (const h of spot.houses) spotOf.set(h.id, i)
    })
    const pairs = new Map<string, { a: number; b: number; n: number }>()
    for (const wish of ctx.board.wishes) {
      if (!isMatched(wish)) continue
      const from = ctx.derived.peopleById.get(wish.personId)?.houseId
      const to = ctx.derived.peopleById.get(wish.targetId)?.houseId
      if (!from || !to) continue
      const a = spotOf.get(from)
      const b = spotOf.get(to)
      if (a === undefined || b === undefined || a === b) continue
      const key = a < b ? `${a}-${b}` : `${b}-${a}`
      const pair = pairs.get(key) ?? {
        a: Math.min(a, b),
        b: Math.max(a, b),
        n: 0,
      }
      pair.n++
      pairs.set(key, pair)
    }
    return [...pairs.values()]
  }, [spots, ctx.board.wishes, ctx.derived])
  const apartCount = apart.reduce((n, p) => n + p.n, 0)

  // While dragging, resting on a sign opens its building.
  const spring = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  useEffect(() => {
    if (!ctx.drag) clearTimeout(spring.current)
  }, [ctx.drag])

  const onPeek = (house: House | null, el: HTMLElement | null) => {
    clearTimeout(peekTimer.current)
    if (!house || !el) return setPeek(null)
    peekTimer.current = setTimeout(() => setPeek({ house, el }), 450)
  }

  const keysAtKabin = ctx.board.houses.some((h) =>
    /kabinban/i.test(h.facts.keys ?? "")
  )
  const keysToAgo = ctx.board.houses.some((h) =>
    /\bAGO\b/.test(h.facts.keyReturn ?? "")
  )

  const ready = data && view && size.w > 0
  const cluster = spots.length ? boxOf(spots, 20) : null
  const clusterScreen =
    cluster && view
      ? {
          left: cluster.minX * view.s + view.x,
          right: cluster.maxX * view.s + view.x,
          top: cluster.minY * view.s + view.y,
          bottom: cluster.maxY * view.s + view.y,
        }
      : null
  const folded =
    !strip && (!clusterScreen || clusterScreen.right - clusterScreen.left < 70)

  // Signs: west half on the left, east half on the right, top to bottom.
  const sorted = [...spots].sort((a, b) => a.x - b.x)
  const half = wide ? Math.ceil(sorted.length / 2) : 0
  const columns = [
    sorted.slice(0, half).sort((a, b) => a.y - b.y),
    sorted.slice(half).sort((a, b) => a.y - b.y),
  ]
  const centreY = clusterScreen
    ? (clusterScreen.top + clusterScreen.bottom) / 2
    : 0
  // Short maps get signs without faces, and scroll if even those don't fit.
  const room = (phoneDrawer ? size.h * 0.42 : size.h) - 52 - 56
  const dense = Math.max(columns[0].length, columns[1].length) * 92 > room + 8
  const columnStyle = (side: 0 | 1, count: number): React.CSSProperties => {
    const height = Math.min(room, count * (dense ? 40 : 92))
    const top = Math.min(
      Math.max(centreY - height / 2, 52),
      Math.max(52, 52 + room - height)
    )
    if (!clusterScreen) return { display: "none" }
    return side === 0
      ? {
          top,
          maxHeight: room + 16,
          left: Math.max(12, clusterScreen.left - 56 - cardW),
          width: cardW + 16,
        }
      : {
          top,
          maxHeight: room + 16,
          left: Math.min(
            clusterScreen.right + 56,
            size.w - (phoneDrawer ? 0 : drawerW) - cardW - 12
          ),
          width: cardW + 16,
        }
  }

  const labelShown = (kind: string) =>
    !view
      ? false
      : kind === "peak" || kind === "lake"
        ? true
        : kind === "station"
          ? view.s > 0.06
          : kind === "lift"
            ? view.s > 0.12 && view.s < 3
            : view.s > 0.18

  return (
    <div className="housing-map relative -mx-4 min-h-0 flex-1 overflow-hidden max-sm:min-h-[max(21rem,55dvh)] squat:min-h-[85dvh] md:mx-0">
      {/* biome-ignore lint/a11y/noStaticElementInteractions: panning is for pointers; the buttons zoom and the signs open by keyboard */}
      <div
        ref={box}
        data-clip
        className="absolute inset-0 touch-none select-none"
        style={{ cursor: pointers.current.size ? "grabbing" : "grab" }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onDoubleClick={(e) => {
          if ((e.target as Element).closest("[data-map-ui]")) return
          const rect = e.currentTarget.getBoundingClientRect()
          zoomAt(2, e.clientX - rect.left, e.clientY - rect.top)
        }}
      >
        {ready && (
          <>
            <div
              data-anchor="map"
              className="absolute top-0 left-0 origin-top-left"
              style={{
                width: EXTENT.width,
                height: EXTENT.height,
                transform: `translate(${view.x}px, ${view.y}px) scale(${view.s})`,
              }}
            >
              <svg
                aria-hidden
                width={EXTENT.width}
                height={EXTENT.height}
                viewBox={`0 0 ${EXTENT.width} ${EXTENT.height}`}
                className="block"
              >
                <Layers data={data} />
                {spots.map((spot) => {
                  const rating = spotRating(spot, ctx.derived)
                  const lit = hot === spot.key || open === spot.key
                  const fill =
                    byRating && rating !== null
                      ? TONE_FILL[ratingTone(rating)]
                      : byRating
                        ? "#b8c4d2"
                        : "#8b5a33"
                  return spot.place ? (
                    <path
                      key={spot.key}
                      d={spot.place.d}
                      fill={lit ? "#1f6feb" : fill}
                      stroke="#fff"
                      strokeWidth={1.5}
                      vectorEffect="non-scaling-stroke"
                      className="transition-[fill] duration-200"
                    />
                  ) : (
                    <circle
                      key={spot.key}
                      cx={spot.x}
                      cy={spot.y}
                      r={9}
                      fill={lit ? "#1f6feb" : fill}
                      stroke="#fff"
                      strokeWidth={1.5}
                      vectorEffect="non-scaling-stroke"
                    />
                  )
                })}
                {friends &&
                  apart.map((pair) => {
                    const a = spots[pair.a]
                    const b = spots[pair.b]
                    const mx = (a.x + b.x) / 2
                    const my = (a.y + b.y) / 2
                    const d = metres([a.x, a.y], [b.x, b.y])
                    // Bow the line so pairs going both ways don't overlap.
                    const cx = mx + ((b.y - a.y) / d) * d * 0.25
                    const cy = my - ((b.x - a.x) / d) * d * 0.25
                    return (
                      <path
                        key={`${pair.a}-${pair.b}`}
                        d={`M${a.x} ${a.y}Q${cx} ${cy} ${b.x} ${b.y}`}
                        fill="none"
                        stroke="#d93b3b"
                        strokeWidth={1 + Math.min(pair.n, 6) * 0.4}
                        strokeOpacity={0.75}
                        strokeDasharray="5 4"
                        strokeLinecap="round"
                        vectorEffect="non-scaling-stroke"
                        className="housing-apart"
                      >
                        <title>
                          {pair.n} önskemål mellan {a.name} och {b.name}
                        </title>
                      </path>
                    )
                  })}
              </svg>
            </div>

            {data.labels
              .filter((l) => labelShown(l.kind))
              .map((l) => (
                <span
                  key={`${l.text}-${l.x}`}
                  aria-hidden
                  className="map-label pointer-events-none absolute"
                  data-kind={l.kind}
                  style={{
                    left: l.x * view.s + view.x,
                    top: l.y * view.s + view.y,
                  }}
                >
                  {l.kind === "peak" && (
                    <svg
                      aria-hidden
                      viewBox="0 0 10 8"
                      className="mr-1 inline size-2.5"
                    >
                      <path d="M5 0l5 8H0z" fill="currentColor" />
                    </svg>
                  )}
                  {l.text}
                </span>
              ))}

            {kabin && view.s > 0.08 && (
              <Landmark
                x={kabin.x * view.s + view.x}
                y={kabin.y * view.s + view.y}
                icon={<CableCarIcon weight="fill" className="size-3.5" />}
                label="Kabinbanan"
                note={keysAtKabin ? "Nycklar hämtas" : undefined}
              />
            )}
            {ago && keysToAgo && view.s > 0.5 && (
              <Landmark
                x={ago.x * view.s + view.x}
                y={ago.y * view.s + view.y}
                icon={<KeyIcon weight="fill" className="size-3.5" />}
                label="AGO"
                note="Nycklar lämnas"
              />
            )}
            {station && view.s > 0.08 && (
              <Landmark
                x={station.x * view.s + view.x}
                y={station.y * view.s + view.y}
                icon={<TrainIcon weight="fill" className="size-3.5" />}
                label="Tåget"
              />
            )}

            <svg
              ref={leaders}
              aria-hidden
              className="pointer-events-none absolute inset-0 size-full overflow-visible"
            >
              {!folded &&
                !strip &&
                spots.map((spot) => (
                  <path
                    key={spot.key}
                    data-leader={spot.key}
                    fill="none"
                    stroke={
                      hot === spot.key || open === spot.key
                        ? "#1f6feb"
                        : "#13213a"
                    }
                    strokeOpacity={
                      hot === spot.key || open === spot.key ? 1 : 0.45
                    }
                    strokeWidth={
                      hot === spot.key || open === spot.key ? 2 : 1.25
                    }
                    markerEnd="url(#map-dot)"
                  />
                ))}
              <defs>
                <marker
                  id="map-dot"
                  viewBox="0 0 10 10"
                  refX="5"
                  refY="5"
                  markerWidth="6"
                  markerHeight="6"
                >
                  <circle
                    cx="5"
                    cy="5"
                    r="4"
                    fill="#fff"
                    stroke="#13213a"
                    strokeWidth="2"
                  />
                </marker>
              </defs>
            </svg>

            {strip ? (
              <div
                className={cn(
                  "absolute inset-x-0 bottom-11 z-10 flex snap-x scroll-px-3 gap-2 overflow-x-auto px-3 pt-1 pb-2 [scrollbar-width:none]",
                  phoneDrawer && "hidden"
                )}
              >
                {sorted.map((spot) => (
                  <SpotCard
                    key={spot.key}
                    spot={spot}
                    open={open === spot.key}
                    onOpen={() => setOpen(open === spot.key ? null : spot.key)}
                    onHot={(on) => setHot(on ? spot.key : null)}
                    className="w-44 shrink-0 snap-start"
                  />
                ))}
              </div>
            ) : folded && clusterScreen ? (
              <button
                type="button"
                data-map-ui
                onClick={() => {
                  moved.current = false
                  glide(village())
                }}
                className="map-sign absolute z-10 -translate-x-1/2 -translate-y-full"
                style={{
                  left: (clusterScreen.left + clusterScreen.right) / 2,
                  top: clusterScreen.top - 6,
                }}
              >
                <span className="trail-sign text-sm">Våra boenden</span>
                <span className="text-[11px] font-semibold tabular-nums opacity-80">
                  {ctx.board.people.length - ctx.derived.unplaced.length}/
                  {ctx.board.people.length}
                </span>
              </button>
            ) : (
              ([0, 1] as const).map((side) => (
                <div
                  key={side}
                  className="absolute z-10 -m-2 flex flex-col gap-2 overflow-y-auto overscroll-contain p-2 [scrollbar-width:none]"
                  style={columnStyle(side, columns[side].length)}
                  onScroll={redraw}
                >
                  {columns[side].map((spot) => (
                    <SpotCard
                      key={spot.key}
                      dense={dense}
                      spot={spot}
                      open={open === spot.key}
                      onOpen={() =>
                        setOpen(open === spot.key ? null : spot.key)
                      }
                      onHot={(on) => {
                        setHot(on ? spot.key : null)
                        clearTimeout(spring.current)
                        if (on && ctx.drag && open !== spot.key)
                          spring.current = setTimeout(
                            () => setOpen(spot.key),
                            380
                          )
                      }}
                    />
                  ))}
                </div>
              ))
            )}
          </>
        )}
        {!data && (
          <div className="absolute inset-0 grid place-items-center text-xs text-muted-foreground">
            {failed ? (
              <span className="flex items-center gap-2">
                Kunde inte hämta kartan.
                <Button size="sm" variant="outline" onClick={retry}>
                  Försök igen
                </Button>
              </span>
            ) : (
              "Hämtar kartan…"
            )}
          </div>
        )}
      </div>

      {openSpot && (
        <SpotDrawer
          spot={openSpot}
          kabin={kabin}
          station={station}
          onClose={() => setOpen(null)}
          onPeek={onPeek}
          onShowStreet={onShowStreet}
          className={
            phoneDrawer
              ? "inset-x-0 bottom-0 h-[58%]"
              : "top-3 right-3 bottom-3"
          }
          style={phoneDrawer ? undefined : { width: drawerW - 12 }}
        />
      )}

      <div
        data-map-ui
        className="absolute bottom-2.5 left-3 z-20 flex flex-wrap items-center gap-1.5"
      >
        <div className="flex bg-white shadow-[0_1px_0_rgb(19_33_58/4%),0_8px_24px_-16px_rgb(19_33_58/25%)]">
          <MapButton
            label="Byn"
            icon={<MapTrifoldIcon />}
            onClick={() => {
              moved.current = false
              glide(village())
            }}
          />
          <MapButton
            label="Hela Åre"
            icon={<MountainsIcon />}
            onClick={() => {
              moved.current = true
              glide(everything())
            }}
          />
        </div>
        {apartCount > 0 && (
          <MapButton
            label={`Isär ${apartCount}`}
            short={`${apartCount}`}
            title="Önskemål mellan olika hus"
            icon={<UsersThreeIcon />}
            pressed={friends}
            onClick={() => setFriends(!friends)}
            className="bg-white shadow-[0_8px_24px_-16px_rgb(19_33_58/25%)]"
          />
        )}
        <MapButton
          label="Betyg"
          title="Färga husen efter betyg"
          icon={<StarIcon weight={byRating ? "fill" : "regular"} />}
          pressed={byRating}
          onClick={() => setByRating(!byRating)}
          className="bg-white shadow-[0_8px_24px_-16px_rgb(19_33_58/25%)]"
        />
        {lost.length > 0 && (
          <span className="bg-white/85 px-2 text-[11px] leading-7 text-muted-foreground">
            {lost.length} utan plats
          </span>
        )}
      </div>

      <div
        data-map-ui
        className={cn(
          "absolute bottom-2.5 z-20 flex items-center bg-white shadow-[0_1px_0_rgb(19_33_58/4%),0_8px_24px_-16px_rgb(19_33_58/25%)]",
          openSpot && !phoneDrawer ? "hidden" : "right-3"
        )}
      >
        <button
          type="button"
          aria-label="Zooma ut"
          onClick={() => zoomAt(1 / 1.5, size.w / 2, size.h / 2)}
          className="grid size-7 place-items-center hover:bg-muted"
        >
          <MinusIcon className="size-3.5" />
        </button>
        <button
          type="button"
          aria-label="Zooma in"
          onClick={() => zoomAt(1.5, size.w / 2, size.h / 2)}
          className="grid size-7 place-items-center hover:bg-muted"
        >
          <PlusIcon className="size-3.5" />
        </button>
      </div>
      <a
        data-map-ui
        href="https://www.openstreetmap.org/copyright"
        target="_blank"
        rel="noreferrer"
        className="absolute top-1 left-2 z-20 text-[10px] text-muted-foreground/80 hover:underline"
      >
        © OpenStreetMap
      </a>

      {peek && <Peek house={peek.house} el={peek.el} />}
    </div>
  )
}

function MapButton({
  label,
  short,
  icon,
  onClick,
  pressed,
  title,
  className,
}: {
  label: string
  /** What's left of the label on phones (the icon alone if unset). */
  short?: string
  icon: React.ReactNode
  onClick: () => void
  pressed?: boolean
  title?: string
  className?: string
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={title ?? label}
      aria-label={label}
      aria-pressed={pressed}
      className={cn(
        "flex h-7 items-center gap-1.5 px-2.5 text-xs max-sm:px-2 font-medium hover:bg-muted [&_svg]:size-3.5",
        pressed && "bg-secondary text-foreground",
        className
      )}
    >
      {icon}
      <span className="max-sm:hidden">{label}</span>
      {short && <span className="sm:hidden">{short}</span>}
    </button>
  )
}

function Landmark({
  x,
  y,
  icon,
  label,
  note,
}: {
  x: number
  y: number
  icon: React.ReactNode
  label: string
  note?: string
}) {
  return (
    <span
      className="map-landmark pointer-events-none absolute z-[5] -translate-x-1/2 -translate-y-1/2"
      style={{ left: x, top: y }}
    >
      <span className="map-landmark-icon">{icon}</span>
      <span className="flex flex-col leading-tight">
        <b>{label}</b>
        {note && <small>{note}</small>}
      </span>
    </span>
  )
}

/** A building's sign at the side of the map. */
function SpotCard({
  spot,
  open,
  onOpen,
  onHot,
  dense = false,
  className,
}: {
  spot: Spot
  open: boolean
  onOpen: () => void
  onHot: (on: boolean) => void
  /** Just the sign, for short maps. */
  dense?: boolean
  className?: string
}) {
  const { derived, others } = useBoard()
  const people = residents(spot, derived)
  const beds = spot.houses.reduce((n, h) => n + h.beds + h.extraBeds, 0)
  const rating = spotRating(spot, derived)
  const watching = [
    ...(others.focus.get(`spot:${spot.houses[0].id}`) ?? []),
    ...spot.houses.flatMap((h) => others.focus.get(`house:${h.id}`) ?? []),
  ]
  const share = beds ? Math.min(1, people.length / beds) : 0
  return (
    <button
      type="button"
      data-map-ui
      data-card={spot.key}
      data-anchor={`spot:${spot.houses[0].id}`}
      aria-expanded={open}
      onClick={onOpen}
      onPointerEnter={() => onHot(true)}
      onPointerLeave={() => onHot(false)}
      className={cn("map-card", className)}
      data-open={open ? "" : undefined}
      style={
        watching[0]
          ? ({ "--c": watching[0].color } as React.CSSProperties)
          : undefined
      }
      data-watched={watching.length ? "" : undefined}
    >
      <span className="map-card-sign">
        <b className="trail-sign truncate pt-px text-[15px] leading-[1.2]">
          {spot.name}
        </b>
        <span className="shrink-0 text-[11px] font-semibold tabular-nums opacity-90">
          {people.length}/{beds}
        </span>
      </span>
      <span
        className={cn(
          "flex min-h-9 items-center gap-2 px-2 py-1.5",
          dense && "hidden"
        )}
      >
        <span className="flex min-w-0 flex-1 -space-x-1.5 overflow-hidden">
          {people.slice(0, 9).map((p) => (
            <Face
              key={p.id}
              person={p}
              size={22}
              face={p.id}
              className="ring-2 ring-white"
            />
          ))}
          {people.length === 0 && (
            <span className="text-[11px] text-muted-foreground">
              {spot.houses.length === 1
                ? "1 lägenhet · tomt"
                : `${spot.houses.length} lägenheter · tomt`}
            </span>
          )}
          {people.length > 9 && (
            <span className="z-10 grid h-[22px] place-items-center bg-white pl-2.5 text-[11px] font-semibold text-muted-foreground">
              +{people.length - 9}
            </span>
          )}
        </span>
        {rating !== null && (
          <span className="rating-badge" data-tone={ratingTone(rating)}>
            <StarIcon weight="fill" aria-hidden />
            {formatRating(rating)}
          </span>
        )}
      </span>
      <span aria-hidden className="h-1 bg-[#e1e9f2]">
        <i
          className="block h-full bg-(--piste-green) transition-[width] duration-500"
          style={{ width: `${share * 100}%` }}
        />
      </span>
    </button>
  )
}

/** An open building: its apartments as windows, to move people in and out. */
function SpotDrawer({
  spot,
  kabin,
  station,
  onClose,
  onPeek,
  onShowStreet,
  className,
  style,
}: {
  spot: Spot
  kabin: AarePlace | null
  station: { x: number; y: number } | null
  onClose: () => void
  onPeek: (house: House | null, el: HTMLElement | null) => void
  onShowStreet: (building: string) => void
  className?: string
  style?: React.CSSProperties
}) {
  const { derived } = useBoard()
  const people = residents(spot, derived)
  const beds = spot.houses.reduce((n, h) => n + h.beds + h.extraBeds, 0)
  const rating = spotRating(spot, derived)
  const distance = (to: { x: number; y: number } | null) =>
    to ? Math.round(metres([spot.x, spot.y], [to.x, to.y]) / 10) * 10 : null
  const toKabin = distance(kabin)
  const toStation = distance(station)
  const address =
    spot.place?.street && spot.place.number
      ? `${spot.place.street} ${spot.place.number}`
      : (spot.houses.find((h) => h.address)?.address ?? null)
  const building = spot.houses[0]?.building
  return (
    <aside
      data-map-ui
      aria-label={spot.name}
      className={cn(
        "absolute z-30 flex flex-col bg-white shadow-[0_1px_0_rgb(19_33_58/4%),0_24px_48px_-24px_rgb(19_33_58/50%)] animate-in fade-in-0 slide-in-from-right-6 duration-200",
        className
      )}
      style={style}
    >
      <header className="flex items-start gap-3 border-b border-border/70 p-4 pb-3">
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <h2 className="trail-sign truncate pt-0.5 text-2xl leading-[1.15]">
            {spot.name}
          </h2>
          <p className="flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-muted-foreground tabular-nums">
            {address && <span>{address}</span>}
            <span>
              <b className="font-semibold text-foreground">{people.length}</b>/
              {beds} platser
            </span>
            {rating !== null && (
              <span className="rating-badge" data-tone={ratingTone(rating)}>
                <StarIcon weight="fill" aria-hidden />
                {formatRating(rating)}
              </span>
            )}
          </p>
          <p className="flex flex-wrap gap-x-3 text-xs text-muted-foreground">
            {toKabin !== null && (
              <span className="inline-flex items-center gap-1">
                <CableCarIcon className="size-3.5" />
                {toKabin} m till Kabinbanan
              </span>
            )}
            {toStation !== null && (
              <span className="inline-flex items-center gap-1">
                <TrainIcon className="size-3.5" />
                {toStation} m till tåget
              </span>
            )}
          </p>
        </div>
        {building && (
          <Button
            size="sm"
            variant="outline"
            onClick={() => onShowStreet(building)}
          >
            Fasaden
          </Button>
        )}
        <button
          type="button"
          aria-label="Stäng"
          onClick={onClose}
          className="grid size-8 place-items-center text-muted-foreground hover:text-foreground"
        >
          <XIcon className="size-4" />
        </button>
      </header>
      <div className="grid flex-1 auto-rows-min grid-cols-[repeat(auto-fill,minmax(13rem,1fr))] gap-2 overflow-y-auto bg-[#eef4fa] p-3 [scrollbar-width:thin]">
        {spot.houses.map((house) => (
          <Unit key={house.id} house={house} onPeek={onPeek} />
        ))}
      </div>
    </aside>
  )
}
