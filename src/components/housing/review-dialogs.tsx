import {
  ArrowClockwiseIcon,
  CheckIcon,
  EyeSlashIcon,
  LinkSimpleIcon,
  ProhibitIcon,
  TagIcon,
} from "@phosphor-icons/react"
import { useMemo, useState, useSyncExternalStore } from "react"
import { toast } from "sonner"
import { mutualGroups } from "@/lib/housing/board"
import {
  confirmFaces,
  linkPeople,
  makeGroup,
  matchFaces,
  resolveWishes,
  setFace,
} from "@/lib/housing/functions"
import { normalizeName, suggest } from "@/lib/housing/names"
import type { Person, Wish } from "@/lib/housing/types"
import { cn } from "@/lib/utils"
import { Button } from "../ui/button"
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "../ui/dialog"
import { Popover, PopoverContent, PopoverTrigger } from "../ui/popover"
import { run } from "./attempt"
import { PersonPicker } from "./bits"
import { useBoard } from "./context"
import { Face } from "./face"
import { YearChip } from "./person-card"
import { firstName } from "./presence"

type WishGroup = {
  key: string
  raw: string
  wishes: Wish[]
  writers: Person[]
  hints: { item: Person; score: number }[]
}

/** A sure suggestion: very close, and clearly better than the next. */
const sure = (g: WishGroup) =>
  g.hints[0] &&
  g.hints[0].score >= 0.9 &&
  (!g.hints[1] || g.hints[0].score - g.hints[1].score >= 0.08)

/**
 * Names people wrote that aren't exactly anyone: pick who they meant, tag
 * everyone who wrote it ("NLG", "DKM"), or set it aside.
 */
export function WishesDialog({
  open,
  onOpenChange,
  onOpenPerson,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  onOpenPerson: (id: number) => void
}) {
  const { board, derived } = useBoard()
  const groups = useMemo(() => {
    const map = new Map<string, WishGroup>()
    for (const w of board.wishes) {
      if (w.status !== "open" || !w.raw) continue
      const writer = derived.peopleById.get(w.personId)
      if (!writer) continue
      const key = normalizeName(w.raw) || w.raw
      const group = map.get(key) ?? {
        key,
        raw: w.raw,
        wishes: [],
        writers: [],
        hints: [],
      }
      group.wishes.push(w)
      if (!group.writers.includes(writer)) group.writers.push(writer)
      map.set(key, group)
    }
    for (const g of map.values())
      g.hints = suggest(
        g.raw,
        board.people.filter((p) => !g.writers.includes(p)),
        (p) => p.name,
        { limit: 3, min: 0.6 }
      )
    return [...map.values()].sort(
      (a, b) =>
        b.writers.length - a.writers.length ||
        (b.hints[0]?.score ?? 0) - (a.hints[0]?.score ?? 0)
    )
  }, [board.wishes, board.people, derived])

  const resolve = (
    g: WishGroup,
    targetId: number | null,
    status: "confirmed" | "ignored"
  ) =>
    run(
      resolveWishes({
        data: {
          changes: g.wishes.map((w) => ({ id: w.id, targetId, status })),
        },
      })
    )
  const sureGroups = groups.filter(sure)

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] gap-3 overflow-x-hidden overflow-y-auto sm:max-w-2xl">
        <DialogHeader className="flex-row flex-wrap items-center justify-between gap-2 pr-8">
          <DialogTitle className="trail-sign font-extrabold text-xl">
            Namn att koppla · {groups.length}
          </DialogTitle>
          {sureGroups.length > 0 && (
            <Button
              size="sm"
              onClick={() =>
                run(
                  resolveWishes({
                    data: {
                      changes: sureGroups.flatMap((g) =>
                        g.wishes.map((w) => ({
                          id: w.id,
                          targetId: g.hints[0].item.id,
                          status: "confirmed" as const,
                        }))
                      ),
                    },
                  })
                )
              }
            >
              <CheckIcon />
              Koppla {sureGroups.length} säkra
            </Button>
          )}
        </DialogHeader>
        {groups.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted-foreground">
            Alla önskemål är kopplade.
          </p>
        ) : (
          <ul className="flex flex-col divide-y divide-border">
            {groups.map((g) => (
              <WishGroupRow
                key={g.key}
                group={g}
                onResolve={(targetId, status) => resolve(g, targetId, status)}
                onOpenPerson={onOpenPerson}
              />
            ))}
          </ul>
        )}
      </DialogContent>
    </Dialog>
  )
}

function WishGroupRow({
  group,
  onResolve,
  onOpenPerson,
}: {
  group: WishGroup
  onResolve: (targetId: number | null, status: "confirmed" | "ignored") => void
  onOpenPerson: (id: number) => void
}) {
  const { board } = useBoard()
  const [picking, setPicking] = useState(false)
  return (
    <li className="flex flex-col gap-2 py-3">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <b className="min-w-0 truncate text-sm">”{group.raw}”</b>
        <span className="flex shrink-0 items-center gap-1 text-[11px] text-muted-foreground">
          från
          <span className="flex -space-x-1">
            {group.writers.slice(0, 5).map((p) => (
              <button
                key={p.id}
                type="button"
                title={p.name}
                onClick={() => onOpenPerson(p.id)}
                className="rounded-full ring-2 ring-white"
              >
                <Face person={p} size={20} />
              </button>
            ))}
          </span>
          {group.writers.length === 1
            ? firstName(group.writers[0].name)
            : group.writers.length}
        </span>
        <span className="ml-auto flex shrink-0 items-center gap-0.5">
          <Popover open={picking} onOpenChange={setPicking}>
            <PopoverTrigger
              render={
                <Button size="xs" variant="ghost">
                  Välj person
                </Button>
              }
            />
            <PopoverContent align="end" className="w-72">
              <PersonPicker
                people={board.people}
                initial={group.raw}
                onPick={(p) => {
                  setPicking(false)
                  onResolve(p.id, "confirmed")
                }}
              />
            </PopoverContent>
          </Popover>
          <Button
            size="xs"
            variant="ghost"
            title={`Tagga alla som skrev det med ${group.raw.trim()}`}
            onClick={() =>
              run(
                makeGroup({
                  data: {
                    name: group.raw.trim().slice(0, 40),
                    wishIds: group.wishes.map((w) => w.id),
                  },
                })
              )
            }
          >
            <TagIcon />
            Tagga
          </Button>
          <Button
            size="icon-xs"
            variant="ghost"
            aria-label="Inte en person"
            title="Inte en person"
            onClick={() => onResolve(null, "ignored")}
          >
            <ProhibitIcon />
          </Button>
        </span>
      </div>
      {group.hints.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {group.hints.map(({ item, score }, i) => (
            <button
              key={item.id}
              type="button"
              onClick={() => onResolve(item.id, "confirmed")}
              className={cn(
                "flex items-center gap-1.5 border py-0.5 pr-2 pl-0.5 text-xs hover:bg-[rgb(31_111_235/10%)]",
                i === 0 && sure(group)
                  ? "border-(--piste-blue) bg-[rgb(31_111_235/6%)]"
                  : "border-dashed border-input"
              )}
            >
              <Face person={item} size={20} />
              {item.name}
              <span className="text-[11px] text-muted-foreground tabular-nums">
                {Math.round(score * 100)}%
              </span>
            </button>
          ))}
        </div>
      )}
    </li>
  )
}

/**
 * Faces from rfinger: confirm the ones found automatically, and pick the
 * right account where several people share a name.
 */
export function FacesDialog({
  open,
  onOpenChange,
  onOpenPerson,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  onOpenPerson: (id: number) => void
}) {
  const { board } = useBoard()
  const [wrong, setWrong] = useState<Set<number>>(new Set())
  const [searching, setSearching] = useState(false)
  const choose = board.people.filter(
    (p) => !p.kthid && p.kthidCandidates.length > 0 && p.kthidStatus !== "none"
  )
  const auto = board.people.filter((p) => p.kthid && p.kthidStatus === "auto")
  const missing = board.people.filter(
    (p) => !p.kthid && !p.kthidCandidates.length && p.kthidStatus !== "none"
  )
  const confirmable = auto.filter((p) => !wrong.has(p.id))

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] gap-4 overflow-x-hidden overflow-y-auto sm:max-w-2xl">
        <DialogHeader className="flex-row flex-wrap items-center justify-between gap-2 pr-8">
          <DialogTitle className="trail-sign font-extrabold text-xl">
            Ansikten
          </DialogTitle>
          <Button
            size="sm"
            variant="outline"
            disabled={searching}
            onClick={async () => {
              setSearching(true)
              const result = await run(matchFaces({ data: {} }))
              setSearching(false)
              if (result) toast(`Hittade ${result.found} av ${result.looked}.`)
            }}
          >
            <ArrowClockwiseIcon
              className={searching ? "animate-spin" : undefined}
            />
            Sök igen i rfinger
          </Button>
        </DialogHeader>

        {choose.length > 0 && (
          <section className="flex flex-col gap-2">
            <h3 className="trail-sign text-base">
              Vem är vem · {choose.length}
            </h3>
            <ul className="flex flex-col divide-y divide-border">
              {choose.map((p) => (
                <li
                  key={p.id}
                  className="flex flex-wrap items-center gap-2 py-2"
                >
                  <button
                    type="button"
                    onClick={() => onOpenPerson(p.id)}
                    className="w-40 truncate text-left text-xs font-semibold hover:underline"
                  >
                    {p.name}
                  </button>
                  {p.kthidCandidates.map((c) => (
                    <button
                      key={c.kthid}
                      type="button"
                      onClick={() =>
                        run(setFace({ data: { id: p.id, kthid: c.kthid } }))
                      }
                      className="flex items-center gap-1.5 border border-input py-0.5 pr-2 pl-0.5 text-[11px] hover:bg-accent"
                      title={`${c.name} (${c.kthid})`}
                    >
                      <Face
                        person={{ name: c.name, kthid: c.kthid }}
                        size={28}
                      />
                      <span className="flex flex-col text-left leading-tight">
                        <span>{c.name}</span>
                        <span className="text-muted-foreground">
                          {c.yearTag ?? c.kthid}
                        </span>
                      </span>
                    </button>
                  ))}
                  <Button
                    size="xs"
                    variant="ghost"
                    onClick={() =>
                      run(setFace({ data: { id: p.id, kthid: null } }))
                    }
                  >
                    Ingen
                  </Button>
                </li>
              ))}
            </ul>
          </section>
        )}

        {auto.length > 0 && (
          <section className="flex flex-col gap-2">
            <div className="flex items-center justify-between gap-2">
              <h3 className="trail-sign text-base">
                Hittade automatiskt · {auto.length}
              </h3>
              <Button
                size="sm"
                disabled={!confirmable.length}
                onClick={async () => {
                  await run(
                    confirmFaces({
                      data: { ids: confirmable.map((p) => p.id) },
                    })
                  )
                  setWrong(new Set())
                }}
              >
                <CheckIcon />
                Stämmer, {confirmable.length}
              </Button>
            </div>
            <p className="text-[11px] text-muted-foreground">
              Klicka på de som är fel.
            </p>
            <div className="grid grid-cols-[repeat(auto-fill,minmax(5.5rem,1fr))] gap-2">
              {auto.map((p) => {
                const off = wrong.has(p.id)
                return (
                  <button
                    key={p.id}
                    type="button"
                    aria-pressed={off}
                    onClick={() => {
                      const next = new Set(wrong)
                      if (off) next.delete(p.id)
                      else next.add(p.id)
                      setWrong(next)
                    }}
                    onDoubleClick={() => onOpenPerson(p.id)}
                    className={cn(
                      "flex flex-col items-center gap-1 p-1.5 text-center text-[11px] leading-tight hover:bg-accent",
                      off && "opacity-40 grayscale"
                    )}
                  >
                    <Face person={p} size={48} />
                    <span className="line-clamp-2">{p.name}</span>
                  </button>
                )
              })}
            </div>
          </section>
        )}

        {missing.length > 0 && (
          <section className="flex flex-col gap-2">
            <h3 className="trail-sign text-base">
              Inte hittade · {missing.length}
            </h3>
            <div className="flex flex-wrap gap-1.5">
              {missing.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => onOpenPerson(p.id)}
                  className="flex items-center gap-1.5 border border-border py-0.5 pr-2 pl-0.5 text-[11px] hover:bg-accent"
                >
                  <Face person={p} size={20} />
                  {p.name}
                </button>
              ))}
            </div>
          </section>
        )}

        {!choose.length && !auto.length && !missing.length && (
          <p className="py-6 text-center text-sm text-muted-foreground">
            Alla ansikten är klara.
          </p>
        )}
      </DialogContent>
    </Dialog>
  )
}

const HIDDEN_PAIRS = "boende-pairs-hidden"
const hiddenListeners = new Set<() => void>()
const readHidden = () =>
  typeof localStorage === "undefined"
    ? "[]"
    : (localStorage.getItem(HIDDEN_PAIRS) ?? "[]")

export const pairKey = (ids: number[]) =>
  [...ids].sort((a, b) => a - b).join("-")

/** Suggested pairs skipped on this computer. */
export function useHiddenPairs() {
  const raw = useSyncExternalStore(
    (listener) => {
      hiddenListeners.add(listener)
      return () => hiddenListeners.delete(listener)
    },
    readHidden,
    () => "[]"
  )
  const hidden = useMemo(() => {
    try {
      return new Set<string>(JSON.parse(raw))
    } catch {
      return new Set<string>()
    }
  }, [raw])
  const hide = (ids: number[]) => {
    localStorage.setItem(
      HIDDEN_PAIRS,
      JSON.stringify([...hidden, pairKey(ids)])
    )
    for (const listener of hiddenListeners) listener()
  }
  return { hidden, hide }
}

/**
 * People who chose each other: link them so they always live together
 * (moving one moves them all). Suggestions you skip stay hidden on this
 * computer.
 */
export function PairsDialog({
  open,
  onOpenChange,
  onOpenPerson,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  onOpenPerson: (id: number) => void
}) {
  const { board, derived } = useBoard()
  const { hidden, hide } = useHiddenPairs()
  const biggest = Math.max(2, ...board.houses.map((h) => h.beds + h.extraBeds))
  const keyOf = pairKey
  const shown = mutualGroups(derived, biggest).filter(
    (g) => !hidden.has(keyOf(g))
  )
  const link = (ids: number[]) => run(linkPeople({ data: { ids } }))

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] gap-3 overflow-x-hidden overflow-y-auto sm:max-w-xl">
        <DialogHeader className="flex-row flex-wrap items-center justify-between gap-2 pr-8">
          <DialogTitle className="trail-sign font-extrabold text-xl">
            Para ihop · {shown.length}
          </DialogTitle>
          {shown.length > 1 && (
            <Button
              size="sm"
              onClick={async () => {
                for (const g of shown) await link(g)
              }}
            >
              <LinkSimpleIcon />
              Para ihop alla
            </Button>
          )}
        </DialogHeader>
        <p className="text-xs text-muted-foreground">
          De har önskat varandra. Ihopparade flyttas alltid tillsammans.
        </p>
        {shown.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted-foreground">
            Alla som önskat varandra är ihopparade.
          </p>
        ) : (
          <ul className="flex flex-col divide-y divide-border">
            {shown.map((ids) => {
              const people = ids
                .map((id) => derived.peopleById.get(id))
                .filter((p): p is Person => !!p)
              const homes = new Set(people.map((p) => p.houseId))
              const split = homes.size > 1 && [...homes].some((h) => h !== null)
              return (
                <li key={keyOf(ids)} className="flex items-center gap-3 py-2.5">
                  <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1.5">
                    {people.map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => onOpenPerson(p.id)}
                        className="flex items-center gap-1.5 text-left text-xs font-semibold hover:underline"
                      >
                        <Face person={p} size={24} />
                        {p.name}
                        <YearChip year={p.year} />
                      </button>
                    ))}
                    {split && (
                      <span className="text-[11px] text-(--piste-blue)">
                        Bor isär nu, flyttas ihop
                      </span>
                    )}
                  </span>
                  <Button size="xs" onClick={() => link(ids)}>
                    <LinkSimpleIcon />
                    Para ihop
                  </Button>
                  <Button
                    size="icon-xs"
                    variant="ghost"
                    aria-label="Hoppa över"
                    title="Hoppa över"
                    onClick={() => hide(ids)}
                  >
                    <EyeSlashIcon />
                  </Button>
                </li>
              )
            })}
          </ul>
        )}
      </DialogContent>
    </Dialog>
  )
}
