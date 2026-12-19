import { useDraggable } from "@dnd-kit/core"
import {
  ChatTextIcon,
  LinkSimpleIcon,
  QuestionIcon,
} from "@phosphor-icons/react"
import type { CSSProperties } from "react"
import type { PersonInfo } from "@/lib/housing/board"
import { shortYear } from "@/lib/housing/names"
import type { Person } from "@/lib/housing/types"
import { cn } from "@/lib/utils"
import { chipsFor, useBoard } from "./context"
import { Face } from "./face"
import { tagColor, tint, yearColor } from "./look"
import { firstName, type Viewer } from "./presence"

/** "2/3": how many wished roommates live with them, coloured by how it's going. */
export function WishBadge({
  info,
  placed,
  className,
}: {
  info: PersonInfo | undefined
  /** In a house: met/wanted. Unplaced: how many they wished for. */
  placed: boolean
  className?: string
}) {
  if (!info) return null
  if (!info.wants.length)
    return info.open ? (
      <span
        title={`${info.open} önskemål är inte kopplade till någon`}
        className={cn("wish-badge text-(--piste-red)", className)}
      >
        <QuestionIcon weight="bold" className="size-3" />
        {info.open}
      </span>
    ) : null
  if (!placed)
    return (
      <span
        title={`Önskar ${info.wants.length}${info.mutual.length ? `, ${info.mutual.length} ömsesidigt` : ""}`}
        className={cn("wish-badge text-muted-foreground", className)}
      >
        <i aria-hidden className="size-1.5 rounded-full bg-current" />
        {info.wants.length}
        {info.open > 0 && (
          <span className="text-(--piste-red)">+{info.open}?</span>
        )}
      </span>
    )
  const color = {
    all: "text-(--piste-green)",
    some: "text-(--piste-blue)",
    nothing: "text-(--piste-red)",
    none: "",
  }[info.state]
  return (
    <span
      title={`${info.met} av ${info.wants.length} önskade bor här`}
      className={cn("wish-badge", color, className)}
    >
      <i aria-hidden className="size-1.5 rounded-full bg-current" />
      {info.met}/{info.wants.length}
    </span>
  )
}

export function YearChip({ year }: { year: string }) {
  if (!year) return null
  return (
    <span className="year-chip" style={tint(yearColor(year))}>
      {shortYear(year)}
    </span>
  )
}

/** A tag like "NLG", in its own colour. */
export function TagChip({
  tag,
  className,
}: {
  tag: string
  className?: string
}) {
  const { derived } = useBoard()
  return (
    <span
      className={cn("field-chip", className)}
      style={tint(tagColor(tag, derived.tags))}
    >
      {tag}
    </span>
  )
}

/** Shows that someone always lives with others, and with whom. */
export function TogetherIcon({
  person,
  className,
}: {
  person: Person
  className?: string
}) {
  const { derived } = useBoard()
  const members =
    person.bundle === null ? undefined : derived.bundles.get(person.bundle)
  if (!members) return null
  const label = `Bor ihop med ${members
    .filter((id) => id !== person.id)
    .map((id) => firstName(derived.peopleById.get(id)?.name ?? ""))
    .join(", ")}`
  return (
    <LinkSimpleIcon
      weight="bold"
      aria-label={label}
      className={cn("size-3.5 shrink-0 text-(--piste-green)", className)}
    >
      {/* One text node: React 19 can't hydrate a split <title>. */}
      <title>{label}</title>
    </LinkSimpleIcon>
  )
}

/** Small faces of others who have this open. */
export function Watchers({
  viewers,
  className,
}: {
  viewers: Viewer[] | undefined
  className?: string
}) {
  if (!viewers?.length) return null
  return (
    <span className={cn("pointer-events-none flex -space-x-1", className)}>
      {viewers.slice(0, 3).map((v) => (
        <span
          key={v.kthid}
          title={`${v.name} har den öppen`}
          className="rounded-full"
          style={{ boxShadow: `0 0 0 1.5px #fff, 0 0 0 3px ${v.color}` }}
        >
          <Face person={{ name: v.name, kthid: v.kthid }} size={16} />
        </span>
      ))}
    </span>
  )
}

/** A person waiting in the queue: face, name, year, wishes, own fields. */
export function PersonCard({ person }: { person: Person }) {
  const { derived, personFields, selected, spotlight, others } = useBoard()
  const info = derived.person.get(person.id)
  const chips = chipsFor(personFields, person.fields)
  const shownTags = person.tags.slice(0, 3)
  const room = Math.max(0, 3 - shownTags.length)
  const spot = spotlight === null ? undefined : derived.person.get(spotlight)
  const wished =
    spotlight !== person.id &&
    (spot?.wants.includes(person.id) || spot?.wantedBy.includes(person.id))
  const held = others.held.get(person.id)
  return (
    <div
      className={cn(
        "person-card",
        selected.has(person.id) && "is-selected",
        wished && "is-wished"
      )}
      style={held ? ({ "--c": held } as CSSProperties) : undefined}
      data-held={held ? "" : undefined}
    >
      <div className="flex min-w-0 items-center gap-2.5 pr-2">
        <Face person={person} size={34} face={person.id} />
        <div className="flex min-w-0 flex-col gap-1">
          <span className="truncate text-[13px] leading-tight font-semibold">
            {person.name}
          </span>
          <span className="flex items-center gap-1.5">
            <YearChip year={person.year} />
            <WishBadge info={info} placed={false} />
            <TogetherIcon person={person} />
            {person.wishText && (
              <ChatTextIcon
                aria-label="Har andra önskemål"
                className="size-3.5 text-muted-foreground"
              />
            )}
          </span>
        </div>
      </div>
      {chips.length + shownTags.length > 0 && (
        <div className="flex min-w-0 gap-1 overflow-hidden">
          {shownTags.map((tag) => (
            <TagChip key={`tag:${tag}`} tag={tag} />
          ))}
          {chips.slice(0, room).map((chip) => (
            <span
              key={chip.key}
              className="field-chip"
              style={tint(chip.color)}
            >
              {chip.label}
            </span>
          ))}
        </div>
      )}
      <Watchers
        viewers={others.focus.get(`person:${person.id}`)}
        className="absolute -top-1.5 right-3"
      />
    </div>
  )
}

/** A queue card you can drag, click to select, and double-click to open. */
export function DraggablePerson({ person }: { person: Person }) {
  const { select, openPerson, setHover, selected } = useBoard()
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
    id: `person:${person.id}`,
    data: { personId: person.id },
  })
  return (
    <button
      ref={setNodeRef}
      type="button"
      data-anchor={`person:${person.id}`}
      className={cn(
        "relative shrink-0 cursor-grab touch-manipulation text-left outline-none select-none [-webkit-touch-callout:none] active:cursor-grabbing",
        isDragging && "opacity-35"
      )}
      {...attributes}
      {...listeners}
      aria-pressed={selected.has(person.id)}
      aria-label={`${person.name}${person.year ? `, ${person.year}` : ""}`}
      onClick={(e) => {
        if (e.detail > 1) return
        select(
          person.id,
          e.shiftKey || e.metaKey || e.ctrlKey ? "toggle" : "only"
        )
      }}
      onDoubleClick={() => openPerson(person.id)}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          e.preventDefault()
          openPerson(person.id)
          return
        }
        listeners?.onKeyDown?.(e)
      }}
      onPointerEnter={() => setHover(person.id)}
      onPointerLeave={() => setHover(null)}
    >
      <PersonCard person={person} />
    </button>
  )
}

/** What you hold while dragging: their faces and a name, beside the pointer. */
export function DragToken({ people }: { people: Person[] }) {
  const first = people[0]
  if (!first) return null
  return (
    <div className="flex -rotate-3 items-center gap-1.5">
      <span className="flex -space-x-3">
        {people.slice(0, 3).map((p) => (
          <Face
            key={p.id}
            person={p}
            size={38}
            face={p.id}
            className="shadow-[0_0_0_2.5px_#fff,0_0_0_4.5px_var(--piste-blue),0_14px_24px_-10px_rgb(19_33_58/55%)]"
          />
        ))}
      </span>
      <span className="bg-(--piste-blue) px-2 text-xs leading-6 font-semibold whitespace-nowrap text-white shadow-[0_10px_20px_-12px_rgb(19_33_58/60%)]">
        {people.length === 1
          ? first.name
          : `${firstName(first.name)} +${people.length - 1}`}
      </span>
    </div>
  )
}
