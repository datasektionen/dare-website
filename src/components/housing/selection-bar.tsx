import {
  ArrowDownIcon,
  ArrowSquareOutIcon,
  CheckSquareIcon,
  HouseLineIcon,
  LinkBreakIcon,
  LinkSimpleIcon,
  TagIcon,
  UsersThreeIcon,
  XIcon,
} from "@phosphor-icons/react"
import { type ReactNode, useState } from "react"
import { toast } from "sonner"
import { gangs, withBundles } from "@/lib/housing/board"
import {
  linkPeople,
  setFieldValue,
  tagPeople,
  unlinkPeople,
} from "@/lib/housing/functions"
import { normalizeKey } from "@/lib/housing/names"
import { errorText } from "@/lib/housing/net"
import type { House } from "@/lib/housing/types"
import { cn } from "@/lib/utils"
import { Button } from "../ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "../ui/dropdown-menu"
import { Input } from "../ui/input"
import { Popover, PopoverContent, PopoverTrigger } from "../ui/popover"
import { TagPicker } from "./bits"
import { fieldLabel, useBoard } from "./context"
import { Face } from "./face"
import { MARKER } from "./look"

/** Pick a house: search, with free beds shown. */
export function HousePicker({
  onPick,
  current,
  needed = 1,
}: {
  onPick: (house: House) => void
  current?: number | null
  /** Beds needed; houses with fewer free are greyed. */
  needed?: number
}) {
  const { board, derived } = useBoard()
  const [q, setQ] = useState("")
  const key = normalizeKey(q)
  const houses = board.houses
    .filter(
      (h) => !key || normalizeKey(`${h.name} ${h.code ?? ""}`).includes(key)
    )
    .sort(
      (a, b) =>
        (derived.house.get(b.id)?.free ?? 0) -
          (derived.house.get(a.id)?.free ?? 0) ||
        a.name.localeCompare(b.name, "sv", { numeric: true })
    )
  return (
    <div className="flex flex-col gap-2">
      <Input
        autoFocus
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder="Sök boende"
        aria-label="Sök boende"
        className="h-8"
        onKeyDown={(e) => {
          if (e.key === "Enter" && houses[0]) onPick(houses[0])
        }}
      />
      <div className="-mx-1 flex max-h-72 flex-col overflow-y-auto">
        {houses.map((h) => {
          const free = derived.house.get(h.id)?.free ?? 0
          return (
            <button
              key={h.id}
              type="button"
              disabled={h.id === current}
              onClick={() => onPick(h)}
              className={cn(
                "flex items-center justify-between gap-3 px-2 py-1.5 text-left text-xs hover:bg-accent disabled:opacity-40",
                free < needed && "text-muted-foreground"
              )}
            >
              <span className="truncate">{h.name}</span>
              <span
                className={cn(
                  "shrink-0 tabular-nums",
                  free >= needed
                    ? "font-semibold text-(--piste-green)"
                    : "text-muted-foreground"
                )}
              >
                {free} lediga
              </span>
            </button>
          )
        })}
        {!houses.length && (
          <p className="px-2 py-3 text-xs text-muted-foreground">
            Inget boende heter så.
          </p>
        )}
      </div>
    </div>
  )
}

const GHOST = "text-white hover:bg-white/10 hover:text-white max-sm:px-2"
const OPEN = "aria-expanded:bg-white/10 aria-expanded:text-white"

/** A button label that phones read but don't show (icon only there). */
function Label({ children }: { children: ReactNode }) {
  return <span className="max-sm:sr-only">{children}</span>
}

/** What you can do with the selected people. */
export function SelectionBar() {
  const ctx = useBoard()
  const [picking, setPicking] = useState(false)
  const [tagging, setTagging] = useState(false)
  if (!ctx.selected.size) return null
  const ids = [...ctx.selected]
  const people = ids
    .map((id) => ctx.derived.peopleById.get(id))
    .filter((p) => p !== undefined)
  const placed = people.some((p) => p.houseId !== null)
  const flags = ctx.personFields.filter((f) => f.kind === "bool")
  const biggest = Math.max(
    2,
    ...ctx.board.houses.map((h) => h.beds + h.extraBeds)
  )
  const gang = new Set(
    gangs(
      ctx.board.people.map((p) => p.id),
      ctx.derived,
      biggest
    )
      .filter((g) => g.some((id) => ctx.selected.has(id)))
      .flat()
  )

  const attempt = async (action: Promise<unknown>) => {
    try {
      await action
    } catch (error) {
      toast.error(errorText(error, "Det gick inte."))
    }
  }
  const setFlag = (fieldId: number, value: boolean) =>
    attempt(setFieldValue({ data: { fieldId, ids, value } }))
  const bundles = new Set(people.map((p) => p.bundle))
  const linked = bundles.size === 1 && !bundles.has(null)
  const someLinked = people.some((p) => p.bundle !== null)
  // Linked people always move along, so count them in.
  const moving = withBundles(ids, ctx.derived).length

  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-full flex justify-center px-2 pb-3 sm:px-4">
      <div
        role="toolbar"
        aria-label="Valda personer"
        className="pointer-events-auto flex max-w-full flex-wrap items-center gap-1 bg-(--piste-black) p-1.5 pl-2.5 sm:gap-1.5 text-white shadow-[0_16px_32px_-16px_rgb(19_33_58/60%)] animate-in fade-in-0 slide-in-from-bottom-2"
      >
        <span className="flex -space-x-1.5">
          {people.slice(0, 5).map((p) => (
            <Face
              key={p.id}
              person={p}
              size={24}
              className="ring-2 ring-(--piste-black)"
            />
          ))}
        </span>
        <span
          className={cn(
            "min-w-0 truncate px-1 text-xs font-semibold tabular-nums max-sm:max-w-20 sm:px-1.5",
            people.length === 1 && "max-[23rem]:hidden"
          )}
        >
          {people.length === 1 ? people[0].name : `${people.length} valda`}
          {moving > people.length ? (
            <span className="ml-1.5 font-medium text-[#9ee0b0]">
              +{moving - people.length} ihop
            </span>
          ) : null}
        </span>
        <Popover open={picking} onOpenChange={setPicking}>
          <PopoverTrigger
            render={
              <Button size="sm" variant="secondary">
                <HouseLineIcon />
                Flytta<span className="max-sm:hidden"> till…</span>
              </Button>
            }
          />
          <PopoverContent align="center" side="top" className="w-72">
            <HousePicker
              needed={moving}
              onPick={(house) => {
                setPicking(false)
                ctx.move(ids, house.id)
              }}
            />
          </PopoverContent>
        </Popover>
        <span className="hidden px-1 text-[11px] text-[#b9c6d6] lg:inline">
          eller klicka på ett fönster
        </span>
        {placed && (
          <Button
            size="sm"
            variant="ghost"
            className={GHOST}
            onClick={() => ctx.move(ids, null)}
          >
            <ArrowDownIcon />
            <Label>Ta ut</Label>
          </Button>
        )}
        {gang.size > ids.length && (
          <Button
            size="sm"
            variant="ghost"
            className={GHOST}
            onClick={() => ctx.setSelected([...gang])}
          >
            <UsersThreeIcon />
            <Label>Gänget ({gang.size})</Label>
            <span aria-hidden className="tabular-nums sm:hidden">
              {gang.size}
            </span>
          </Button>
        )}
        {people.length > 1 && !linked && (
          <Button
            size="sm"
            variant="ghost"
            className={GHOST}
            title="De flyttas alltid tillsammans"
            onClick={() =>
              attempt(linkPeople({ data: { ids: ids.slice(0, 200) } }))
            }
          >
            <LinkSimpleIcon />
            <Label>Para ihop</Label>
          </Button>
        )}
        {someLinked && (
          <Button
            size="sm"
            variant="ghost"
            className={GHOST}
            onClick={() => attempt(unlinkPeople({ data: { ids } }))}
          >
            <LinkBreakIcon />
            <Label>Dela på</Label>
          </Button>
        )}
        <Popover open={tagging} onOpenChange={setTagging}>
          <PopoverTrigger
            render={
              <Button size="sm" variant="ghost" className={cn(GHOST, OPEN)}>
                <TagIcon />
                <Label>Tagga</Label>
              </Button>
            }
          />
          <PopoverContent align="center" side="top" className="w-64">
            <TagPicker
              people={people}
              tags={ctx.derived.tags}
              onChange={({ add = [], remove = [] }) =>
                attempt(tagPeople({ data: { ids, add, remove } }))
              }
            />
          </PopoverContent>
        </Popover>
        {flags.length > 0 && (
          <DropdownMenu>
            <DropdownMenuTrigger
              render={
                <Button size="sm" variant="ghost" className={cn(GHOST, OPEN)}>
                  <CheckSquareIcon />
                  <Label>Märk</Label>
                </Button>
              }
            />
            <DropdownMenuContent side="top" className="w-52">
              {flags.map((f) => {
                const on = people.every((p) => p.fields[f.id] === true)
                return (
                  <DropdownMenuGroup key={f.id}>
                    <DropdownMenuItem onClick={() => setFlag(f.id, !on)}>
                      <i
                        className="size-2.5 rounded-full"
                        style={{ background: MARKER[f.color] }}
                      />
                      {on ? "Ta bort" : "Sätt"} {fieldLabel(f.name)}
                    </DropdownMenuItem>
                  </DropdownMenuGroup>
                )
              })}
            </DropdownMenuContent>
          </DropdownMenu>
        )}
        {people.length === 1 && (
          <Button
            size="sm"
            variant="ghost"
            className={GHOST}
            onClick={() => ctx.openPerson(people[0].id)}
          >
            <ArrowSquareOutIcon />
            <Label>Öppna</Label>
          </Button>
        )}
        <Button
          size="icon-sm"
          variant="ghost"
          aria-label="Avmarkera"
          className={GHOST}
          onClick={() => ctx.setSelected([])}
        >
          <XIcon />
        </Button>
      </div>
    </div>
  )
}
