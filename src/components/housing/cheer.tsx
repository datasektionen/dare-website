import {
  type CSSProperties,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react"

/*
 * Milestones. When the placed share passes a quarter, everyone with the board
 * open gets a piste sign on wires and a snowfall at the same moment (they all
 * see the same moves). The levels go easy to hard, like piste colours.
 */

const MILESTONES = [
  { at: 0.25, mark: "25", color: "var(--piste-green)", title: "En fjärdedel" },
  { at: 0.5, mark: "50", color: "var(--piste-blue)", title: "Halvvägs" },
  { at: 0.75, mark: "75", color: "var(--piste-red)", title: "Tre fjärdedelar" },
  {
    at: 1,
    mark: "100",
    color: "var(--piste-black)",
    title: "Alla har en säng",
  },
]

/** How many milestones this share has passed (0 to 4). */
export function milestonesAt(placed: number, people: number) {
  if (!people) return 0
  return MILESTONES.filter((m) => placed >= Math.ceil(m.at * people)).length
}

type Cheer = { level: number; placed: number; people: number; id: number }

/** Each milestone once per visit, and only when it's passed while we watch. */
export function useCheer(placed: number, people: number) {
  const best = useRef<number | null>(null)
  const [cheer, setCheer] = useState<Cheer | null>(null)
  useEffect(() => {
    if (!people) return
    const level = milestonesAt(placed, people)
    if (best.current === null || level <= best.current) {
      best.current = Math.max(best.current ?? 0, level)
      return
    }
    best.current = level
    setCheer({ level, placed, people, id: Date.now() })
  }, [placed, people])
  const done = useCallback(() => setCheer(null), [])
  return [cheer, done] as const
}

const FLAKE_ARMS = [0, 60, 120, 180, 240, 300]

function Flake({ size }: { size: number }) {
  return (
    <svg
      aria-hidden
      viewBox="-10 -10 20 20"
      width={size}
      height={size}
      strokeLinecap="round"
      fill="none"
    >
      {[
        { stroke: "rgb(19 33 58 / 35%)", width: 3.2 },
        { stroke: "#fff", width: 1.6 },
      ].map((pen) => (
        <g key={pen.width} stroke={pen.stroke} strokeWidth={pen.width}>
          {FLAKE_ARMS.map((a) => (
            <path
              key={a}
              transform={`rotate(${a})`}
              d="M0 0V-8.5M0 -5l-2.6 -2.2M0 -5l2.6 -2.2"
            />
          ))}
        </g>
      ))}
    </svg>
  )
}

function Pennant({ color }: { color: string }) {
  return (
    <svg aria-hidden viewBox="0 0 16 12" width={16} height={12}>
      <path d="M0 0H16L8 12Z" fill={color} />
    </svg>
  )
}

/** The sign and the snowfall; gone again after a few seconds. */
export function CheerLayer({
  cheer,
  onDone,
}: {
  cheer: Cheer | null
  onDone: () => void
}) {
  const big = cheer?.level === MILESTONES.length
  const life = big ? 6200 : 3800
  const bits = useMemo(() => {
    if (!cheer) return []
    const colors = big
      ? MILESTONES.map((m) => m.color)
      : [MILESTONES[cheer.level - 1].color, "var(--piste-red)"]
    return Array.from({ length: big ? 110 : 54 }, (_, i) => {
      const pennant = i % 3 === 0
      return {
        key: `${cheer.id}-${i}`,
        pennant,
        color: colors[i % colors.length],
        size: 9 + Math.random() * 11,
        style: {
          "--x": `${Math.random() * 100}%`,
          "--d": `${Math.random() * (big ? 2600 : 900)}ms`,
          "--t": `${(pennant ? 2600 : 3200) + Math.random() * 1800}ms`,
          "--f": `${380 + Math.random() * 420}ms`,
          "--drift": `${(Math.random() - 0.5) * 220}px`,
          "--spin": `${(Math.random() - 0.5) * (pennant ? 900 : 300)}deg`,
        } as CSSProperties,
      }
    })
  }, [cheer, big])

  useEffect(() => {
    if (!cheer) return
    const t = setTimeout(onDone, life + (big ? 2600 : 900))
    return () => clearTimeout(t)
  }, [cheer, life, big, onDone])

  if (!cheer) return null
  const m = MILESTONES[cheer.level - 1]
  return (
    <div className="housing-cheer" key={cheer.id}>
      {bits.map((b) => (
        <span key={b.key} className="housing-cheer-bit" style={b.style}>
          <span className="housing-cheer-flutter">
            {b.pennant ? <Pennant color={b.color} /> : <Flake size={b.size} />}
          </span>
        </span>
      ))}
      <div
        role="status"
        className="housing-cheer-sign"
        style={{ "--life": `${life}ms`, "--mark": m.color } as CSSProperties}
      >
        <span className="housing-cheer-mark trail-sign">
          {m.mark}
          <small>%</small>
        </span>
        <span className="grid gap-1.5">
          <span className="trail-sign pt-0.5 text-3xl leading-[1.1] sm:text-4xl">
            {m.title}
          </span>
          <span className="text-sm text-muted-foreground tabular-nums">
            {cheer.placed} av {cheer.people} placerade
          </span>
        </span>
      </div>
    </div>
  )
}
