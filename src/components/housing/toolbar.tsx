import {
  ArrowCounterClockwiseIcon,
  BuildingsIcon,
  ClockCounterClockwiseIcon,
  CopyIcon,
  DotsThreeIcon,
  DownloadSimpleIcon,
  FadersHorizontalIcon,
  FunnelIcon,
  HouseLineIcon,
  LinkSimpleIcon,
  ListIcon,
  MagnifyingGlassIcon,
  MapTrifoldIcon,
  PlusIcon,
  PrinterIcon,
  QuestionIcon,
  SlidersHorizontalIcon,
  SmileyIcon,
  TableIcon,
  TrashIcon,
  UploadSimpleIcon,
  UserCircleIcon,
  UserPlusIcon,
  XIcon,
} from "@phosphor-icons/react"
import { toast } from "sonner"
import { mutualGroups } from "@/lib/housing/board"
import { refreshSkistar } from "@/lib/housing/functions"
import { normalizeName } from "@/lib/housing/names"
import { EMOTES, type Emote } from "@/lib/housing/types"
import type { Link } from "@/lib/housing/use-live"
import { cn } from "@/lib/utils"
import { Button } from "../ui/button"
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "../ui/dropdown-menu"
import { Input } from "../ui/input"
import { Popover, PopoverContent, PopoverTrigger } from "../ui/popover"
import { fieldLabel, useBoard } from "./context"
import type { DialogName } from "./dialogs"
import { copyTable, downloadCsv, printList } from "./export"
import { Face } from "./face"
import { EMOTE_LOOK } from "./flares"
import { LinkStatus } from "./link-status"
import { TagChip } from "./person-card"
import type { Viewer } from "./presence"
import { yearsOf } from "./queue"
import { pairKey, useHiddenPairs } from "./review-dialogs"

export type WishFilter = "unmet" | "open" | "text" | "none" | null
export type Filters = {
  years: Set<string>
  wishes: WishFilter
  /** `fieldId` (yes/no fields) or `fieldId=value` (choices). */
  fields: Set<string>
  /** People with any of these tags. */
  tags: Set<string>
}
export const NO_FILTERS: Filters = {
  years: new Set(),
  wishes: null,
  fields: new Set(),
  tags: new Set(),
}

const WISH_FILTERS: Record<Exclude<WishFilter, null>, string> = {
  unmet: "Inte uppfyllda",
  open: "Namn att koppla",
  text: "Andra önskemål",
  none: "Inga önskemål",
}

/** BOENDE, how many are placed, and who else is here. */
export type BoardView = "street" | "map" | "list"

const VIEW_WORDS: Record<string, string> = {
  street: "i husen",
  map: "på kartan",
  list: "i listan",
}

export function TitleRow({
  me,
  following,
  onFollow,
  onReact,
  link,
  waiting,
  stuck,
}: {
  me: { kthid: string; name: string }
  following: string | null
  onFollow: (kthid: string) => void
  onReact: (emote: Emote, el: Element) => void
  link: Link
  waiting: number
  stuck: boolean
}) {
  const { board, derived, others } = useBoard()
  const people = board.people.length
  const placed = people - derived.unplaced.length
  const beds = board.houses.reduce((n, h) => n + h.beds + h.extraBeds, 0)
  const share = people ? placed / people : 0
  const online = others.people.filter((p) => p.kthid !== me.kthid)
  const where = (p: Viewer) => {
    const [kind, id] = (p.focus ?? "").split(":")
    if (kind === "house")
      return `tittar på ${derived.housesById.get(Number(id))?.name ?? "ett boende"}`
    if (kind === "person")
      return `tittar på ${derived.peopleById.get(Number(id))?.name ?? "någon"}`
    if (kind === "spot") {
      const house = derived.housesById.get(Number(id))
      return `på kartan vid ${house?.building ?? house?.name ?? "ett hus"}`
    }
    return p.view ? VIEW_WORDS[p.view] : "här"
  }
  return (
    <div
      data-anchor="title"
      className="flex flex-wrap items-end gap-x-6 gap-y-3"
    >
      <h1 className="trail-sign text-4xl sm:text-5xl sm:short:text-4xl">
        Boende
      </h1>
      <div className="flex items-center gap-2 pb-1 text-sm text-muted-foreground tabular-nums max-sm:order-2 max-sm:w-full">
        <span>
          <b className="font-semibold text-foreground">{placed}</b> / {people}{" "}
          placerade
          <span className="max-[22rem]:hidden"> · {beds} platser</span>
        </span>
        <span
          aria-hidden
          className="h-1.5 w-24 overflow-hidden bg-[#e1e9f2] sm:w-32"
        >
          <i
            className="block h-full bg-(--piste-green) transition-[width] duration-500"
            style={{ width: `${share * 100}%` }}
          />
        </span>
      </div>
      <div className="ml-auto flex min-w-0 items-center gap-2.5 pb-1 max-sm:order-1">
        <LinkStatus link={link} waiting={waiting} stuck={stuck} />
        <Reactions onReact={onReact} />
        {online.map((p, i) => (
          <button
            key={p.kthid}
            type="button"
            data-follow-ui
            onClick={() => onFollow(p.kthid)}
            title={`${p.name} ${where(p)}. ${following === p.kthid ? "Klicka för att sluta följa." : "Klicka för att följa."}`}
            aria-pressed={following === p.kthid}
            aria-label={`Följ ${p.name}`}
            className={cn(
              "housing-viewer rounded-full",
              // Phones: a few faces, then a count.
              i >= 3 && following !== p.kthid && "max-sm:hidden",
              i >= 6 && following !== p.kthid && "hidden"
            )}
            style={{ "--c": p.color } as React.CSSProperties}
          >
            <Face person={{ name: p.name, kthid: p.kthid }} size={30} />
          </button>
        ))}
        {online.length > 3 && (
          <span
            title={online
              .slice(3)
              .map((p) => p.name)
              .join(", ")}
            className={cn(
              "text-xs font-semibold text-muted-foreground tabular-nums",
              online.length <= 6 && "sm:hidden"
            )}
          >
            <span className="sm:hidden">+{online.length - 3}</span>
            {online.length > 6 && (
              <span className="max-sm:hidden">+{online.length - 6}</span>
            )}
          </span>
        )}
        <span title="Du" className="rounded-full opacity-90">
          <Face person={{ name: me.name, kthid: me.kthid }} size={30} />
        </span>
      </div>
    </div>
  )
}

/** Reactions to send flying; also on the keys 1–6. */
function Reactions({
  onReact,
}: {
  onReact: (emote: Emote, el: Element) => void
}) {
  return (
    <Popover>
      <PopoverTrigger
        render={
          <Button
            variant="ghost"
            size="icon"
            aria-label="Reagera"
            className="text-muted-foreground"
          >
            <SmileyIcon className="size-5" />
          </Button>
        }
      />
      <PopoverContent align="end" className="w-auto gap-2 p-2">
        <div className="flex gap-1">
          {EMOTES.map((emote, i) => {
            const look = EMOTE_LOOK[emote]
            const Glyph = look.icon
            return (
              <button
                key={emote}
                type="button"
                title={`${look.label} (${i + 1})`}
                aria-label={look.label}
                onClick={(e) => onReact(emote, e.currentTarget)}
                className="relative grid size-10 place-items-center hover:bg-muted active:scale-90"
              >
                <Glyph
                  weight="fill"
                  className="size-6"
                  style={{ color: look.color }}
                />
                <kbd className="absolute right-0.5 bottom-0 font-sans text-[9px] text-muted-foreground">
                  {i + 1}
                </kbd>
              </button>
            )
          })}
        </div>
        <p className="px-1 text-[11px] text-muted-foreground">
          <kbd>1</kbd>–<kbd>6</kbd> vid pekaren · <kbd>/</kbd> chatta ·{" "}
          <kbd>Alt</kbd>-klick pekar
        </p>
      </PopoverContent>
    </Popover>
  )
}

function ToolChip({
  label,
  icon,
  count,
  onClick,
  tone = "red",
}: {
  label: string
  icon: React.ReactNode
  count: number
  onClick: () => void
  tone?: "red" | "blue" | "green"
}) {
  return (
    <Button
      variant="outline"
      onClick={onClick}
      aria-label={`${label}: ${count}`}
      className="gap-1.5 max-sm:gap-1 max-sm:px-2"
    >
      {icon}
      <span className="hidden sm:inline">{label}</span>
      <b
        className={cn(
          "px-1.5 text-[11px] leading-[18px] font-semibold",
          tone === "red"
            ? "bg-[rgb(217_59_59/10%)] text-(--piste-red)"
            : tone === "green"
              ? "bg-[rgb(31_157_85/12%)] text-(--piste-green)"
              : "bg-[rgb(31_111_235/10%)] text-(--piste-blue)"
        )}
      >
        {count}
      </b>
    </Button>
  )
}

/** CSV, a table to paste, or a printout. */
function ExportItems() {
  const { board } = useBoard()
  return (
    <>
      <DropdownMenuItem onClick={() => downloadCsv(board, "people")}>
        <DownloadSimpleIcon />
        CSV, en rad per person
      </DropdownMenuItem>
      <DropdownMenuItem onClick={() => downloadCsv(board, "houses")}>
        <DownloadSimpleIcon />
        CSV, en rad per boende
      </DropdownMenuItem>
      <DropdownMenuItem
        onClick={async () => {
          await copyTable(board)
          toast.success("Kopierat, klistra in i ett kalkylark.")
        }}
      >
        <CopyIcon />
        Kopiera till kalkylark
      </DropdownMenuItem>
      <DropdownMenuItem onClick={() => printList(board)}>
        <PrinterIcon />
        Skriv ut boendelistan
      </DropdownMenuItem>
    </>
  )
}

export function Toolbar({
  query,
  setQuery,
  filters,
  setFilters,
  view,
  setView,
  open,
  onAddPerson,
}: {
  query: string
  setQuery: (q: string) => void
  filters: Filters
  setFilters: (f: Filters) => void
  view: BoardView
  setView: (v: BoardView) => void
  open: (dialog: DialogName) => void
  onAddPerson: () => void
}) {
  const { board, derived, personFields } = useBoard()
  // Names, like the dialog counts them (one name can be wished by many).
  const openWishes = new Set(
    board.wishes
      .filter(
        (w) =>
          w.status === "open" && w.raw && derived.peopleById.has(w.personId)
      )
      .map((w) => normalizeName(w.raw ?? "") || w.raw)
  ).size
  const faces = board.people.filter(
    (p) => !p.kthid && p.kthidCandidates.length > 0 && p.kthidStatus !== "none"
  ).length
  const active =
    filters.years.size +
    filters.fields.size +
    filters.tags.size +
    (filters.wishes ? 1 : 0)
  const biggest = Math.max(2, ...board.houses.map((h) => h.beds + h.extraBeds))
  const { hidden } = useHiddenPairs()
  const pairs = mutualGroups(derived, biggest).filter(
    (g) => !hidden.has(pairKey(g))
  ).length
  const years = yearsOf(board.people)
  const toggle = (set: Set<string>, key: string) => {
    const next = new Set(set)
    if (next.has(key)) next.delete(key)
    else next.add(key)
    return next
  }

  return (
    <div className="flex flex-wrap items-center gap-2 max-sm:gap-1.5">
      {/* Phones: the search and the filter share a row. */}
      <div className="relative flex min-w-0 flex-1 basis-[calc(100%-3rem)] items-center sm:w-52 sm:flex-none sm:basis-auto min-[90rem]:w-60">
        <MagnifyingGlassIcon className="pointer-events-none absolute left-2.5 size-4 text-muted-foreground" />
        <Input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Sök person eller boende"
          aria-label="Sök"
          className="h-8 bg-white pr-8 pl-8"
        />
        {query && (
          <button
            type="button"
            aria-label="Rensa sökningen"
            onClick={() => setQuery("")}
            className="absolute right-1.5 grid size-6 place-items-center text-muted-foreground hover:text-foreground"
          >
            <XIcon className="size-3.5" />
          </button>
        )}
      </div>

      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <Button
              variant={active ? "default" : "outline"}
              aria-label="Filter"
            >
              <FunnelIcon />
              <span className="hidden sm:inline">Filter</span>
              {active > 0 && (
                <span className="tabular-nums opacity-70">{active}</span>
              )}
            </Button>
          }
        />
        <DropdownMenuContent align="start" className="w-56">
          <DropdownMenuGroup>
            <DropdownMenuLabel>Årskurs</DropdownMenuLabel>
            {years.map(([year, count]) => (
              <DropdownMenuCheckboxItem
                key={year}
                checked={filters.years.has(year)}
                onCheckedChange={() =>
                  setFilters({ ...filters, years: toggle(filters.years, year) })
                }
              >
                {year}
                <span className="ml-auto text-muted-foreground tabular-nums">
                  {count}
                </span>
              </DropdownMenuCheckboxItem>
            ))}
          </DropdownMenuGroup>
          {derived.tags.length > 0 && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuGroup>
                <DropdownMenuLabel>Taggar</DropdownMenuLabel>
                {derived.tags.map(([tag, count]) => (
                  <DropdownMenuCheckboxItem
                    key={tag}
                    checked={filters.tags.has(tag)}
                    onCheckedChange={() =>
                      setFilters({
                        ...filters,
                        tags: toggle(filters.tags, tag),
                      })
                    }
                  >
                    <TagChip tag={tag} />
                    <span className="ml-auto text-muted-foreground tabular-nums">
                      {count}
                    </span>
                  </DropdownMenuCheckboxItem>
                ))}
              </DropdownMenuGroup>
            </>
          )}
          <DropdownMenuSeparator />
          <DropdownMenuGroup>
            <DropdownMenuLabel>Önskemål</DropdownMenuLabel>
            <DropdownMenuRadioGroup
              value={filters.wishes ?? "all"}
              onValueChange={(v) =>
                setFilters({
                  ...filters,
                  wishes: v === "all" ? null : (v as WishFilter),
                })
              }
            >
              <DropdownMenuRadioItem value="all">Alla</DropdownMenuRadioItem>
              {Object.entries(WISH_FILTERS).map(([key, label]) => (
                <DropdownMenuRadioItem key={key} value={key}>
                  {label}
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
          </DropdownMenuGroup>
          {personFields.some(
            (f) => f.kind === "bool" || f.kind === "choice"
          ) && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuGroup>
                <DropdownMenuLabel>Fält</DropdownMenuLabel>
                {personFields.flatMap((f) =>
                  f.kind === "bool"
                    ? [
                        <DropdownMenuCheckboxItem
                          key={f.id}
                          checked={filters.fields.has(String(f.id))}
                          onCheckedChange={() =>
                            setFilters({
                              ...filters,
                              fields: toggle(filters.fields, String(f.id)),
                            })
                          }
                        >
                          {fieldLabel(f.name)}
                        </DropdownMenuCheckboxItem>,
                      ]
                    : f.kind === "choice"
                      ? f.options.map((option) => (
                          <DropdownMenuCheckboxItem
                            key={`${f.id}=${option}`}
                            checked={filters.fields.has(`${f.id}=${option}`)}
                            onCheckedChange={() =>
                              setFilters({
                                ...filters,
                                fields: toggle(
                                  filters.fields,
                                  `${f.id}=${option}`
                                ),
                              })
                            }
                          >
                            {fieldLabel(f.name)}: {option}
                          </DropdownMenuCheckboxItem>
                        ))
                      : []
                )}
              </DropdownMenuGroup>
            </>
          )}
          {active > 0 && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={() => setFilters(NO_FILTERS)}>
                <XIcon />
                Rensa filter
              </DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>

      {openWishes > 0 && (
        <ToolChip
          label="Namn att koppla"
          icon={<QuestionIcon />}
          count={openWishes}
          onClick={() => open("wishes")}
        />
      )}
      {pairs > 0 && (
        <ToolChip
          label="Para ihop"
          icon={<LinkSimpleIcon />}
          count={pairs}
          tone="green"
          onClick={() => open("pairs")}
        />
      )}
      {faces > 0 && (
        <ToolChip
          label="Ansikten"
          icon={<UserCircleIcon />}
          count={faces}
          tone="blue"
          onClick={() => open("faces")}
        />
      )}

      <div className="ml-auto flex items-center gap-2">
        <fieldset className="flex border border-input bg-white">
          <legend className="sr-only">Vy</legend>
          <button
            type="button"
            onClick={() => setView("street")}
            aria-pressed={view === "street"}
            aria-label="Hus"
            className={cn(
              "flex h-[30px] items-center gap-1.5 px-2.5 text-xs font-medium max-sm:px-2",
              view === "street" && "bg-(--piste-black) text-white"
            )}
          >
            <BuildingsIcon className="size-4" />
            <span className="hidden sm:inline">Hus</span>
          </button>
          <button
            type="button"
            onClick={() => setView("map")}
            aria-pressed={view === "map"}
            aria-label="Karta"
            className={cn(
              "flex h-[30px] items-center gap-1.5 px-2.5 text-xs font-medium max-sm:px-2",
              view === "map" && "bg-(--piste-black) text-white"
            )}
          >
            <MapTrifoldIcon className="size-4" />
            <span className="hidden sm:inline">Karta</span>
          </button>
          <button
            type="button"
            onClick={() => setView("list")}
            aria-pressed={view === "list"}
            aria-label="Lista"
            className={cn(
              "flex h-[30px] items-center gap-1.5 px-2.5 text-xs font-medium max-sm:px-2",
              view === "list" && "bg-(--piste-black) text-white"
            )}
          >
            <ListIcon className="size-4" />
            <span className="hidden sm:inline">Lista</span>
          </button>
        </fieldset>
        {/* On phones these live in the ⋯ menu. */}
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <Button
                variant="outline"
                aria-label="Lägg till"
                className="hidden sm:inline-flex"
              >
                <PlusIcon />
                <span className="hidden 2xl:inline">Lägg till</span>
              </Button>
            }
          />
          <DropdownMenuContent align="end" className="w-44">
            <DropdownMenuItem onClick={onAddPerson}>
              <UserPlusIcon />
              Person
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => open("add-house")}>
              <HouseLineIcon />
              Boende
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
        <Button
          variant="outline"
          aria-label="Importera"
          className="hidden sm:inline-flex"
          onClick={() => open("import")}
        >
          <UploadSimpleIcon />
          <span className="hidden min-[90rem]:inline">Importera</span>
        </Button>
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <Button
                variant="outline"
                aria-label="Exportera"
                className="hidden sm:inline-flex"
              >
                <DownloadSimpleIcon />
                <span className="hidden min-[90rem]:inline">Exportera</span>
              </Button>
            }
          />
          <DropdownMenuContent align="end" className="w-52">
            <ExportItems />
          </DropdownMenuContent>
        </DropdownMenu>
        <Button
          variant="outline"
          aria-label="Fält"
          className="hidden sm:inline-flex"
          onClick={() => open("fields")}
        >
          <SlidersHorizontalIcon />
          <span className="hidden 2xl:inline">Fält</span>
        </Button>
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <Button variant="outline" size="icon" aria-label="Mer">
                <DotsThreeIcon weight="bold" />
              </Button>
            }
          />
          <DropdownMenuContent align="end" className="w-60">
            <DropdownMenuGroup className="sm:hidden">
              <DropdownMenuItem onClick={onAddPerson}>
                <UserPlusIcon />
                Lägg till person
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => open("add-house")}>
                <HouseLineIcon />
                Lägg till boende
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => open("import")}>
                <UploadSimpleIcon />
                Importera
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => open("fields")}>
                <SlidersHorizontalIcon />
                Fält
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <ExportItems />
              <DropdownMenuSeparator />
            </DropdownMenuGroup>
            <DropdownMenuItem onClick={() => open("history")}>
              <ClockCounterClockwiseIcon />
              Historik
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => open("wishes")}>
              <QuestionIcon />
              Önskemål
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => open("faces")}>
              <UserCircleIcon />
              Ansikten
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => open("sheet")}>
              <TableIcon />
              Synka kalkylark
            </DropdownMenuItem>
            <DropdownMenuItem
              onClick={async () => {
                const { count } = await refreshSkistar({ data: {} })
                toast(`Hämtar ${count} boenden från SkiStar…`)
              }}
            >
              <FadersHorizontalIcon />
              Hämta från SkiStar igen
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={() => open("reset-placements")}>
              <ArrowCounterClockwiseIcon />
              Nollställ placeringar
            </DropdownMenuItem>
            <DropdownMenuItem
              variant="destructive"
              onClick={() => open("reset-all")}
            >
              <TrashIcon />
              Radera allt
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </div>
  )
}
