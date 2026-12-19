import { useDroppable } from "@dnd-kit/core"
import {
  ArrowsInSimpleIcon,
  ArrowsOutSimpleIcon,
  CaretDownIcon,
  CheckCircleIcon,
  LinkSimpleIcon,
  SortAscendingIcon,
} from "@phosphor-icons/react"
import { useEffect, useMemo, useRef, useState } from "react"
import { gangs } from "@/lib/housing/board"
import { shortYear } from "@/lib/housing/names"
import type { Person } from "@/lib/housing/types"
import { cn } from "@/lib/utils"
import { Button } from "../ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "../ui/dropdown-menu"
import { useBoard } from "./context"
import { MARKER, tagColor } from "./look"
import { DraggablePerson } from "./person-card"

/*
 * Oplacerade: everyone without a house yet, docked under the street like the
 * lift queue. Drop faces here to take them out of a house.
 */

export type QueueSort = "groups" | "tags" | "name" | "year"
const SORTS: Record<QueueSort, string> = {
  groups: "Kompisgäng",
  tags: "Taggar",
  name: "Namn",
  year: "Årskurs",
}

/** A run of cards in the queue; groups of two or more get a label. */
type Run = { key: string; people: Person[]; tag?: string }

const byName = (a: Person, b: Person) => a.name.localeCompare(b.name, "sv")

export function yearsOf(people: Person[]) {
  const counts = new Map<string, number>()
  for (const p of people) {
    const y = shortYear(p.year) || "?"
    counts.set(y, (counts.get(y) ?? 0) + 1)
  }
  return [...counts.entries()].sort(([a], [b]) =>
    b.localeCompare(a, "sv", { numeric: true })
  )
}

export function Queue({
  years,
  setYears,
}: {
  years: Set<string>
  setYears: (years: Set<string>) => void
}) {
  const ctx = useBoard()
  const { setNodeRef } = useDroppable({ id: "pool" })
  const [sort, setSort] = useState<QueueSort>("groups")
  const [expanded, setExpanded] = useState(false)
  // Folded to just the heading, for more street on small screens.
  const [folded, setFolded] = useState(false)
  const unplaced = ctx.derived.unplaced
  const shown = useMemo(
    () => unplaced.filter((p) => ctx.visible(p.id)),
    [unplaced, ctx.visible]
  )

  // Friend groups among the unplaced, biggest first; tag groups; or a plain
  // sort.
  const groups = useMemo((): Run[] => {
    if (sort === "tags") {
      const byTag = new Map<string, Person[]>()
      for (const p of [...shown].sort(byName)) {
        const tag = p.tags[0] ?? ""
        byTag.set(tag, [...(byTag.get(tag) ?? []), p])
      }
      return [...byTag]
        .sort(([a, x], [b, y]) => (!a ? 1 : !b ? -1 : y.length - x.length))
        .flatMap(([tag, people]) =>
          tag
            ? [{ key: `tag:${tag}`, people, tag }]
            : people.map((p) => ({ key: String(p.id), people: [p] }))
        )
    }
    if (sort !== "groups") {
      const list = [...shown].sort(
        sort === "name"
          ? byName
          : (a, b) =>
              shortYear(b.year).localeCompare(shortYear(a.year), "sv", {
                numeric: true,
              }) || byName(a, b)
      )
      return list.map((p) => ({ key: String(p.id), people: [p] }))
    }
    const biggest = Math.max(
      2,
      ...ctx.board.houses.map((h) => h.beds + h.extraBeds)
    )
    return gangs(
      shown.map((p) => p.id),
      ctx.derived,
      biggest
    )
      .map((ids) =>
        ids
          .map((id) => ctx.derived.peopleById.get(id))
          .filter((x): x is Person => !!x)
          .sort(byName)
      )
      .sort((a, b) => b.length - a.length || byName(a[0], b[0]))
      .map((people) => ({ key: String(people[0].id), people }))
  }, [shown, sort, ctx.derived, ctx.board.houses])

  const dropping =
    ctx.drag?.over === "pool" &&
    ctx.drag.ids.some((id) => ctx.derived.peopleById.get(id)?.houseId !== null)
  const remote = ctx.others.over.get("pool")
  const yearChips = yearsOf(unplaced)

  // The one-row rail: a mouse wheel scrolls it sideways, and its edges fade
  // where there's more.
  const rail = useRef<HTMLDivElement>(null)
  const [more, setMore] = useState({ left: false, right: false })
  // biome-ignore lint/correctness/useExhaustiveDependencies: re-check when the cards change
  useEffect(() => {
    const el = rail.current
    if (!el || expanded) return
    const update = () =>
      setMore({
        left: el.scrollLeft > 4,
        right: el.scrollLeft + el.clientWidth < el.scrollWidth - 4,
      })
    const wheel = (e: WheelEvent) => {
      if (e.ctrlKey || Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return
      if (el.scrollWidth <= el.clientWidth) return
      e.preventDefault()
      el.scrollLeft += e.deltaY
    }
    update()
    el.addEventListener("scroll", update, { passive: true })
    el.addEventListener("wheel", wheel, { passive: false })
    const resize = new ResizeObserver(update)
    resize.observe(el)
    return () => {
      el.removeEventListener("scroll", update)
      el.removeEventListener("wheel", wheel)
      resize.disconnect()
    }
  }, [expanded, folded, groups])

  return (
    <section
      ref={setNodeRef}
      data-drop="pool"
      data-anchor="pool"
      aria-label="Oplacerade"
      className={cn(
        "border-t border-border bg-white px-4 pt-3 pb-3 shadow-[0_-14px_30px_-24px_rgb(19_33_58/35%)] transition-colors md:px-8",
        dropping && "bg-[#f1f6fe]",
        remote && !dropping && "bg-[#f7f9fc]"
      )}
    >
      <div className="flex items-center gap-1.5">
        <h2 className="trail-sign mr-2 shrink-0 text-2xl">
          <button
            type="button"
            aria-expanded={!folded}
            title={folded ? "Visa oplacerade" : "Fäll ihop"}
            onClick={() => setFolded(!folded)}
            className="group/fold trail-sign flex items-center gap-2 outline-none focus-visible:underline"
          >
            Oplacerade
            <span className="bg-(--piste-black) px-1.5 pt-0.5 text-lg text-white tabular-nums">
              {shown.length === unplaced.length ? (
                unplaced.length
              ) : (
                <>
                  {shown.length}
                  <span className="text-white/55">/{unplaced.length}</span>
                </>
              )}
            </span>
            <CaretDownIcon
              weight="bold"
              className={cn(
                "size-3.5 text-muted-foreground transition-transform group-hover/fold:text-foreground",
                folded && "rotate-180"
              )}
            />
          </button>
        </h2>
        <div className="flex min-w-0 flex-1 gap-1 overflow-x-auto [scrollbar-width:none]">
          <YearChipButton
            label="Alla"
            count={unplaced.length}
            on={years.size === 0}
            onClick={() => setYears(new Set())}
          />
          {yearChips.map(([year, count]) => (
            <YearChipButton
              key={year}
              label={year}
              count={count}
              on={years.has(year)}
              onClick={(e) => {
                const next = new Set(e.shiftKey || e.metaKey ? years : [])
                if (years.has(year) && years.size === 1) next.delete(year)
                else if (next.has(year)) next.delete(year)
                else next.add(year)
                setYears(next)
              }}
            />
          ))}
        </div>
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <Button variant="outline" size="sm" className="shrink-0">
                <SortAscendingIcon />
                <span className="hidden sm:inline">{SORTS[sort]}</span>
              </Button>
            }
          />
          <DropdownMenuContent align="end" className="w-40">
            <DropdownMenuRadioGroup
              value={sort}
              onValueChange={(v) => setSort(v as QueueSort)}
            >
              {Object.entries(SORTS).map(([key, label]) => (
                <DropdownMenuRadioItem key={key} value={key}>
                  {label}
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
          </DropdownMenuContent>
        </DropdownMenu>
        <Button
          variant="outline"
          size="icon-sm"
          className={cn("shrink-0", folded && "hidden")}
          aria-label={expanded ? "Visa en rad" : "Visa alla"}
          aria-expanded={expanded}
          onClick={() => setExpanded(!expanded)}
        >
          {expanded ? <ArrowsInSimpleIcon /> : <ArrowsOutSimpleIcon />}
        </Button>
      </div>

      {folded ? null : unplaced.length === 0 ? (
        <p className="flex h-[4.75rem] items-center gap-2 pt-3 text-sm font-medium text-(--piste-green)">
          <CheckCircleIcon weight="fill" className="size-5" />
          Alla har ett boende
        </p>
      ) : shown.length === 0 ? (
        <p className="flex h-[4.75rem] items-center pt-3 text-sm text-muted-foreground">
          Ingen oplacerad matchar filtret.
        </p>
      ) : (
        <div
          ref={rail}
          data-more-left={!expanded && more.left ? "" : undefined}
          data-more-right={!expanded && more.right ? "" : undefined}
          className={cn(
            "housing-rail mt-3 flex gap-2.5",
            expanded
              ? "max-h-[46vh] flex-wrap content-start overflow-y-auto pt-1.5 pb-1"
              : "overflow-x-auto pt-1.5 pb-2 [scrollbar-width:thin]"
          )}
        >
          {groups.map(({ key, people: group, tag }) => {
            if (group.length < 2 && !tag)
              return group.map((p) => <DraggablePerson key={p.id} person={p} />)
            // Linked to live together, rather than just wishing it.
            const bundle = group[0].bundle
            const linked =
              !tag && bundle !== null && group.every((p) => p.bundle === bundle)
            return (
              <div
                key={key}
                className={cn(
                  "well relative flex shrink-0 gap-2 p-1.5 pt-1.5",
                  linked &&
                    "outline-2 -outline-offset-2 outline-(--piste-green)/45"
                )}
              >
                <button
                  type="button"
                  onClick={() => ctx.setSelected(group.map((p) => p.id))}
                  className={cn(
                    "absolute -top-2 left-1.5 z-10 flex items-center gap-1 px-1.5 text-[10px] leading-4 font-semibold text-white",
                    linked
                      ? "bg-(--piste-black) hover:bg-[#22355a]"
                      : "bg-(--piste-green) hover:bg-[#178246]"
                  )}
                  title={
                    tag
                      ? `Välj alla oplacerade med ${tag}`
                      : linked
                        ? "Bor alltid ihop"
                        : "Välj hela gänget"
                  }
                  style={
                    tag
                      ? { background: MARKER[tagColor(tag, ctx.derived.tags)] }
                      : undefined
                  }
                >
                  {linked && (
                    <LinkSimpleIcon weight="bold" className="size-2.5" />
                  )}
                  {tag ?? (linked ? "Ihop" : "Gäng")} · {group.length}
                </button>
                {group.map((p) => (
                  <DraggablePerson key={p.id} person={p} />
                ))}
              </div>
            )
          })}
        </div>
      )}
    </section>
  )
}

function YearChipButton({
  label,
  count,
  on,
  onClick,
}: {
  label: string
  count: number
  on: boolean
  onClick: (e: React.MouseEvent) => void
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={on}
      className={cn(
        "inline-flex h-7 shrink-0 items-center gap-1.5 border px-2.5 text-xs font-medium whitespace-nowrap transition-colors",
        on
          ? "border-(--piste-black) bg-(--piste-black) text-white"
          : "border-input bg-white hover:bg-muted"
      )}
    >
      {label}
      <small
        className={cn(
          "text-[11px] tabular-nums",
          on ? "text-[#b9c6d6]" : "text-muted-foreground"
        )}
      >
        {count}
      </small>
    </button>
  )
}
