import { useEffect, useRef } from "react"
import type { Person, Presence } from "@/lib/housing/types"
import { type PresenceStore, usePresences } from "@/lib/housing/use-live"
import { Face } from "./face"
import { findAnchor } from "./flares"
import { MARKER } from "./look"
import { firstName } from "./presence"

/*
 * Everyone else's pointers, drawn over the board. Positions are relative to
 * something both screens have (a window, a card, the street), so they land
 * in the right place whatever the window size. Moved every frame, smoothly,
 * without re-rendering the board.
 */

export function Cursors({
  store,
  peopleById,
}: {
  store: PresenceStore
  peopleById: Map<number, Person>
}) {
  const presences = usePresences(store)
  const els = useRef(new Map<string, HTMLDivElement>())
  const spots = useRef(new Map<string, { x: number; y: number }>())
  const latest = useRef(presences)
  latest.current = presences

  useEffect(() => {
    let frame = 0
    const tick = () => {
      frame = requestAnimationFrame(tick)
      for (const p of latest.current) {
        const el = els.current.get(p.id)
        if (!el) continue
        const anchor = p.cursor && findAnchor(p.cursor.anchor)
        if (!p.cursor || !anchor) {
          el.style.opacity = "0"
          continue
        }
        const rect = anchor.getBoundingClientRect()
        const x = rect.left + p.cursor.x * rect.width
        const y = rect.top + p.cursor.y * rect.height
        // Out of sight inside a scrolled area (the street, the queue).
        const clip = anchor.closest("[data-clip]")?.getBoundingClientRect()
        const hidden =
          (clip &&
            (x < clip.left ||
              x > clip.right ||
              y < clip.top ||
              y > clip.bottom)) ||
          rect.width === 0
        const prev = spots.current.get(p.id)
        const next =
          prev && !hidden
            ? {
                x: prev.x + (x - prev.x) * 0.35,
                y: prev.y + (y - prev.y) * 0.35,
              }
            : { x, y }
        spots.current.set(p.id, next)
        el.style.opacity = hidden ? "0" : "1"
        el.style.transform = `translate3d(${next.x}px, ${next.y}px, 0)`
      }
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [])

  // One ref callback per cursor for its whole life: a new one each render
  // would reset its position, and it would jump instead of glide.
  const refs = useRef(new Map<string, (el: HTMLDivElement | null) => void>())
  const refFor = (id: string) => {
    let ref = refs.current.get(id)
    if (!ref) {
      ref = (el) => {
        if (el) els.current.set(id, el)
        else {
          els.current.delete(id)
          spots.current.delete(id)
          refs.current.delete(id)
        }
      }
      refs.current.set(id, ref)
    }
    return ref
  }

  return (
    <div
      aria-hidden
      className="pointer-events-none fixed inset-0 z-50 overflow-hidden"
    >
      {presences.map((p) => (
        <Cursor
          key={p.id}
          presence={p}
          peopleById={peopleById}
          ref={refFor(p.id)}
        />
      ))}
    </div>
  )
}

function Cursor({
  presence,
  peopleById,
  ref,
}: {
  presence: Presence
  peopleById: Map<number, Person>
  ref: (el: HTMLDivElement | null) => void
}) {
  const color = MARKER[presence.color] ?? MARKER.blue
  const held = (presence.dragging ?? [])
    .map((id) => peopleById.get(id))
    .filter((p): p is Person => !!p)
  return (
    <div
      ref={ref}
      className="absolute top-0 left-0 flex items-start opacity-0 transition-opacity duration-200 will-change-transform"
    >
      <svg
        aria-hidden
        width="16"
        height="20"
        viewBox="0 0 16 20"
        className="-mt-0.5 -ml-0.5"
      >
        <path
          d="M1.5 1.5v15l4-4 2.6 6 2.6-1.1-2.6-5.9h5.6z"
          fill={color}
          stroke="#fff"
          strokeWidth="1.5"
          strokeLinejoin="round"
        />
      </svg>
      <div className="mt-3.5 -ml-1 flex flex-col items-start gap-1">
        <span
          className="px-2 text-[11px] leading-[17px] font-semibold whitespace-nowrap text-white"
          style={{ background: color }}
        >
          {firstName(presence.name)}
        </span>
        {presence.say !== null && (
          <span
            className="housing-say max-w-60 bg-white px-2.5 py-1.5 text-sm leading-snug font-medium break-words"
            style={{
              boxShadow: `0 0 0 2px ${color}, 0 10px 22px -12px rgb(19 33 58 / 50%)`,
            }}
          >
            {presence.say || (
              <span className="housing-typing" title="Skriver">
                <i />
                <i />
                <i />
              </span>
            )}
          </span>
        )}
        {held.length > 0 && (
          <span
            className="flex -rotate-3 items-center gap-1 bg-white p-1 pr-2 text-[11px] font-semibold shadow-[0_10px_20px_-10px_rgb(19_33_58/50%)]"
            style={{ boxShadow: `0 0 0 2px ${color}` }}
          >
            <span className="flex -space-x-1.5">
              {held.slice(0, 3).map((p) => (
                <Face
                  key={p.id}
                  person={p}
                  size={20}
                  className="ring-2 ring-white"
                />
              ))}
            </span>
            {held.length === 1 ? firstName(held[0].name) : held.length}
          </span>
        )}
      </div>
    </div>
  )
}
