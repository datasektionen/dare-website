import {
  CloudArrowUpIcon,
  SignInIcon,
  WifiSlashIcon,
} from "@phosphor-icons/react"
import { useEffect, useState } from "react"
import type { Link } from "@/lib/housing/use-live"

/*
 * The connection, when it isn't fine: offline (and what's waiting to be
 * saved), saving slowly, or signed out. Quiet blips don't show.
 */

/** True once `on` has held for `ms`. */
function useHeld(on: boolean, ms: number) {
  const [held, setHeld] = useState(false)
  useEffect(() => {
    if (!on) {
      setHeld(false)
      return
    }
    const t = setTimeout(() => setHeld(true), ms)
    return () => clearTimeout(t)
  }, [on, ms])
  return held
}

export function LinkStatus({
  link,
  waiting,
  stuck,
}: {
  link: Link
  /** Moves not saved yet. */
  waiting: number
  /** The last try to save failed. */
  stuck: boolean
}) {
  const down = useHeld(link === "down" || link === "connecting", 2500)
  const slow = useHeld(waiting > 0, 1500)
  const moves = waiting === 1 ? "1 flytt väntar" : `${waiting} flyttar väntar`

  if (link === "out")
    return (
      <a
        href="/login?redirect=/dashboard/boende"
        className="housing-link"
        data-tone="bad"
        title={
          waiting ? `${moves}. De sparas när du loggat in igen.` : undefined
        }
      >
        <SignInIcon weight="bold" className="size-3.5 shrink-0" />
        Utloggad · Logga in
      </a>
    )
  if (down || (stuck && slow))
    return (
      <span
        role="status"
        className="housing-link"
        data-tone="bad"
        title="Ändringarna sparas när anslutningen är tillbaka."
      >
        <WifiSlashIcon weight="bold" className="size-3.5 shrink-0" />
        {down ? "Offline" : "Når inte servern"}
        {waiting > 0 && (
          <span className="font-normal opacity-80">· {moves}</span>
        )}
      </span>
    )
  if (slow)
    return (
      <span role="status" className="housing-link">
        <CloudArrowUpIcon
          weight="bold"
          className="size-3.5 shrink-0 animate-pulse motion-reduce:animate-none"
        />
        Sparar…
      </span>
    )
  return null
}
