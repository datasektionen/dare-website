import { useEffect, useState } from "react"
import { initials } from "@/lib/housing/names"
import type { Person } from "@/lib/housing/types"
import { cn } from "@/lib/utils"
import { faceTint } from "./look"

/**
 * Someone's face from rfinger (through /api/avatar), or their initials on a
 * soft tint while there's no picture.
 */
export function Face({
  person,
  kthid = person.kthid,
  size = 28,
  face,
  className,
  title,
}: {
  person: Pick<Person, "name" | "kthid">
  /** Show this account's picture instead (for picking the right face). */
  kthid?: string | null
  size?: number
  /** The person's id, so a move can fly their face to the new spot. */
  face?: number
  className?: string
  title?: string
}) {
  const [failed, setFailed] = useState<string | null>(null)
  // Some pictures are see-through drawings: hide the initials under them.
  const [loaded, setLoaded] = useState<string | null>(null)
  const showImage = kthid && failed !== kthid
  // A picture that failed while the connection was down gets another go.
  useEffect(() => {
    if (!failed) return
    const again = () => setFailed(null)
    addEventListener("online", again)
    return () => removeEventListener("online", again)
  }, [failed])
  return (
    <span
      title={title}
      data-face={face}
      className={cn(
        "relative inline-grid shrink-0 place-items-center overflow-hidden rounded-full font-semibold text-[#13213a] select-none",
        className
      )}
      style={{
        width: size,
        height: size,
        fontSize: Math.max(7, Math.round(size * 0.36)),
        background: faceTint(person.name),
      }}
    >
      {(!showImage || loaded !== kthid) && initials(person.name)}
      {showImage && (
        <img
          ref={(img) => {
            // Settled before hydration (cached, or broken): no event comes.
            if (!img?.complete) return
            if (!img.naturalWidth) setFailed(kthid)
            else if (loaded !== kthid) setLoaded(kthid)
          }}
          src={`/api/avatar/${kthid}`}
          alt=""
          draggable={false}
          loading="lazy"
          onLoad={() => setLoaded(kthid)}
          onError={() => setFailed(kthid)}
          className="absolute inset-0 size-full object-cover"
        />
      )}
    </span>
  )
}
