import {
  ArrowDownIcon,
  CheckIcon,
  HouseLineIcon,
  LinkBreakIcon,
  LinkSimpleIcon,
  PlusIcon,
  ProhibitIcon,
  TrashIcon,
  XIcon,
} from "@phosphor-icons/react"
import { useEffect, useState } from "react"
import { toast } from "sonner"
import { isMatched, together } from "@/lib/housing/board"
import {
  addWish,
  deletePeople,
  deleteWish,
  linkPeople,
  resolveWishes,
  savePerson,
  setFace,
  tagPeople,
  unlinkPeople,
} from "@/lib/housing/functions"
import { suggest } from "@/lib/housing/names"
import { errorText, patience } from "@/lib/housing/net"
import type { FieldValue, Person, Wish } from "@/lib/housing/types"
import { cn } from "@/lib/utils"
import { Button } from "../ui/button"
import { Input } from "../ui/input"
import { Popover, PopoverContent, PopoverTrigger } from "../ui/popover"
import { Sheet, SheetContent, SheetTitle } from "../ui/sheet"
import { run, saved } from "./attempt"
import {
  Confirm,
  FieldInput,
  PersonPicker,
  SavingInput,
  Section,
  TagPicker,
} from "./bits"
import { useBoard } from "./context"
import { Face } from "./face"
import { SEE_THROUGH } from "./look"
import {
  TagChip,
  TogetherIcon,
  Watchers,
  WishBadge,
  YearChip,
} from "./person-card"
import { firstName } from "./presence"
import { HousePicker } from "./selection-bar"

/* Everything about one person: face, house, wishes, notes, fields. */

function FacePicker({ person }: { person: Person }) {
  const [manual, setManual] = useState("")
  const [open, setOpen] = useState(false)
  const choose = (kthid: string | null) => {
    setOpen(false)
    void run(setFace({ data: { id: person.id, kthid } }))
  }
  const candidates = person.kthidCandidates.filter(
    (c) => c.kthid !== person.kthid
  )
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={
          <button
            type="button"
            className="group relative rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring"
            aria-label="Byt ansikte"
          >
            <Face person={person} size={72} />
            <span className="absolute inset-x-0 bottom-0 bg-(--piste-black)/75 py-0.5 text-center text-[10px] font-semibold text-white opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100">
              Byt
            </span>
          </button>
        }
      />
      <PopoverContent align="start" className="w-72">
        <p className="text-xs font-semibold">Vem är det?</p>
        <div className="flex flex-col">
          {candidates.map((c) => (
            <button
              key={c.kthid}
              type="button"
              onClick={() => choose(c.kthid)}
              className="flex items-center gap-2.5 px-1 py-1.5 text-left hover:bg-accent"
            >
              <Face person={{ name: c.name, kthid: c.kthid }} size={36} />
              <span className="flex min-w-0 flex-col">
                <span className="truncate text-xs font-semibold">{c.name}</span>
                <span className="text-[11px] text-muted-foreground">
                  {c.kthid}
                  {c.yearTag ? ` · ${c.yearTag}` : ""}
                </span>
              </span>
            </button>
          ))}
          {!candidates.length && (
            <p className="py-1 text-xs text-muted-foreground">
              Inga fler förslag från rfinger.
            </p>
          )}
        </div>
        <form
          className="flex gap-1.5"
          onSubmit={(e) => {
            e.preventDefault()
            if (manual.trim()) choose(manual.trim())
          }}
        >
          <Input
            value={manual}
            onChange={(e) => setManual(e.target.value)}
            placeholder="KTH-id"
            aria-label="KTH-id"
            className="h-8"
          />
          <Button type="submit" size="sm" variant="outline">
            Välj
          </Button>
        </form>
        {person.kthid && (
          <Button size="sm" variant="ghost" onClick={() => choose(null)}>
            <ProhibitIcon />
            Ingen bild
          </Button>
        )}
      </PopoverContent>
    </Popover>
  )
}

function WishRow({ wish, person }: { wish: Wish; person: Person }) {
  const { derived, board, openPerson } = useBoard()
  const [picking, setPicking] = useState(false)
  const target = wish.targetId
    ? derived.peopleById.get(wish.targetId)
    : undefined
  const matched = isMatched(wish) && target
  const together =
    matched && person.houseId !== null && target.houseId === person.houseId
  const options = board.people.filter((p) => p.id !== person.id)
  const hints =
    !matched && wish.status !== "ignored" && wish.raw
      ? suggest(wish.raw, options, (p) => p.name, { limit: 2, min: 0.6 })
      : []
  const resolve = (
    targetId: number | null,
    status: "confirmed" | "open" | "ignored"
  ) =>
    run(
      resolveWishes({ data: { changes: [{ id: wish.id, targetId, status }] } })
    )

  return (
    <li className="flex flex-col gap-1.5 py-2">
      <div className="flex items-center gap-2">
        {matched ? (
          <button
            type="button"
            onClick={() => openPerson(target.id)}
            className="flex min-w-0 shrink-[0.25] items-center gap-2 text-left hover:underline"
          >
            <Face person={target} size={26} />
            <span className="truncate text-xs font-semibold">
              {target.name}
            </span>
          </button>
        ) : (
          <span
            className={cn(
              "truncate text-xs",
              wish.status === "ignored" && "text-muted-foreground line-through"
            )}
          >
            {wish.raw || "?"}
          </span>
        )}
        {matched && (
          <span
            className={cn(
              "min-w-0 truncate text-[11px] font-medium",
              together ? "text-(--piste-green)" : "text-muted-foreground"
            )}
          >
            {together
              ? "bor ihop"
              : target.houseId
                ? (derived.housesById.get(target.houseId)?.name ?? "")
                : "oplacerad"}
          </span>
        )}
        <span className="ml-auto flex shrink-0 items-center gap-0.5">
          {wish.status === "auto" && (
            <Button
              size="icon-xs"
              variant="ghost"
              aria-label="Stämmer"
              title="Stämmer"
              onClick={() => resolve(wish.targetId, "confirmed")}
            >
              <CheckIcon />
            </Button>
          )}
          <Popover open={picking} onOpenChange={setPicking}>
            <PopoverTrigger
              render={
                <Button size="xs" variant="ghost">
                  {matched ? "Byt" : "Välj"}
                </Button>
              }
            />
            <PopoverContent align="end" className="w-72">
              <PersonPicker
                people={options}
                initial={wish.raw}
                onPick={(p) => {
                  setPicking(false)
                  void resolve(p.id, "confirmed")
                }}
              />
            </PopoverContent>
          </Popover>
          {!matched && wish.status !== "ignored" && wish.raw && (
            <Button
              size="icon-xs"
              variant="ghost"
              aria-label="Inte en person"
              title="Inte en person"
              onClick={() => resolve(null, "ignored")}
            >
              <ProhibitIcon />
            </Button>
          )}
          <Button
            size="icon-xs"
            variant="ghost"
            aria-label="Ta bort önskemålet"
            title="Ta bort"
            onClick={() => run(deleteWish({ data: { id: wish.id } }))}
          >
            <XIcon />
          </Button>
        </span>
      </div>
      {matched && wish.raw && wish.raw !== target.name && (
        <span className="text-[11px] text-muted-foreground">
          Skrev ”{wish.raw}”
        </span>
      )}
      {hints.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          {hints.map(({ item, score }) => (
            <button
              key={item.id}
              type="button"
              onClick={() => resolve(item.id, "confirmed")}
              className="flex items-center gap-1.5 border border-dashed border-(--piste-blue)/50 bg-[rgb(31_111_235/5%)] py-0.5 pr-2 pl-0.5 text-[11px] hover:bg-[rgb(31_111_235/12%)]"
            >
              <Face person={item} size={18} />
              {item.name}
              <span className="text-muted-foreground tabular-nums">
                {Math.round(score * 100)}%
              </span>
            </button>
          ))}
        </div>
      )}
    </li>
  )
}

export function PersonSheet({
  id,
  onClose,
  onOpenHouse,
  onOpenPerson,
}: {
  id: number | null
  onClose: () => void
  onOpenHouse: (id: number) => void
  onOpenPerson: (id: number) => void
}) {
  const ctx = useBoard()
  const person = id ? ctx.derived.peopleById.get(id) : undefined
  // Keep showing the last person while the sheet slides away.
  const [last, setLast] = useState<Person | undefined>(undefined)
  if (person && person !== last) setLast(person)
  const shown = person ?? last
  // Deleted by someone else while open: close it properly.
  useEffect(() => {
    if (id !== null && !person) onClose()
  }, [id, person, onClose])
  return (
    <Sheet open={!!person} onOpenChange={(open) => !open && onClose()}>
      <SheetContent
        overlayClassName={SEE_THROUGH}
        className="w-full gap-0 overflow-y-auto data-[side=right]:w-full data-[side=right]:sm:max-w-md"
      >
        {shown && (
          <PersonBody
            person={shown}
            onClose={onClose}
            onOpenHouse={onOpenHouse}
            onOpenPerson={onOpenPerson}
          />
        )}
      </SheetContent>
    </Sheet>
  )
}

function PersonBody({
  person,
  onClose,
  onOpenHouse,
  onOpenPerson,
}: {
  person: Person
  onClose: () => void
  onOpenHouse: (id: number) => void
  onOpenPerson: (id: number) => void
}) {
  const ctx = useBoard()
  const [placing, setPlacing] = useState(false)
  const [adding, setAdding] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [tagging, setTagging] = useState(false)
  const info = ctx.derived.person.get(person.id)
  const house = person.houseId
    ? ctx.derived.housesById.get(person.houseId)
    : undefined
  const wishes = ctx.board.wishes
    .filter((w) => w.personId === person.id)
    .sort((a, b) => a.position - b.position || a.id - b.id)
  const wantedBy = (info?.wantedBy ?? [])
    .filter((pid) => !info?.wants.includes(pid))
    .map((pid) => ctx.derived.peopleById.get(pid))
    .filter((p): p is Person => !!p)
  const save = (patch: Parameters<typeof savePerson>[0]["data"]["patch"]) =>
    saved(savePerson({ data: { id: person.id, patch }, signal: patience() }))
  const saveField = (fieldId: number, value: FieldValue) =>
    save({ fields: { [fieldId]: value } })

  return (
    <div className="flex flex-col gap-6 p-5 pt-6">
      <header className="flex items-start gap-4 pr-8">
        <FacePicker person={person} />
        <div className="flex min-w-0 flex-col gap-1.5 pt-1">
          <SheetTitle className="trail-sign font-extrabold text-2xl leading-none">
            {person.name}
          </SheetTitle>
          <div className="flex flex-wrap items-center gap-2">
            <YearChip year={person.year} />
            <WishBadge info={info} placed={person.houseId !== null} />
            <TogetherIcon person={person} />
            <Watchers viewers={ctx.others.focus.get(`person:${person.id}`)} />
          </div>
          {person.kthid && person.kthidStatus === "auto" && (
            <p className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
              Ansiktet hittades automatiskt.
              <button
                type="button"
                className="font-semibold text-(--piste-blue) hover:underline"
                onClick={() =>
                  run(setFace({ data: { id: person.id, kthid: person.kthid } }))
                }
              >
                Stämmer
              </button>
            </p>
          )}
        </div>
      </header>

      <Section title="Boende">
        <div className="flex items-center gap-2">
          {house ? (
            <button
              type="button"
              onClick={() => onOpenHouse(house.id)}
              className="well flex min-w-0 flex-1 items-center gap-2 px-3 py-2 text-left text-xs font-semibold hover:bg-accent"
            >
              <HouseLineIcon className="size-4 shrink-0" />
              <span className="truncate">{house.name}</span>
            </button>
          ) : (
            <span className="flex-1 text-xs text-muted-foreground">
              Oplacerad
            </span>
          )}
          <Popover open={placing} onOpenChange={setPlacing}>
            <PopoverTrigger
              render={
                <Button size="sm" variant="outline">
                  {house ? "Flytta" : "Placera"}
                </Button>
              }
            />
            <PopoverContent align="end" className="w-72">
              <HousePicker
                current={person.houseId}
                onPick={(h) => {
                  setPlacing(false)
                  ctx.move([person.id], h.id)
                }}
              />
            </PopoverContent>
          </Popover>
          {house && (
            <Button
              size="sm"
              variant="ghost"
              onClick={() => ctx.move([person.id], null)}
            >
              <ArrowDownIcon />
              Ta ut
            </Button>
          )}
        </div>
      </Section>

      <TogetherSection person={person} onOpenPerson={onOpenPerson} />

      <Section
        title="Taggar"
        aside={
          <Popover open={tagging} onOpenChange={setTagging}>
            <PopoverTrigger
              render={
                <Button size="xs" variant="ghost">
                  <PlusIcon />
                  Tagga
                </Button>
              }
            />
            <PopoverContent align="end" className="w-64">
              <TagPicker
                people={[person]}
                tags={ctx.derived.tags}
                onChange={({ add = [], remove = [] }) =>
                  run(tagPeople({ data: { ids: [person.id], add, remove } }))
                }
              />
            </PopoverContent>
          </Popover>
        }
      >
        {person.tags.length ? (
          <div className="flex flex-wrap gap-1.5">
            {person.tags.map((tag) => (
              <span key={tag} className="flex items-center">
                <TagChip tag={tag} className="pr-1" />
                <button
                  type="button"
                  aria-label={`Ta bort ${tag}`}
                  onClick={() =>
                    run(
                      tagPeople({ data: { ids: [person.id], remove: [tag] } })
                    )
                  }
                  className="grid size-[18px] place-items-center text-muted-foreground hover:text-foreground"
                >
                  <XIcon className="size-3" />
                </button>
              </span>
            ))}
          </div>
        ) : (
          <p className="text-xs text-muted-foreground">Inga taggar.</p>
        )}
      </Section>

      <Section
        title="Vill bo med"
        aside={
          <Popover open={adding} onOpenChange={setAdding}>
            <PopoverTrigger
              render={
                <Button size="xs" variant="ghost">
                  <PlusIcon />
                  Lägg till
                </Button>
              }
            />
            <PopoverContent align="end" className="w-72">
              <PersonPicker
                people={ctx.board.people}
                exclude={new Set([person.id, ...(info?.wants ?? [])])}
                onPick={(p) => {
                  setAdding(false)
                  void run(
                    addWish({ data: { personId: person.id, targetId: p.id } })
                  )
                }}
              />
            </PopoverContent>
          </Popover>
        }
      >
        {wishes.length ? (
          <ul className="flex flex-col divide-y divide-border">
            {wishes.map((w) => (
              <WishRow key={w.id} wish={w} person={person} />
            ))}
          </ul>
        ) : (
          <p className="text-xs text-muted-foreground">Inga önskemål.</p>
        )}
        {wantedBy.length > 0 && (
          <div className="flex flex-col gap-1.5 pt-1">
            <span className="text-[11px] font-medium text-muted-foreground">
              Önskas av
            </span>
            <div className="flex flex-wrap gap-1.5">
              {wantedBy.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => onOpenPerson(p.id)}
                  className="flex items-center gap-1.5 border border-border py-0.5 pr-2 pl-0.5 text-[11px] hover:bg-accent"
                >
                  <Face person={p} size={18} />
                  {firstName(p.name)}
                </button>
              ))}
            </div>
          </div>
        )}
      </Section>

      <Section title="Andra önskemål">
        <SavingInput
          multiline
          aria-label="Andra önskemål"
          value={person.wishText}
          onSave={(wishText) => save({ wishText })}
        />
      </Section>

      <Section title="Uppgifter">
        <div className="grid grid-cols-[minmax(0,9rem)_1fr] items-center gap-3">
          <label
            htmlFor="person-name"
            className="text-xs text-muted-foreground"
          >
            Namn
          </label>
          <SavingInput
            id="person-name"
            value={person.name}
            onSave={(name) => name.trim() && save({ name })}
          />
          <label
            htmlFor="person-year"
            className="text-xs text-muted-foreground"
          >
            Årskurs
          </label>
          <SavingInput
            id="person-year"
            value={person.year}
            onSave={(year) => save({ year })}
          />
        </div>
        {ctx.personFields.map((f) => (
          <FieldInput
            key={f.id}
            field={f}
            value={person.fields[f.id]}
            onSave={(v) => saveField(f.id, v)}
          />
        ))}
        <SavingInput
          multiline
          aria-label="Anteckningar"
          placeholder="Anteckningar"
          value={person.notes}
          onSave={(notes) => save({ notes })}
        />
      </Section>

      <footer className="flex items-center justify-between gap-2 border-t border-border pt-4 text-[11px] text-muted-foreground">
        <span>
          {person.placedBy && house ? `Placerad av ${person.placedBy}` : ""}
          {person.respondedAt
            ? `${person.placedBy && house ? " · " : ""}Svarade ${new Date(person.respondedAt).toLocaleDateString("sv-SE")}`
            : ""}
        </span>
        <Button
          size="sm"
          variant="destructive"
          onClick={() => setDeleting(true)}
        >
          <TrashIcon />
          Ta bort
        </Button>
      </footer>
      <Confirm
        open={deleting}
        onOpenChange={setDeleting}
        title={`Ta bort ${person.name}?`}
        description="Personen och hens önskemål försvinner. Andras önskemål om hen blir okopplade."
        action="Ta bort"
        onConfirm={async () => {
          try {
            await deletePeople({ data: { ids: [person.id] } })
            onClose()
          } catch (error) {
            toast.error(errorText(error, "Det gick inte."))
          }
        }}
      />
    </div>
  )
}

/** Who they always live with (linked), or who they could be linked with. */
function TogetherSection({
  person,
  onOpenPerson,
}: {
  person: Person
  onOpenPerson: (id: number) => void
}) {
  const ctx = useBoard()
  const [adding, setAdding] = useState(false)
  const members = together(person.id, ctx.derived).filter(
    (id) => id !== person.id
  )
  const mutual = (ctx.derived.person.get(person.id)?.mutual ?? []).filter(
    (id) => !members.includes(id)
  )
  const link = (other: number) =>
    run(linkPeople({ data: { ids: [person.id, other] } }))
  const chip = (id: number) => {
    const p = ctx.derived.peopleById.get(id)
    if (!p) return null
    return (
      <button
        key={id}
        type="button"
        onClick={() => onOpenPerson(id)}
        className="flex items-center gap-1.5 border border-border py-0.5 pr-2 pl-0.5 text-[11px] font-medium hover:bg-accent"
      >
        <Face person={p} size={20} />
        {p.name}
      </button>
    )
  }
  return (
    <Section
      title="Bor ihop med"
      aside={
        <Popover open={adding} onOpenChange={setAdding}>
          <PopoverTrigger
            render={
              <Button size="xs" variant="ghost">
                <LinkSimpleIcon />
                Para ihop
              </Button>
            }
          />
          <PopoverContent align="end" className="w-72">
            <PersonPicker
              people={ctx.board.people}
              exclude={new Set([person.id, ...members])}
              onPick={(p) => {
                setAdding(false)
                void link(p.id)
              }}
            />
          </PopoverContent>
        </Popover>
      }
    >
      {members.length > 0 ? (
        <div className="flex flex-wrap items-center gap-1.5">
          {members.map(chip)}
          <Button
            size="xs"
            variant="ghost"
            className="ml-auto"
            onClick={() => run(unlinkPeople({ data: { ids: [person.id] } }))}
          >
            <LinkBreakIcon />
            Dela på
          </Button>
        </div>
      ) : (
        <p className="text-xs text-muted-foreground">
          Ingen. Ihopparade flyttas alltid tillsammans.
        </p>
      )}
      {mutual.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] text-muted-foreground">
            Har önskat varandra:
          </span>
          {mutual.map((id) => {
            const p = ctx.derived.peopleById.get(id)
            if (!p) return null
            return (
              <button
                key={id}
                type="button"
                onClick={() => link(id)}
                className="flex items-center gap-1.5 border border-dashed border-(--piste-green) py-0.5 pr-2 pl-0.5 text-[11px] font-medium hover:bg-[rgb(31_157_85/8%)]"
              >
                <Face person={p} size={18} />
                <LinkSimpleIcon className="size-3 text-(--piste-green)" />
                {firstName(p.name)}
              </button>
            )
          })}
        </div>
      )}
    </Section>
  )
}
