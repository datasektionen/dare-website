import { XIcon } from "@phosphor-icons/react"
import { type RefObject, useEffect, useRef, useState } from "react"
import type { CursorSpot } from "@/lib/housing/types"
import type { MyPresence } from "@/lib/housing/use-live"
import { Face } from "./face"
import type { Viewer } from "./presence"
import { firstName } from "./presence"

/*
 * Talking and following: a line typed next to your pointer ("/"), and a
 * frame in someone's colour while your screen follows theirs.
 */

/** The title row: where a reaction goes when there's no pointer to send it from. */
export const TITLE_SPOT: CursorSpot = { anchor: "title", x: 0.5, y: 0.5 }

/** A point on screen, relative to the element both screens have under it. */
export function spotAt(
  x: number,
  y: number,
  target: Element | null
): CursorSpot | null {
  const anchor = target?.closest<HTMLElement>("[data-anchor]")
  if (!anchor) return null
  const rect = anchor.getBoundingClientRect()
  if (!rect.width || !rect.height) return null
  return {
    anchor: anchor.dataset.anchor ?? "stage",
    x: Math.round(((x - rect.left) / rect.width) * 1e5) / 1e5,
    y: Math.round(((y - rect.top) / rect.height) * 1e5) / 1e5,
  }
}

/** The middle of an element, as a spot. */
export function spotOf(el: Element) {
  const r = el.getBoundingClientRect()
  return spotAt(r.left + r.width / 2, r.top + r.height / 2, el) ?? TITLE_SPOT
}

export function CursorChat({
  pointer,
  color,
  send,
  onClose,
}: {
  pointer: RefObject<{ x: number; y: number } | null>
  color: string
  send: (state: Partial<MyPresence>) => void
  onClose: () => void
}) {
  const [text, setText] = useState("")
  const [sent, setSent] = useState(false)
  const box = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const place = (x: number, y: number) => {
      if (box.current)
        box.current.style.transform = `translate(${x + 14}px, ${y + 20}px)`
    }
    const p = pointer.current ?? {
      x: window.innerWidth / 2,
      y: window.innerHeight / 2,
    }
    place(p.x, p.y)
    const onMove = (e: PointerEvent) => place(e.clientX, e.clientY)
    addEventListener("pointermove", onMove, { passive: true })
    return () => removeEventListener("pointermove", onMove)
  }, [pointer])

  // Others see "…" while I type, my words as I write them, then nothing.
  useEffect(() => {
    send({ say: "" })
    return () => send({ say: null })
  }, [send])

  const finish = () => {
    if (sent) return
    if (!text.trim()) return onClose()
    setSent(true)
    setTimeout(onClose, 4000)
  }

  return (
    <div ref={box} className="pointer-events-none fixed top-0 left-0 z-[56]">
      {sent ? (
        <span
          className="housing-say block max-w-60 bg-white px-2.5 py-1.5 text-sm leading-snug font-medium break-words"
          style={{ boxShadow: `0 0 0 2px ${color}` }}
        >
          {text}
        </span>
      ) : (
        <input
          // biome-ignore lint/a11y/noAutofocus: it opens because you pressed "/" to type
          autoFocus
          value={text}
          maxLength={80}
          placeholder="Säg något…"
          aria-label="Chatta vid pekaren"
          onChange={(e) => {
            setText(e.target.value)
            send({ say: e.target.value })
          }}
          onKeyDown={(e) => {
            e.stopPropagation()
            if (e.key === "Enter") {
              e.preventDefault()
              finish()
            } else if (e.key === "Escape") {
              e.preventDefault()
              onClose()
            }
          }}
          onBlur={finish}
          className="housing-say pointer-events-auto w-60 bg-white px-2.5 py-1.5 text-sm font-medium outline-none placeholder:text-muted-foreground"
          style={{ boxShadow: `0 0 0 2px ${color}` }}
        />
      )}
    </div>
  )
}

export function FollowFrame({
  viewer,
  onStop,
}: {
  viewer: Viewer
  onStop: () => void
}) {
  return (
    <>
      <div
        aria-hidden
        className="pointer-events-none fixed inset-0 z-[57] animate-in fade-in-0"
        style={{ boxShadow: `inset 0 0 0 3px ${viewer.color}` }}
      />
      <div
        data-follow-ui
        role="status"
        className="fixed top-2 left-1/2 z-[58] flex -translate-x-1/2 items-center gap-2 py-1 pr-1 pl-1.5 text-xs font-semibold text-white shadow-[0_10px_24px_-12px_rgb(19_33_58/60%)] animate-in fade-in-0 slide-in-from-top-2"
        style={{ background: viewer.color }}
      >
        <Face person={viewer} size={22} className="ring-2 ring-white/70" />
        Du följer {firstName(viewer.name)}
        <button
          type="button"
          onClick={onStop}
          className="flex items-center gap-1 bg-white/20 px-1.5 py-0.5 hover:bg-white/30"
        >
          <XIcon className="size-3" />
          Sluta
        </button>
      </div>
    </>
  )
}
