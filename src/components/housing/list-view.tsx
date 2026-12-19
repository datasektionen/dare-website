import {
  FilePdfIcon,
  MapPinIcon,
  SortDescendingIcon,
  TrashIcon,
} from "@phosphor-icons/react"
import { useState } from "react"
import { toast } from "sonner"
import { together } from "@/lib/housing/board"
import { deletePeople } from "@/lib/housing/functions"
import { errorText } from "@/lib/housing/net"
import { cn } from "@/lib/utils"
import { Button } from "../ui/button"
import { Checkbox } from "../ui/checkbox"
import { Tabs, TabsList, TabsTrigger } from "../ui/tabs"
import { Confirm } from "./bits"
import { fieldLabel, fieldText, useBoard } from "./context"
import { factsLine } from "./facade"
import { Face } from "./face"
import { mapLink } from "./look"
import { TagChip, WishBadge, YearChip } from "./person-card"
import { firstName } from "./presence"
import { RatingBadge } from "./reviews"

/*
 * Lista: everyone and every house as plain rows, for checking and fixing the
 * data from the sheets. Click a row to edit it.
 */

/** On phones the name column stays put while the rest scrolls sideways. */
const STICKY = "max-sm:sticky max-sm:left-0 max-sm:z-[1]"

export function ListView() {
  const ctx = useBoard()
  const [tab, setTab] = useState<"people" | "houses">("people")
  const [checked, setChecked] = useState<Set<number>>(new Set())
  const [deleting, setDeleting] = useState(false)
  const people = ctx.board.people
    .filter((p) => ctx.visible(p.id))
    .sort((a, b) => a.name.localeCompare(b.name, "sv"))
  const [byRating, setByRating] = useState(false)
  const ratingOf = (id: number) => ctx.derived.house.get(id)?.rating ?? 0
  const houses = ctx.board.houses
    .filter((h) => !ctx.filtering || ctx.visibleHouse(h))
    .sort(
      (a, b) =>
        (byRating ? ratingOf(b.id) - ratingOf(a.id) : 0) ||
        a.name.localeCompare(b.name, "sv", { numeric: true })
    )
  const toggle = (id: number) => {
    const next = new Set(checked)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    setChecked(next)
  }
  const shownFields = ctx.personFields.slice(0, 4)

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 bg-white p-3 max-sm:min-h-[28rem] squat:min-h-[85dvh] shadow-[0_1px_0_rgb(19_33_58/4%),0_8px_24px_-16px_rgb(19_33_58/25%)] md:p-4">
      <div className="flex items-center justify-between gap-2">
        <Tabs value={tab} onValueChange={(v) => setTab(v as typeof tab)}>
          <TabsList>
            <TabsTrigger value="people">Personer · {people.length}</TabsTrigger>
            <TabsTrigger value="houses">Boenden · {houses.length}</TabsTrigger>
          </TabsList>
        </Tabs>
        {tab === "people" && checked.size > 0 && (
          <Button
            size="sm"
            variant="destructive"
            onClick={() => setDeleting(true)}
          >
            <TrashIcon />
            Ta bort {checked.size}
          </Button>
        )}
      </div>

      <div className="min-h-0 flex-1 overflow-auto">
        {tab === "people" ? (
          <table className="w-full min-w-[56rem] text-left text-xs">
            <thead className="text-[11px] text-muted-foreground">
              <tr className="border-b border-border">
                <th className="w-8 py-2 pr-2">
                  <Checkbox
                    aria-label="Välj alla"
                    checked={
                      people.length > 0 &&
                      people.every((p) => checked.has(p.id))
                    }
                    onCheckedChange={(on) =>
                      setChecked(new Set(on ? people.map((p) => p.id) : []))
                    }
                  />
                </th>
                <th className={cn("py-2 pr-3 font-medium", STICKY, "bg-white")}>
                  Namn
                </th>
                <th className="py-2 pr-3 font-medium">Årskurs</th>
                <th className="py-2 pr-3 font-medium">Boende</th>
                <th className="py-2 pr-3 font-medium">Önskemål</th>
                <th className="py-2 pr-3 font-medium">Taggar</th>
                <th className="py-2 pr-3 font-medium">Bor ihop med</th>
                {shownFields.map((f) => (
                  <th key={f.id} className="py-2 pr-3 font-medium">
                    {fieldLabel(f.name)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {people.map((p) => {
                const house = p.houseId
                  ? ctx.derived.housesById.get(p.houseId)
                  : undefined
                return (
                  <tr
                    key={p.id}
                    className={cn(
                      "cursor-pointer border-b border-border/70 bg-white hover:bg-accent/60",
                      checked.has(p.id) && "bg-[#f3f8ff]"
                    )}
                    onClick={() => ctx.openPerson(p.id)}
                  >
                    {/* biome-ignore lint/a11y/useKeyWithClickEvents: only stops row clicks around the checkbox */}
                    <td
                      className="py-1.5 pr-2"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <Checkbox
                        aria-label={`Välj ${p.name}`}
                        checked={checked.has(p.id)}
                        onCheckedChange={() => toggle(p.id)}
                      />
                    </td>
                    <td className={cn("py-1.5 pr-3", STICKY, "bg-inherit")}>
                      <button
                        type="button"
                        className="flex items-center gap-2 text-left outline-none focus-visible:underline"
                        onClick={(e) => {
                          e.stopPropagation()
                          ctx.openPerson(p.id)
                        }}
                      >
                        <Face person={p} size={24} />
                        <span className="min-w-0">
                          <span className="block font-semibold">{p.name}</span>
                          <span className="block max-w-40 truncate text-[11px] text-muted-foreground sm:hidden">
                            {house?.name ?? "Oplacerad"}
                          </span>
                        </span>
                      </button>
                    </td>
                    <td className="py-1.5 pr-3">
                      <YearChip year={p.year} />
                    </td>
                    <td className="py-1.5 pr-3">
                      {house ? (
                        house.name
                      ) : (
                        <span className="text-muted-foreground">Oplacerad</span>
                      )}
                    </td>
                    <td className="py-1.5 pr-3">
                      <WishBadge
                        info={ctx.derived.person.get(p.id)}
                        placed={!!house}
                      />
                    </td>
                    <td className="py-1.5 pr-3">
                      <span className="flex flex-wrap gap-1">
                        {p.tags.map((tag) => (
                          <TagChip key={tag} tag={tag} />
                        ))}
                      </span>
                    </td>
                    <td className="py-1.5 pr-3 text-muted-foreground">
                      {together(p.id, ctx.derived)
                        .filter((id) => id !== p.id)
                        .map((id) =>
                          firstName(ctx.derived.peopleById.get(id)?.name ?? "")
                        )
                        .join(", ")}
                    </td>
                    {shownFields.map((f) => (
                      <td
                        key={f.id}
                        className="py-1.5 pr-3 text-muted-foreground"
                      >
                        {fieldText(f, p.fields[f.id])}
                      </td>
                    ))}
                  </tr>
                )
              })}
            </tbody>
          </table>
        ) : (
          <table className="w-full min-w-[68rem] text-left text-xs">
            <thead className="text-[11px] text-muted-foreground">
              <tr className="border-b border-border">
                <th className={cn("py-2 pr-3 font-medium", STICKY, "bg-white")}>
                  Boende
                </th>
                <th className="py-2 pr-3 font-medium">Kod</th>
                <th className="py-2 pr-3 font-medium">Fakta</th>
                <th className="py-2 pr-3 font-medium">Bor där</th>
                <th className="py-2 pr-3 font-medium">
                  <button
                    type="button"
                    aria-pressed={byRating}
                    onClick={() => setByRating(!byRating)}
                    className={cn(
                      "inline-flex items-center gap-1 hover:text-foreground",
                      byRating && "text-foreground"
                    )}
                  >
                    Betyg
                    <SortDescendingIcon className="size-3" />
                  </button>
                </th>
                <th className="py-2 pr-3 font-medium">SkiStar</th>
                <th className="py-2 pr-3 font-medium">Bokning</th>
                <th className="py-2 pr-3 font-medium">Adress</th>
              </tr>
            </thead>
            <tbody>
              {houses.map((h) => {
                const info = ctx.derived.house.get(h.id)
                return (
                  <tr
                    key={h.id}
                    className="cursor-pointer border-b border-border/70 bg-white hover:bg-accent/60"
                    onClick={() => ctx.openHouse(h.id)}
                  >
                    <td
                      className={cn(
                        "py-2 pr-3 font-semibold",
                        STICKY,
                        "bg-inherit"
                      )}
                    >
                      <button
                        type="button"
                        className="text-left outline-none focus-visible:underline"
                        onClick={(e) => {
                          e.stopPropagation()
                          ctx.openHouse(h.id)
                        }}
                      >
                        {h.name}
                        <span className="block text-[11px] font-normal text-muted-foreground tabular-nums sm:hidden">
                          {info?.people.length ?? 0}/{h.beds + h.extraBeds}{" "}
                          platser
                        </span>
                      </button>
                    </td>
                    <td className="py-2 pr-3 text-muted-foreground">
                      {h.code}
                    </td>
                    <td className="py-2 pr-3 text-muted-foreground">
                      {factsLine(h, ctx.houseFields)}
                    </td>
                    <td className="py-2 pr-3">
                      <span className="flex items-center gap-2">
                        <span
                          className={cn(
                            "tabular-nums",
                            info?.over
                              ? "font-semibold text-(--piste-red)"
                              : undefined
                          )}
                        >
                          {info?.people.length ?? 0}/{h.beds + h.extraBeds}
                        </span>
                        <span className="flex -space-x-1">
                          {info?.people.slice(0, 8).map((p) => (
                            <Face
                              key={p.id}
                              person={p}
                              size={20}
                              className="ring-2 ring-white"
                            />
                          ))}
                        </span>
                      </span>
                    </td>
                    <td className="py-2 pr-3">
                      <span className="flex items-center gap-1.5">
                        <RatingBadge info={info} count />
                        {info?.reviews.find((r) => r.text) && (
                          <span
                            className="max-w-48 truncate text-muted-foreground"
                            title={info.reviews.find((r) => r.text)?.text}
                          >
                            {info.reviews.find((r) => r.text)?.text}
                          </span>
                        )}
                      </span>
                    </td>
                    <td
                      className={cn(
                        "py-2 pr-3",
                        h.skistarStatus === "ok"
                          ? "text-muted-foreground"
                          : "text-(--piste-red)"
                      )}
                    >
                      {
                        {
                          ok: "Lägenheten",
                          building: "Bara huset",
                          pending: "Hämtar…",
                          failed: "Misslyckades",
                          none: "Ingen länk",
                        }[h.skistarStatus]
                      }
                    </td>
                    <td className="py-2 pr-3">
                      {h.documents.length ? (
                        <a
                          href={`/api/boende/documents/${h.documents[0].id}`}
                          target="_blank"
                          rel="noreferrer"
                          onClick={(e) => e.stopPropagation()}
                          className="inline-flex items-center gap-1 font-medium text-(--piste-blue) hover:underline"
                        >
                          <FilePdfIcon className="size-3.5 text-(--piste-red)" />
                          PDF
                          {h.facts.checkIn && (
                            <span className="font-normal text-muted-foreground">
                              · in {h.facts.checkIn.slice(5, 10)}
                            </span>
                          )}
                        </a>
                      ) : (
                        <span className="text-muted-foreground">Saknas</span>
                      )}
                    </td>
                    <td className="py-2 pr-3 text-muted-foreground">
                      {(() => {
                        const map = mapLink(h)
                        if (!map) return h.address || "Saknas"
                        return (
                          <a
                            href={map}
                            target="_blank"
                            rel="noreferrer"
                            onClick={(e) => e.stopPropagation()}
                            className="inline-flex items-center gap-1 hover:text-(--piste-blue) hover:underline"
                          >
                            <MapPinIcon className="size-3.5" />
                            {h.address || "Karta"}
                          </a>
                        )
                      })()}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        )}
      </div>
      <Confirm
        open={deleting}
        onOpenChange={setDeleting}
        title={`Ta bort ${checked.size} personer?`}
        description="De och deras önskemål försvinner."
        action="Ta bort"
        onConfirm={async () => {
          try {
            await deletePeople({ data: { ids: [...checked] } })
            setChecked(new Set())
          } catch (error) {
            toast.error(errorText(error, "Det gick inte."))
          }
        }}
      />
    </div>
  )
}
