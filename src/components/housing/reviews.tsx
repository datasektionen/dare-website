import { StarIcon } from "@phosphor-icons/react"
import { useEffect, useState } from "react"
import type { HouseInfo } from "@/lib/housing/board"
import { reviewHouse } from "@/lib/housing/functions"
import { patience } from "@/lib/housing/net"
import type { House, Review } from "@/lib/housing/types"
import { cn } from "@/lib/utils"
import { saved } from "./attempt"
import { SavingInput, Section } from "./bits"
import { useBoard } from "./context"
import { Face } from "./face"
import { firstName } from "./presence"

/*
 * What staben thinks of each house: everyone gives it one to five stars and
 * a line, and the average shows wherever the house does.
 */

export const RATING_WORDS = ["", "Nej tack", "Sådär", "Okej", "Bra", "Toppen"]

export const formatRating = (rating: number) =>
  rating.toLocaleString("sv-SE", {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  })

/** Good from four stars, poor under two and a half. */
export function ratingTone(rating: number) {
  return rating >= 4 ? "good" : rating < 2.5 ? "poor" : "ok"
}

const starCount = (info: Pick<HouseInfo, "reviews">) =>
  info.reviews.filter((r) => r.rating !== null).length

/** "★ 4,2" with a tint when it's clearly good or poor. */
export function RatingBadge({
  info,
  count,
  className,
}: {
  info: Pick<HouseInfo, "rating" | "reviews"> | undefined
  /** Also say how many gave stars. */
  count?: boolean
  className?: string
}) {
  if (!info || info.rating === null) return null
  const n = starCount(info)
  return (
    <span
      className={cn("rating-badge", className)}
      data-tone={ratingTone(info.rating)}
      title={`${formatRating(info.rating)} av 5, ${n} betyg`}
    >
      <StarIcon weight="fill" aria-hidden />
      {formatRating(info.rating)}
      {count && <span className="font-medium opacity-70">({n})</span>}
    </span>
  )
}

/** Five stars to click; the same star again takes it back. */
export function StarInput({
  value,
  onChange,
  size = 22,
}: {
  value: number | null
  onChange: (value: number | null) => void
  size?: number
}) {
  const [hover, setHover] = useState<number | null>(null)
  // Shows the click right away; the board catches up a moment later.
  const [chosen, setChosen] = useState(value)
  useEffect(() => setChosen(value), [value])
  const shown = hover ?? chosen ?? 0
  return (
    // biome-ignore lint/a11y/useSemanticElements: a row of star buttons reads better than radios here
    <div
      role="group"
      aria-label="Betyg"
      className="flex items-center"
      onPointerLeave={() => setHover(null)}
    >
      {[1, 2, 3, 4, 5].map((n) => (
        <button
          key={n}
          type="button"
          aria-label={`${n} av 5: ${RATING_WORDS[n]}`}
          aria-pressed={chosen === n}
          onPointerEnter={() => setHover(n)}
          onClick={() => {
            const next = chosen === n ? null : n
            setChosen(next)
            onChange(next)
          }}
          className="star-button grid place-items-center px-0.5 outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
          data-on={n <= shown ? "" : undefined}
          data-chosen={chosen === n ? "" : undefined}
        >
          <StarIcon
            weight={n <= shown ? "fill" : "regular"}
            style={{ width: size, height: size }}
          />
        </button>
      ))}
    </div>
  )
}

function SmallStars({ rating }: { rating: number }) {
  return (
    <span
      role="img"
      aria-label={`${rating} av 5`}
      className="flex text-[#e2a10b]"
    >
      {[1, 2, 3, 4, 5].map((n) => (
        <StarIcon
          key={n}
          weight={n <= rating ? "fill" : "regular"}
          className={cn("size-3", n > rating && "text-[#cfd8e3]")}
        />
      ))}
    </span>
  )
}

/** "nyss", "12 min sedan", "3 tim sedan", else the date. */
export function ago(iso: string) {
  const minutes = Math.round((Date.now() - new Date(iso).getTime()) / 60_000)
  if (minutes < 1) return "nyss"
  if (minutes < 60) return `${minutes} min sedan`
  if (minutes < 24 * 60) return `${Math.round(minutes / 60)} tim sedan`
  return new Date(iso).toLocaleDateString("sv-SE", {
    day: "numeric",
    month: "short",
  })
}

function ReviewRow({ review }: { review: Review }) {
  return (
    <li className="flex gap-2.5 py-2.5">
      <Face person={{ name: review.name, kthid: review.kthid }} size={28} />
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
          <b className="text-xs font-semibold">{firstName(review.name)}</b>
          {review.rating !== null && <SmallStars rating={review.rating} />}
          <span className="text-[11px] text-muted-foreground">
            {ago(review.updatedAt)}
          </span>
        </div>
        {review.text && (
          <p className="text-sm leading-snug whitespace-pre-line">
            {review.text}
          </p>
        )}
      </div>
    </li>
  )
}

/** The house sheet's reviews: yours to edit, then everyone else's. */
export function ReviewsSection({ house }: { house: House }) {
  const { derived, me } = useBoard()
  const info = derived.house.get(house.id)
  const reviews = info?.reviews ?? []
  const mine = reviews.find((r) => r.kthid === me.kthid)
  const others = reviews.filter((r) => r.kthid !== me.kthid)
  const [rating, setRating] = useState(mine?.rating ?? null)
  useEffect(() => setRating(mine?.rating ?? null), [mine?.rating])
  const rate = async (next: number | null) => {
    setRating(next)
    const ok = await saved(
      reviewHouse({
        data: { houseId: house.id, rating: next },
        signal: patience(),
      })
    )
    if (!ok) setRating(mine?.rating ?? null)
  }

  return (
    <Section
      title={others.length ? `Omdömen · ${reviews.length}` : "Omdömen"}
      aside={<RatingBadge info={info} count className="text-xs" />}
    >
      <div className="flex flex-col gap-2 bg-[#f4f8fc] p-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <Face person={me} size={28} />
          <StarInput value={rating} onChange={(next) => void rate(next)} />
          <span className="text-xs font-medium text-muted-foreground">
            {rating ? RATING_WORDS[rating] : "Ditt betyg"}
          </span>
        </div>
        <SavingInput
          multiline
          value={mine?.text ?? ""}
          onSave={(text) =>
            saved(
              reviewHouse({
                data: { houseId: house.id, text },
                signal: patience(),
              })
            )
          }
          placeholder="Vad tycker du? Läge, utsikt, sängar, bastu…"
          aria-label="Ditt omdöme"
          className="min-h-14 text-sm"
        />
      </div>
      {others.length > 0 && (
        <ul className="flex flex-col divide-y divide-border/70">
          {others.map((r) => (
            <ReviewRow key={r.id} review={r} />
          ))}
        </ul>
      )}
    </Section>
  )
}
