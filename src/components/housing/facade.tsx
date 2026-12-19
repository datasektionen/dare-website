import { useDraggable, useDroppable } from "@dnd-kit/core"
import { type CSSProperties, useState } from "react"
import type { HouseInfo } from "@/lib/housing/board"
import type { Field, House, Person } from "@/lib/housing/types"
import { cn } from "@/lib/utils"
import { chipsFor, useBoard } from "./context"
import { Face } from "./face"
import { type Building, unitNumber, wallOf } from "./layout"
import { Watchers, WishBadge, YearChip } from "./person-card"
import { RatingBadge } from "./reviews"

/*
 * A building's front: floors of wall with a window per apartment, and a face
 * for each bed. Drop people on a window to move them in.
 */

const SIZE_FIELD = /kvm|kvadrat|m²|m2|storlek/i

/** Square metres, from SkiStar, the booking, or a field staben imported. */
export function sizeOf(house: House, fields: Field[]) {
  const known = house.skistar?.size ?? house.facts.size
  if (known) return known
  const field = fields.find(
    (f) => f.kind === "number" && SIZE_FIELD.test(f.name)
  )
  const value = field ? house.fields[field.id] : null
  return typeof value === "number" ? value : null
}

/**
 * Only the apartment's own listing says it has a sauna; a building's page
 * lists what some apartment in it has. Staben's own "Bastu" field says it
 * too (shown as a chip).
 */
export function hasSauna(house: House) {
  return (
    house.skistarStatus === "ok" &&
    (house.skistar?.features.includes("sauna") ?? false)
  )
}

/** "6 bäddar · 83 m² · bastu" */
export function factsLine(house: House, fields: Field[]) {
  const parts = [
    `${house.beds}${house.extraBeds ? `+${house.extraBeds}` : ""} ${house.beds === 1 ? "bädd" : "bäddar"}`,
  ]
  const size = sizeOf(house, fields)
  if (size) parts.push(`${size} m²`)
  if (hasSauna(house)) parts.push("bastu")
  return parts.join(" · ")
}

/** The house's wishes: met out of wished, coloured like a person's badge. */
function HouseWishes({ info }: { info: HouseInfo }) {
  if (info.over)
    return (
      <span className="wish-badge text-(--piste-red)">
        <i aria-hidden className="size-1.5 rounded-full bg-current" />
        Överfull
      </span>
    )
  if (!info.wished) return null
  const color =
    info.met === info.wished
      ? "text-(--piste-green)"
      : info.met > 0
        ? "text-(--piste-blue)"
        : "text-(--piste-red)"
  return (
    <span
      className={cn("wish-badge", color)}
      title={`${info.met} av ${info.wished} önskemål uppfyllda här`}
    >
      <i aria-hidden className="size-1.5 rounded-full bg-current" />
      {info.met}/{info.wished}
    </span>
  )
}

/** A face in a window: drag it out, click to select it. */
function Occupant({
  person,
  extra,
  over,
  onHover,
}: {
  person: Person
  extra: boolean
  over: boolean
  onHover: (person: Person | null) => void
}) {
  const ctx = useBoard()
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
    id: `person:${person.id}`,
    data: { personId: person.id },
  })
  const spot =
    ctx.spotlight === null ? undefined : ctx.derived.person.get(ctx.spotlight)
  const wished =
    ctx.spotlight !== person.id &&
    (spot?.wants.includes(person.id) || spot?.wantedBy.includes(person.id))
  const held = ctx.others.held.get(person.id)
  return (
    <button
      ref={setNodeRef}
      type="button"
      className="housing-face"
      data-anchor={`person:${person.id}`}
      data-selected={ctx.selected.has(person.id) ? "" : undefined}
      data-wished={wished ? "" : undefined}
      data-over={over ? "" : undefined}
      data-held={held || isDragging ? "" : undefined}
      data-dim={ctx.filtering && !ctx.visible(person.id) ? "" : undefined}
      {...attributes}
      {...listeners}
      aria-label={person.name}
      aria-pressed={ctx.selected.has(person.id)}
      onClick={(e) => {
        e.stopPropagation()
        if (e.detail > 1) return
        ctx.select(
          person.id,
          e.shiftKey || e.metaKey || e.ctrlKey ? "toggle" : "only"
        )
      }}
      onDoubleClick={(e) => {
        e.stopPropagation()
        ctx.openPerson(person.id)
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          e.preventDefault()
          e.stopPropagation()
          ctx.openPerson(person.id)
          return
        }
        listeners?.onKeyDown?.(e)
      }}
      onPointerEnter={() => {
        ctx.setHover(person.id)
        onHover(person)
      }}
      onPointerLeave={() => {
        ctx.setHover(null)
        onHover(null)
      }}
    >
      <Face
        person={person}
        size={extra ? 18 : 24}
        face={person.id}
        className={extra ? "rounded-[5px]" : undefined}
      />
    </button>
  )
}

export function Unit({
  house,
  onPeek,
}: {
  house: House
  /** Shows the photo card for this window (or hides it, with null). */
  onPeek: (house: House | null, el: HTMLElement | null) => void
}) {
  const ctx = useBoard()
  const info = ctx.derived.house.get(house.id)
  const anchor = `house:${house.id}`
  const { setNodeRef } = useDroppable({
    id: anchor,
    data: { houseId: house.id },
  })
  const [hovered, setHovered] = useState<Person | null>(null)
  if (!info) return null

  // People on their way in: dragged here, or selected while picking.
  const incoming =
    ctx.drag?.over === anchor
      ? ctx.drag.ids.filter(
          (id) => ctx.derived.peopleById.get(id)?.houseId !== house.id
        ).length
      : 0
  const remote = ctx.others.over.get(anchor)
  const picking = ctx.selected.size > 0 && !ctx.drag
  const people = info.people
  const free = house.beds + house.extraBeds - people.length
  // Facts, then staben's own chips unless they say the same ("bastu").
  const facts = [factsLine(house, ctx.houseFields)]
  for (const chip of chipsFor(ctx.houseFields, house.fields)) {
    const label = chip.label.toLowerCase()
    if (!facts.some((f) => f.includes(label))) facts.push(label)
  }
  const factsText = facts.slice(0, 3).join(" · ")
  const dim = ctx.filtering && !ctx.visibleHouse(house)

  const slots: React.ReactNode[] = []
  const total = Math.max(house.beds + house.extraBeds, people.length)
  let incomingLeft = incoming
  for (let i = 0; i < total; i++) {
    const extra = i >= house.beds && i < house.beds + house.extraBeds
    const person = people[i]
    if (person) {
      slots.push(
        <Occupant
          key={person.id}
          person={person}
          extra={extra}
          over={i >= house.beds + house.extraBeds}
          onHover={setHovered}
        />
      )
    } else {
      const coming = incomingLeft-- > 0
      slots.push(
        <i
          key={`free-${i}`}
          aria-hidden
          className="housing-slot"
          data-free=""
          data-extra={extra ? "" : undefined}
          data-incoming={coming ? "" : undefined}
        />
      )
    }
  }
  for (let i = 0; i < incomingLeft; i++)
    slots.push(
      <i
        key={`over-${i}`}
        aria-hidden
        className="housing-slot"
        data-free=""
        data-incoming="over"
      />
    )

  const number = unitNumber(house)
  const open = () => {
    if (picking) ctx.move([...ctx.selected], house.id)
    else ctx.openHouse(house.id)
  }
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: the number button below is the keyboard way in; the whole window is a bigger target for pointers
    // biome-ignore lint/a11y/useKeyWithClickEvents: as above
    <div
      ref={setNodeRef}
      data-anchor={anchor}
      data-drop={anchor}
      className={cn("housing-unit", dim && "opacity-45")}
      data-fill={
        people.length === 0
          ? "empty"
          : people.length >= house.beds
            ? "full"
            : "partial"
      }
      data-over={info.over ? "" : undefined}
      data-target={incoming ? (incoming > free ? "full" : "") : undefined}
      data-remote={remote && !incoming ? "" : undefined}
      data-pickable={picking ? "" : undefined}
      style={remote ? ({ "--c": remote } as CSSProperties) : undefined}
      onClick={open}
    >
      <div className="flex min-w-0 items-baseline gap-1.5">
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation()
            open()
          }}
          onPointerEnter={(e) => {
            if (e.pointerType === "mouse" && !picking)
              onPeek(
                house,
                e.currentTarget.parentElement?.parentElement ?? null
              )
          }}
          onPointerLeave={() => onPeek(null, null)}
          className="trail-sign shrink-0 text-left text-[17px] outline-none hover:text-(--piste-blue) focus-visible:underline"
          aria-label={
            picking
              ? `Flytta ${ctx.selected.size} till ${house.name}`
              : `${house.name}, ${people.length} av ${house.beds + house.extraBeds}`
          }
        >
          {number}
        </button>
        {hovered ? (
          <span className="flex min-w-0 flex-1 items-center gap-1.5 self-center text-[11px] font-medium whitespace-nowrap">
            <span className="truncate font-semibold">{hovered.name}</span>
            <YearChip year={hovered.year} />
            <WishBadge info={ctx.derived.person.get(hovered.id)} placed />
          </span>
        ) : (
          <>
            <span
              title={factsText}
              className="min-w-0 flex-1 truncate text-[11px] font-medium whitespace-nowrap text-muted-foreground"
            >
              {factsText}
            </span>
            <RatingBadge info={info} />
            <HouseWishes info={info} />
          </>
        )}
      </div>
      <div className="mt-auto flex max-w-[13.5rem] flex-wrap items-center gap-[3px] pt-0.5">
        {slots}
      </div>
      <Watchers
        viewers={ctx.others.focus.get(anchor)}
        className="absolute -top-2 -right-1.5"
      />
    </div>
  )
}

/** A pitched or flat roof with snow on it. */
function Roof({ pitched }: { pitched: boolean }) {
  if (!pitched)
    return (
      <div
        aria-hidden
        className="absolute inset-x-[-7px] bottom-full h-4 border-t-[6px] border-white bg-(--piste-black) shadow-[0_0_0_1.5px_var(--piste-black)]"
      />
    )
  return (
    <svg
      aria-hidden
      viewBox="0 0 200 40"
      preserveAspectRatio="none"
      className="absolute inset-x-[-12px] bottom-[calc(100%-1px)] h-11 w-[calc(100%+24px)]"
    >
      <path d="M2 40 100 4 198 40Z" fill="#13213a" />
      <path
        d="M6 36 100 2 194 36 186 38 100 9 14 38Z"
        fill="#fff"
        stroke="#13213a"
        strokeWidth="1.5"
        strokeLinejoin="round"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  )
}

export function Facade({
  building,
  index,
  onPeek,
}: {
  building: Building
  index: number
  onPeek: (house: House | null, el: HTMLElement | null) => void
}) {
  const { derived } = useBoard()
  const { wall, sill } = wallOf(index)
  let placed = 0
  let beds = 0
  for (const house of building.houses) {
    placed += derived.house.get(house.id)?.people.length ?? 0
    beds += house.beds + house.extraBeds
  }
  const top = building.floors[0]
  const pitched = (top?.houses.length ?? 0) <= 2 || index % 3 === 0
  return (
    <section
      data-building={building.key}
      aria-label={building.name}
      className="relative isolate flex shrink-0 flex-col items-center pt-12"
      style={{ "--wall": wall, "--sill": sill } as CSSProperties}
    >
      {building.floors.map((floor, i) => (
        <div
          key={floor.level ?? `row-${i}`}
          className="housing-floor"
          data-ledge={i > 0 ? "" : undefined}
        >
          {i === 0 && <Roof pitched={pitched} />}
          {floor.level !== null && (
            <span
              aria-hidden
              className="trail-sign absolute top-1/2 right-[calc(100%+10px)] -translate-y-1/2 text-sm text-muted-foreground"
            >
              {floor.level}
            </span>
          )}
          {floor.houses.map((house) => (
            <Unit key={house.id} house={house} onPeek={onPeek} />
          ))}
        </div>
      ))}
      <div className="housing-plinth self-stretch" />
      {/* A signpost in the snow in front of the door. */}
      <span className="housing-sign absolute top-[calc(100%+7px)] left-2 z-10">
        <b className="trail-sign text-sm">{building.name}</b>
        <small className="text-[10.5px] font-semibold text-[#f1e4d6]">
          {placed}/{beds}
        </small>
      </span>
    </section>
  )
}
