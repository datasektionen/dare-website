import {
  ConfettiIcon,
  EyesIcon,
  FireIcon,
  HandsClappingIcon,
  HeartIcon,
  type Icon,
  ThumbsUpIcon,
} from "@phosphor-icons/react"
import { useEffect, useState } from "react"
import type { Emote, Flare } from "@/lib/housing/types"
import type { FlareBus } from "@/lib/housing/use-live"
import { MARKER } from "./look"
import { firstName } from "./presence"

/*
 * Reactions floating up from someone's cursor, and pings rippling out where
 * someone points: seen by everyone with the board open, gone in a moment.
 */

export const EMOTE_LOOK: Record<
  Emote,
  { icon: Icon; color: string; label: string }
> = {
  fire: { icon: FireIcon, color: "#f0641e", label: "Eld" },
  heart: { icon: HeartIcon, color: "#e5484d", label: "Hjärta" },
  clap: { icon: HandsClappingIcon, color: "#d99a06", label: "Applåd" },
  thumbs: { icon: ThumbsUpIcon, color: "#1f6feb", label: "Tumme upp" },
  eyes: { icon: EyesIcon, color: "#13213a", label: "Ögon" },
  party: { icon: ConfettiIcon, color: "#7c4dcc", label: "Fest" },
}

export function findAnchor(anchor: string) {
  return document.querySelector<HTMLElement>(
    `[data-anchor="${CSS.escape(anchor)}"]`
  )
}

type Shown = Flare & { left: number; top: number; seed: number }

export function Flares({ bus, me }: { bus: FlareBus; me: string }) {
  const [shown, setShown] = useState<Shown[]>([])
  useEffect(
    () =>
      bus.subscribe((flare) => {
        const el = findAnchor(flare.spot.anchor)
        if (!el) return
        const rect = el.getBoundingClientRect()
        if (!rect.width) return
        const item: Shown = {
          ...flare,
          left: rect.left + flare.spot.x * rect.width,
          top: rect.top + flare.spot.y * rect.height,
          seed: Math.random(),
        }
        setShown((list) => [...list.slice(-24), item])
        setTimeout(
          () => setShown((list) => list.filter((f) => f.id !== flare.id)),
          flare.kind === "ping" ? 2200 : 2000
        )
      }),
    [bus]
  )
  return (
    <div
      aria-hidden
      className="pointer-events-none fixed inset-0 z-[55] overflow-hidden"
    >
      {shown.map((f) => {
        const color = MARKER[f.color] ?? MARKER.blue
        if (f.kind === "ping")
          return (
            <span
              key={f.id}
              className="housing-ping"
              style={
                {
                  left: f.left,
                  top: f.top,
                  "--c": color,
                } as React.CSSProperties
              }
            >
              <i />
              <i />
              <b>{f.tab === me ? "Här!" : firstName(f.name)}</b>
            </span>
          )
        const look = EMOTE_LOOK[f.emote ?? "heart"]
        const Glyph = look.icon
        return (
          <span
            key={f.id}
            className="absolute"
            style={{ left: f.left, top: f.top }}
          >
            {[0, 1, 2].map((i) => (
              <Glyph
                key={i}
                weight="fill"
                className="housing-emote"
                style={
                  {
                    color: look.color,
                    "--drift": `${(f.seed - 0.5) * 50 + (i - 1) * 22}px`,
                    "--spin": `${(f.seed - 0.5) * 40 + (i - 1) * 14}deg`,
                    animationDelay: `${i * 110}ms`,
                    width: i === 0 ? 34 : 24,
                    height: i === 0 ? 34 : 24,
                  } as React.CSSProperties
                }
              />
            ))}
            {f.tab !== me && (
              <b
                className="housing-emote-name absolute top-5 left-1/2 -translate-x-1/2 px-1.5 text-[11px] leading-4 font-semibold whitespace-nowrap text-white"
                style={{ background: color }}
              >
                {firstName(f.name)}
              </b>
            )}
          </span>
        )
      })}
    </div>
  )
}
