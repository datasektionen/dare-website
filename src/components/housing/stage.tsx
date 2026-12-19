import {
  CaretLeftIcon,
  CaretRightIcon,
  MinusIcon,
  PlusIcon,
} from "@phosphor-icons/react"
import { type RefObject, useEffect, useRef, useState } from "react"
import { type House, SKISTAR_FEATURES } from "@/lib/housing/types"
import { cn } from "@/lib/utils"
import { useBoard } from "./context"
import { Facade, factsLine } from "./facade"
import type { Building } from "./layout"
import { skistarImage } from "./look"
import { firstName } from "./presence"
import { RatingBadge } from "./reviews"

/** Height of the snow the buildings stand on. */
const GROUND = 44

/*
 * The street: buildings side by side on a snowy slope under a blue sky.
 * Scrolls sideways; the mountains stay put behind it.
 */

function Mountains() {
  return (
    <svg
      aria-hidden
      viewBox="0 0 1200 420"
      preserveAspectRatio="xMidYMax slice"
      className="pointer-events-none absolute inset-x-0 bottom-10 h-[78%] w-full"
    >
      <path
        d="M0 420V330C150 300 300 262 430 228C560 194 650 130 770 86C840 60 890 56 940 72C1020 98 1100 160 1200 196V420Z"
        fill="#d3e6f7"
      />
      <path
        d="M690 128C730 104 760 88 790 76C820 64 850 58 880 60C860 70 838 84 820 96C800 92 780 104 760 120C740 116 712 124 690 128Z"
        fill="#fff"
        opacity=".8"
      />
      <path
        d="M0 420V372C120 352 260 330 380 318C520 304 600 278 700 262C820 244 940 250 1060 272C1120 284 1170 300 1200 308V420Z"
        fill="#e3eef9"
      />
    </svg>
  )
}

/** The photo card shown when hovering a window. */
export function Peek({ house, el }: { house: House; el: HTMLElement }) {
  const { derived, houseFields } = useBoard()
  const info = derived.house.get(house.id)
  const rect = el.getBoundingClientRect()
  const width = 260
  const image = house.skistar?.images[0]
  const latest = info?.reviews.find((r) => r.text)
  const height = (image ? 236 : 110) + (latest ? 34 : 0)
  const above = rect.top > height + 70
  const left = Math.min(
    Math.max(rect.left + rect.width / 2 - width / 2, 8),
    window.innerWidth - width - 8
  )
  const top = above ? rect.top - height - 10 : rect.bottom + 10
  // A building's page lists what some apartment in it has; skip those.
  const features = (
    house.skistarStatus === "ok" ? (house.skistar?.features ?? []) : []
  )
    .filter((f) => f !== "closeToLift" && f !== "wifi")
    .map((f) => SKISTAR_FEATURES[f])
  const lift = house.skistar?.liftDistance ?? house.facts.liftDistance
  return (
    <div
      aria-hidden
      className="pointer-events-none fixed z-40 flex flex-col gap-1.5 bg-white p-2 pb-2.5 shadow-[0_1px_0_rgb(19_33_58/4%),0_16px_32px_-16px_rgb(19_33_58/45%)] ring-1 ring-foreground/5 animate-in fade-in-0 zoom-in-95 duration-150"
      style={{ left, top, width }}
    >
      {image && (
        <img
          src={skistarImage(image, 22)}
          alt=""
          className="h-32 w-full bg-muted object-cover"
        />
      )}
      <div className="flex items-baseline justify-between gap-2 px-1">
        <b className="trail-sign truncate pt-px text-lg leading-[1.2]">
          {house.name}
        </b>
        <RatingBadge info={info} count className="self-center" />
      </div>
      <p className="px-1 text-xs text-muted-foreground">
        {factsLine(house, houseFields)}
        {lift ? ` · ${lift} m till lift` : ""}
      </p>
      {features.length > 0 && (
        <p className="truncate px-1 text-xs text-muted-foreground">
          {features.join(" · ")}
        </p>
      )}
      {latest && (
        <p className="line-clamp-2 px-1 text-xs italic">
          ”{latest.text}”{" "}
          <span className="not-italic text-muted-foreground">
            – {firstName(latest.name)}
          </span>
        </p>
      )}
      {info && (
        <p className="px-1 text-xs font-medium">
          {info.people.length} av {house.beds + house.extraBeds} platser
          {info.wished > 0 && (
            <span className="text-muted-foreground">
              {" "}
              · {info.met}/{info.wished} önskemål
            </span>
          )}
        </p>
      )}
    </div>
  )
}

export function Stage({
  buildings,
  scroller,
  focus,
}: {
  buildings: Building[]
  scroller: RefObject<HTMLDivElement | null>
  /** A building to bring into view (a new object each time). */
  focus?: { key: string } | null
}) {
  const { drag } = useBoard()
  const [peek, setPeek] = useState<{ house: House; el: HTMLElement } | null>(
    null
  )
  const peekTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const [active, setActive] = useState<string | null>(null)
  const [edges, setEdges] = useState({ left: false, right: false })

  const onPeek = (house: House | null, el: HTMLElement | null) => {
    clearTimeout(peekTimer.current)
    if (!house || !el) return setPeek(null)
    peekTimer.current = setTimeout(() => setPeek({ house, el }), 450)
  }
  useEffect(() => () => clearTimeout(peekTimer.current), [])
  useEffect(() => {
    if (drag) {
      clearTimeout(peekTimer.current)
      setPeek(null)
    }
  }, [drag])

  // Which building is in view, and whether there's more to either side.
  // biome-ignore lint/correctness/useExhaustiveDependencies: re-observe when the buildings change
  useEffect(() => {
    const root = scroller.current
    if (!root) return
    const update = () =>
      setEdges({
        left: root.scrollLeft > 4,
        right: root.scrollLeft + root.clientWidth < root.scrollWidth - 4,
      })
    update()
    const seen = new Map<string, number>()
    const observer = new IntersectionObserver(
      (entries) => {
        for (const e of entries)
          seen.set(
            (e.target as HTMLElement).dataset.building ?? "",
            e.intersectionRatio
          )
        let best: string | null = null
        let ratio = 0
        for (const [key, r] of seen)
          if (r > ratio) {
            best = key
            ratio = r
          }
        setActive(best)
      },
      { root, threshold: [0, 0.25, 0.5, 0.75, 1] }
    )
    for (const el of root.querySelectorAll("[data-building]"))
      observer.observe(el)
    root.addEventListener("scroll", update, { passive: true })
    const resize = new ResizeObserver(update)
    resize.observe(root)
    return () => {
      observer.disconnect()
      resize.disconnect()
      root.removeEventListener("scroll", update)
    }
  }, [buildings, scroller])

  // Keep the building in view visible in the strip of names.
  const strip = useRef<HTMLDivElement>(null)
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs when the building in view changes
  useEffect(() => {
    const box = strip.current
    const el = box?.querySelector('[aria-current="true"]')
    if (!box || !el) return
    const a = el.getBoundingClientRect()
    const b = box.getBoundingClientRect()
    if (a.left < b.left) box.scrollBy({ left: a.left - b.left - 8 })
    else if (a.right > b.right) box.scrollBy({ left: a.right - b.right + 8 })
  }, [active])

  const jump = (key: string) =>
    scroller.current
      ?.querySelector(`[data-building="${CSS.escape(key)}"]`)
      ?.scrollIntoView({
        behavior: "smooth",
        inline: "center",
        block: "nearest",
      })

  // biome-ignore lint/correctness/useExhaustiveDependencies: only when asked
  useEffect(() => {
    if (!focus) return
    const timer = setTimeout(() => jump(focus.key), 60)
    return () => clearTimeout(timer)
  }, [focus])

  const nudge = (dir: 1 | -1) =>
    scroller.current?.scrollBy({
      left: dir * scroller.current.clientWidth * 0.7,
      behavior: "smooth",
    })

  // Grab the sky to pan, like a map.
  const pan = useRef<{
    x: number
    y: number
    left: number
    top: number
    id: number
  } | null>(null)

  // Zoom: fits the tallest building by default; − and + to change.
  const street = useRef<HTMLDivElement>(null)
  const [fit, setFit] = useState(1)
  const [chosen, setChosen] = useState<number | null>(null)
  const zoom = chosen ?? fit
  const zoomRef = useRef(zoom)
  zoomRef.current = zoom
  useEffect(() => {
    const saved = Number(localStorage.getItem("boende-zoom"))
    if (saved >= 0.4 && saved <= 1.5) setChosen(saved)
  }, [])
  const choose = (next: number | null) => {
    setChosen(next)
    if (next === null) localStorage.removeItem("boende-zoom")
    else localStorage.setItem("boende-zoom", String(next))
  }
  // biome-ignore lint/correctness/useExhaustiveDependencies: re-measure when the buildings change
  useEffect(() => {
    const root = scroller.current
    const el = street.current
    if (!root || !el) return
    let first = true
    const measure = () => {
      const natural = el.getBoundingClientRect().height / zoomRef.current
      if (!natural) return
      const room = root.clientHeight - GROUND
      // Short screens scroll instead of shrinking faces and text past
      // reading (and tapping) size.
      const floor = root.clientWidth < 640 ? 0.85 : 0.72
      setFit(
        Math.min(1, Math.max(floor, Math.floor((room / natural) * 100) / 100))
      )
      if (first) {
        first = false
        root.scrollTop = root.scrollHeight
      }
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(root)
    return () => observer.disconnect()
  }, [buildings, scroller])

  return (
    <div className="housing-sky relative -mx-4 min-h-0 flex-1 max-sm:min-h-[max(19rem,50dvh)] squat:min-h-[85dvh] md:mx-0">
      <Mountains />
      <div
        ref={scroller}
        data-clip
        className="absolute inset-0 overflow-auto overscroll-contain [scrollbar-width:thin]"
        onPointerDown={(e) => {
          if (e.pointerType !== "mouse" || e.button !== 0) return
          if ((e.target as Element).closest("button, [data-drop], a")) return
          pan.current = {
            x: e.clientX,
            y: e.clientY,
            left: e.currentTarget.scrollLeft,
            top: e.currentTarget.scrollTop,
            id: e.pointerId,
          }
          e.currentTarget.setPointerCapture(e.pointerId)
        }}
        onPointerMove={(e) => {
          if (!pan.current || pan.current.id !== e.pointerId) return
          e.currentTarget.scrollLeft =
            pan.current.left - (e.clientX - pan.current.x)
          e.currentTarget.scrollTop =
            pan.current.top - (e.clientY - pan.current.y)
        }}
        onPointerUp={() => {
          pan.current = null
        }}
        onPointerCancel={() => {
          pan.current = null
        }}
      >
        <div className="flex min-h-full w-max min-w-full flex-col justify-end">
          <div
            ref={street}
            data-anchor="stage"
            className="flex w-max items-end gap-20 px-14 pt-16 md:px-16"
            style={{ zoom }}
          >
            {buildings.map((building, i) => (
              <Facade
                key={building.key}
                building={building}
                index={i}
                onPeek={onPeek}
              />
            ))}
          </div>
          <div className="housing-ground shrink-0" style={{ height: GROUND }} />
        </div>
      </div>

      <div className="absolute right-3 bottom-2.5 z-10 flex items-center bg-white shadow-[0_1px_0_rgb(19_33_58/4%),0_8px_24px_-16px_rgb(19_33_58/25%)]">
        <button
          type="button"
          aria-label="Zooma ut"
          onClick={() =>
            choose(Math.max(0.4, Math.round((zoom - 0.1) * 10) / 10))
          }
          className="grid size-7 place-items-center hover:bg-muted"
        >
          <MinusIcon className="size-3.5" />
        </button>
        <button
          type="button"
          onClick={() => choose(null)}
          title="Anpassa efter höjden"
          className={cn(
            "h-7 w-11 text-[11px] font-medium tabular-nums hover:bg-muted",
            chosen === null && "text-muted-foreground"
          )}
        >
          {Math.round(zoom * 100)}%
        </button>
        <button
          type="button"
          aria-label="Zooma in"
          onClick={() =>
            choose(Math.min(1.5, Math.round((zoom + 0.1) * 10) / 10))
          }
          className="grid size-7 place-items-center hover:bg-muted"
        >
          <PlusIcon className="size-3.5" />
        </button>
      </div>

      {buildings.length > 1 && (
        <nav
          aria-label="Byggnader"
          className="pointer-events-none absolute top-3 right-3 left-3 flex justify-end"
        >
          <div
            ref={strip}
            className="pointer-events-auto flex max-w-full gap-0.5 overflow-x-auto bg-white p-0.5 shadow-[0_1px_0_rgb(19_33_58/4%),0_8px_24px_-16px_rgb(19_33_58/25%)] [scrollbar-width:none]"
          >
            {buildings.map((b) => (
              <button
                key={b.key}
                type="button"
                onClick={() => jump(b.key)}
                aria-current={active === b.key ? "true" : undefined}
                className={cn(
                  "px-2.5 py-1 text-xs font-medium whitespace-nowrap text-muted-foreground transition-colors hover:text-foreground",
                  active === b.key &&
                    "bg-secondary font-semibold text-foreground"
                )}
              >
                {b.name}
              </button>
            ))}
          </div>
        </nav>
      )}

      {edges.left && (
        <button
          type="button"
          aria-label="Bläddra vänster"
          onClick={() => nudge(-1)}
          className="absolute top-1/2 left-2 hidden size-9 -translate-y-1/2 place-items-center border border-input bg-white shadow-sm hover:bg-muted md:grid"
        >
          <CaretLeftIcon className="size-4" />
        </button>
      )}
      {edges.right && (
        <button
          type="button"
          aria-label="Bläddra höger"
          onClick={() => nudge(1)}
          className="absolute top-1/2 right-2 hidden size-9 -translate-y-1/2 place-items-center border border-input bg-white shadow-sm hover:bg-muted md:grid"
        >
          <CaretRightIcon className="size-4" />
        </button>
      )}

      {peek && <Peek house={peek.house} el={peek.el} />}
    </div>
  )
}
