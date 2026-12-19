import {
  ArrowClockwiseIcon,
  ArrowDownIcon,
  ArrowSquareOutIcon,
  FilePdfIcon,
  MapPinIcon,
  PhoneIcon,
  PlusIcon,
  TrashIcon,
  UploadSimpleIcon,
  XIcon,
} from "@phosphor-icons/react"
import { useEffect, useRef, useState } from "react"
import { toast } from "sonner"
import { deleteHouse, refreshSkistar, saveHouse } from "@/lib/housing/functions"
import { errorText, patience } from "@/lib/housing/net"
import {
  type FieldValue,
  type House,
  SKISTAR_FEATURES,
} from "@/lib/housing/types"
import type { UploadResult } from "@/routes/api/boende/documents"
import { Button } from "../ui/button"
import { Popover, PopoverContent, PopoverTrigger } from "../ui/popover"
import { Sheet, SheetContent, SheetTitle } from "../ui/sheet"
import { run, saved } from "./attempt"
import { Confirm, FieldInput, PersonPicker, SavingInput, Section } from "./bits"
import { useBoard } from "./context"
import { sizeOf } from "./facade"
import { Face } from "./face"
import { mapLink, SEE_THROUGH, skistarImage } from "./look"
import { Watchers, WishBadge, YearChip } from "./person-card"
import { RatingBadge, ReviewsSection } from "./reviews"

/* One house: SkiStar's photos and facts, who lives there, and its details. */

/** Uploads booking PDFs; each lands on its house. */
export async function uploadDocuments(
  files: File[],
  houseId?: number
): Promise<UploadResult[]> {
  const form = new FormData()
  for (const file of files) form.append("files", file)
  if (houseId) form.append("houseId", String(houseId))
  const res = await fetch("/api/boende/documents", {
    method: "POST",
    body: form,
  })
  if (!res.ok) throw new Error("Uppladdningen misslyckades.")
  return res.json()
}

const STATUS: Partial<Record<House["skistarStatus"], string>> = {
  pending: "Hämtar från SkiStar…",
  failed: "SkiStar svarade inte.",
  building:
    "SkiStar visar inte lägenheten, så bilderna och faciliteterna är husets.",
}

const DAYS = ["sön", "mån", "tis", "ons", "tors", "fre", "lör"]
const MONTHS = [
  "jan",
  "feb",
  "mars",
  "apr",
  "maj",
  "juni",
  "juli",
  "aug",
  "sep",
  "okt",
  "nov",
  "dec",
]

/** "2027-01-17 16:00" as "sön 17 jan kl. 16:00" (the same on every clock). */
export function bookingTime(value: string | null | undefined) {
  const m = value?.match(/^(\d{4})-(\d{2})-(\d{2})\s+(\d{1,2})[:.](\d{2})$/)
  if (!m) return value ?? null
  const [, y, mo, d, h, mi] = m
  const day = new Date(Date.UTC(+y, +mo - 1, +d)).getUTCDay()
  return `${DAYS[day]} ${+d} ${MONTHS[+mo - 1]} kl. ${h.padStart(2, "0")}:${mi}`
}

function LinkChip({
  href,
  icon,
  children,
}: {
  href: string
  icon: React.ReactNode
  children: React.ReactNode
}) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noreferrer"
      className="inline-flex items-center gap-1 border border-border bg-white px-2 py-1 text-[11px] font-medium text-(--piste-blue) hover:border-(--piste-blue)"
    >
      {icon}
      {children}
    </a>
  )
}

/** A label and text, for the booking's longer facts. */
function Line({
  label,
  children,
}: {
  label: string
  children: React.ReactNode
}) {
  if (children === null || children === undefined || children === "")
    return null
  return (
    <div className="grid grid-cols-[6.5rem_1fr] gap-3 py-1.5 text-xs">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="leading-relaxed">{children}</dd>
    </div>
  )
}

export function HouseSheet({
  id,
  onClose,
  onOpenPerson,
}: {
  id: number | null
  onClose: () => void
  onOpenPerson: (id: number) => void
}) {
  const ctx = useBoard()
  const house = id ? ctx.derived.housesById.get(id) : undefined
  const [last, setLast] = useState<House | undefined>(undefined)
  if (house && house !== last) setLast(house)
  const shown = house ?? last
  // Deleted by someone else while open: close it properly.
  useEffect(() => {
    if (id !== null && !house) onClose()
  }, [id, house, onClose])
  return (
    <Sheet open={!!house} onOpenChange={(open) => !open && onClose()}>
      <SheetContent
        overlayClassName={SEE_THROUGH}
        className="w-full gap-0 overflow-y-auto data-[side=right]:w-full data-[side=right]:sm:max-w-lg"
      >
        {shown && (
          <HouseBody
            house={shown}
            onClose={onClose}
            onOpenPerson={onOpenPerson}
          />
        )}
      </SheetContent>
    </Sheet>
  )
}

function Fact({ label, value }: { label: string; value: React.ReactNode }) {
  if (value === null || value === undefined || value === "") return null
  return (
    <div className="flex flex-col gap-0.5">
      <dt className="text-[11px] text-muted-foreground">{label}</dt>
      <dd className="text-sm font-semibold tabular-nums">{value}</dd>
    </div>
  )
}

function HouseBody({
  house,
  onClose,
  onOpenPerson,
}: {
  house: House
  onClose: () => void
  onOpenPerson: (id: number) => void
}) {
  const ctx = useBoard()
  const [adding, setAdding] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [plan, setPlan] = useState(false)
  const [uploading, setUploading] = useState(false)
  const fileInput = useRef<HTMLInputElement>(null)
  const info = ctx.derived.house.get(house.id)
  const sk = house.skistar
  const images = (plan ? sk?.blueprints : sk?.images) ?? []
  const save = (patch: Parameters<typeof saveHouse>[0]["data"]["patch"]) =>
    saved(saveHouse({ data: { id: house.id, patch }, signal: patience() }))
  const saveField = (fieldId: number, value: FieldValue) =>
    save({ fields: { [fieldId]: value } })
  const toNumber = (v: string) => {
    const n = Number.parseInt(v, 10)
    return Number.isFinite(n) && n >= 0 ? n : null
  }
  const features = (sk?.features ?? []).map((f) => SKISTAR_FEATURES[f])
  const showers = [
    sk?.toilets ? `${sk.toilets} wc` : null,
    sk?.showers ? `${sk.showers} dusch` : null,
  ]
    .filter(Boolean)
    .join(" · ")
  const lift = sk?.liftDistance ?? house.facts.liftDistance
  const size = sizeOf(house, ctx.houseFields)
  const map = mapLink(house)
  const f = house.facts
  // SkiStar's "Närmaste skidhyra" and meeting place; the lift is above.
  const nearby = (sk?.facts ?? [])
    .filter((x) => !/backe|lift/i.test(x.label))
    .map((x) => ({
      label: x.label
        .replace(/^Närmaste\s+/i, "")
        .replace(/^./, (c) => c.toUpperCase()),
      text: x.text,
    }))
  const hasStay = Boolean(
    f.checkIn || f.checkOut || f.keys || f.keyReturn || f.cleaning || f.phone
  )

  const upload = async (files: File[]) => {
    if (!files.length) return
    setUploading(true)
    try {
      const results = await uploadDocuments(files, house.id)
      const failed = results.filter((r) => r.error)
      if (failed.length)
        toast.error(failed.map((r) => `${r.filename}: ${r.error}`).join("\n"))
      else
        toast.success(
          files.length === 1 ? "Uppladdad." : `${files.length} uppladdade.`
        )
    } catch (error) {
      toast.error(errorText(error, "Det gick inte."))
    } finally {
      setUploading(false)
    }
  }

  return (
    <div className="flex flex-col">
      {images.length > 0 ? (
        <div className="relative">
          <div className="flex snap-x snap-mandatory overflow-x-auto bg-muted [scrollbar-width:thin]">
            {images.map((img) => (
              <a
                key={img}
                href={skistarImage(img, 28)}
                target="_blank"
                rel="noreferrer"
                className="w-full shrink-0 snap-start"
              >
                <img
                  src={skistarImage(img, 24)}
                  alt=""
                  loading="lazy"
                  className={
                    plan
                      ? "h-64 w-full bg-white object-contain"
                      : "h-64 w-full object-cover"
                  }
                />
              </a>
            ))}
          </div>
          <span className="absolute bottom-2 left-2 bg-(--piste-black)/80 px-1.5 text-[11px] leading-5 font-medium text-white tabular-nums">
            {images.length} {plan ? "ritningar" : "bilder"} · scrolla
          </span>
          {(sk?.blueprints.length ?? 0) > 0 && (
            <Button
              size="sm"
              variant="secondary"
              className="absolute right-2 bottom-2"
              onClick={() => setPlan(!plan)}
            >
              {plan ? "Bilder" : "Planritning"}
            </Button>
          )}
        </div>
      ) : (
        <div className="housing-sky grid h-28 place-items-center text-xs text-muted-foreground">
          {STATUS[house.skistarStatus] ?? "Inga bilder"}
        </div>
      )}

      <div className="flex flex-col gap-6 p-5">
        <header className="flex flex-col gap-1.5 pr-8">
          <div className="flex items-baseline gap-2">
            <SheetTitle className="trail-sign font-extrabold text-2xl leading-none">
              {house.name}
            </SheetTitle>
            <span className="text-xs text-muted-foreground">{house.code}</span>
            <RatingBadge info={info} className="self-center" />
            <Watchers viewers={ctx.others.focus.get(`house:${house.id}`)} />
          </div>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
            {house.building && <span>{house.building}</span>}
            {house.address && <span>{house.address}</span>}
          </div>
          <div className="flex flex-wrap gap-1.5 pt-1">
            {house.url && (
              <LinkChip
                href={house.url}
                icon={<ArrowSquareOutIcon className="size-3.5" />}
              >
                {house.skistarStatus === "ok" ? "SkiStar" : "Husets sida"}
              </LinkChip>
            )}
            {map && (
              <LinkChip href={map} icon={<MapPinIcon className="size-3.5" />}>
                Karta
              </LinkChip>
            )}
            {house.documents
              .filter((d) => /\.pdf$/i.test(d.filename))
              .map((d) => (
                <LinkChip
                  key={d.id}
                  href={`/api/boende/documents/${d.id}`}
                  icon={<FilePdfIcon className="size-3.5 text-(--piste-red)" />}
                >
                  Bokning
                </LinkChip>
              ))}
          </div>
          {house.skistarStatus !== "ok" &&
            STATUS[house.skistarStatus] &&
            images.length > 0 && (
              <p className="text-[11px] text-muted-foreground">
                {STATUS[house.skistarStatus]}
              </p>
            )}
        </header>

        <dl className="grid grid-cols-3 gap-x-4 gap-y-3">
          <Fact
            label="Platser"
            value={`${house.beds}${house.extraBeds ? ` + ${house.extraBeds} extra` : ""}`}
          />
          <Fact label="Storlek" value={size ? `${size} m²` : null} />
          <Fact label="Sovrum" value={sk?.bedrooms ?? house.facts.bedrooms} />
          <Fact label="Badrum" value={showers} />
          <Fact label="Till liften" value={lift ? `${lift} m` : null} />
          <Fact
            label="Enligt bokningen"
            value={
              house.facts.capacity ? `${house.facts.capacity} pers.` : null
            }
          />
          {nearby.map((f) => (
            <Fact key={f.label} label={f.label} value={f.text} />
          ))}
        </dl>
        {features.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5">
            {house.skistarStatus !== "ok" && (
              <span className="text-[11px] text-muted-foreground">
                I huset:
              </span>
            )}
            {features.map((f) => (
              <span
                key={f}
                className="well px-2 py-0.5 text-[11px] font-medium"
              >
                {f}
              </span>
            ))}
          </div>
        )}

        <ReviewsSection house={house} />

        <Section
          title={`Bor här · ${info?.people.length ?? 0}/${house.beds + house.extraBeds}`}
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
                  people={ctx.derived.unplaced}
                  onPick={(p) => {
                    setAdding(false)
                    ctx.move([p.id], house.id)
                  }}
                />
              </PopoverContent>
            </Popover>
          }
        >
          {info?.people.length ? (
            <ul className="flex flex-col divide-y divide-border">
              {info.people.map((p) => (
                <li key={p.id} className="flex items-center gap-2.5 py-1.5">
                  <button
                    type="button"
                    onClick={() => onOpenPerson(p.id)}
                    className="flex min-w-0 flex-1 items-center gap-2.5 text-left hover:underline"
                  >
                    <Face person={p} size={30} />
                    <span className="truncate text-xs font-semibold">
                      {p.name}
                    </span>
                  </button>
                  <YearChip year={p.year} />
                  <WishBadge info={ctx.derived.person.get(p.id)} placed />
                  <Button
                    size="icon-xs"
                    variant="ghost"
                    aria-label={`Ta ut ${p.name}`}
                    title="Ta ut"
                    onClick={() => ctx.move([p.id], null)}
                  >
                    <ArrowDownIcon />
                  </Button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-xs text-muted-foreground">Ingen än.</p>
          )}
        </Section>

        {hasStay && (
          <Section title="Ankomst och avresa">
            <dl className="flex flex-col divide-y divide-border">
              <Line label="Incheckning">{bookingTime(f.checkIn)}</Line>
              <Line label="Nycklar">{f.keys}</Line>
              <Line label="Sen ankomst">{f.arrival}</Line>
              <Line label="Utcheckning">{bookingTime(f.checkOut)}</Line>
              <Line label="Lämna nycklar">
                {f.keyReturn}
                {f.returnMapUrl && (
                  <>
                    {" "}
                    <a
                      href={f.returnMapUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-0.5 font-medium text-(--piste-blue) hover:underline"
                    >
                      <MapPinIcon className="size-3" />
                      Karta
                    </a>
                  </>
                )}
              </Line>
              <Line label="Städning">{f.cleaning}</Line>
              <Line label="Parkering">{f.parking}</Line>
              <Line label="Telefon">
                {f.phone && (
                  <a
                    href={`tel:${f.phone.replace(/\s/g, "")}`}
                    className="inline-flex items-center gap-1 font-medium text-(--piste-blue) hover:underline"
                  >
                    <PhoneIcon className="size-3" />
                    {f.phone}
                  </a>
                )}
              </Line>
              <Line label="Före avresa">
                {f.checkoutTasks?.length ? (
                  <ul className="list-disc pl-4">
                    {f.checkoutTasks.map((t) => (
                      <li key={t}>{t}</li>
                    ))}
                  </ul>
                ) : null}
              </Line>
              <Line label="Under vistelsen">
                <span className="text-muted-foreground">{f.stay}</span>
              </Line>
            </dl>
          </Section>
        )}

        {(house.details || sk?.description) && (
          <Section title="Om boendet">
            {house.details && (
              <p className="text-xs leading-relaxed whitespace-pre-line">
                {house.details}
              </p>
            )}
            {sk?.description && (
              <p className="text-xs leading-relaxed text-muted-foreground">
                {sk.building && (
                  <b className="font-semibold text-foreground">
                    {sk.building}:{" "}
                  </b>
                )}
                {sk.description}
              </p>
            )}
          </Section>
        )}

        {(f.info?.length ?? 0) > 0 && (
          <Section title="Från boendelistan">
            <dl className="flex flex-col divide-y divide-border">
              {f.info?.map((line) => (
                <Line key={`${line.label}:${line.text}`} label={line.label}>
                  <span className="whitespace-pre-line">{line.text}</span>
                </Line>
              ))}
            </dl>
          </Section>
        )}

        <Section
          title="Dokument"
          aside={
            <>
              <input
                ref={fileInput}
                type="file"
                accept="application/pdf"
                multiple
                hidden
                onChange={(e) => {
                  void upload([...(e.target.files ?? [])])
                  e.target.value = ""
                }}
              />
              <Button
                size="xs"
                variant="ghost"
                disabled={uploading}
                onClick={() => fileInput.current?.click()}
              >
                <UploadSimpleIcon />
                Ladda upp
              </Button>
            </>
          }
        >
          {house.documents.length ? (
            <ul className="flex flex-col gap-1">
              {house.documents.map((d) => (
                <li key={d.id} className="flex items-center gap-2">
                  <a
                    href={`/api/boende/documents/${d.id}`}
                    target="_blank"
                    rel="noreferrer"
                    className="flex min-w-0 flex-1 items-center gap-2 text-xs font-medium hover:underline"
                  >
                    <FilePdfIcon className="size-4 shrink-0 text-(--piste-red)" />
                    <span className="truncate">{d.filename}</span>
                  </a>
                  <Button
                    size="icon-xs"
                    variant="ghost"
                    aria-label={`Ta bort ${d.filename}`}
                    onClick={async () => {
                      const res = await fetch(`/api/boende/documents/${d.id}`, {
                        method: "DELETE",
                      })
                      if (!res.ok) toast.error("Kunde inte ta bort.")
                    }}
                  >
                    <XIcon />
                  </Button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-xs text-muted-foreground">Inga dokument.</p>
          )}
        </Section>

        <Section title="Uppgifter">
          <div className="grid grid-cols-[minmax(0,9rem)_1fr] items-center gap-3">
            <label
              htmlFor="house-name"
              className="text-xs text-muted-foreground"
            >
              Namn
            </label>
            <SavingInput
              id="house-name"
              value={house.name}
              onSave={(name) => name.trim() && save({ name })}
            />
            <label
              htmlFor="house-code"
              className="text-xs text-muted-foreground"
            >
              SkiStar-nummer
            </label>
            <SavingInput
              id="house-code"
              value={house.code ?? ""}
              onSave={(code) => save({ code: code.trim() || null })}
            />
            <label
              htmlFor="house-building"
              className="text-xs text-muted-foreground"
            >
              Byggnad
            </label>
            <SavingInput
              id="house-building"
              value={house.building ?? ""}
              onSave={(building) => save({ building: building.trim() || null })}
            />
            <label
              htmlFor="house-beds"
              className="text-xs text-muted-foreground"
            >
              Bäddar + extra
            </label>
            <div className="flex gap-2">
              <SavingInput
                id="house-beds"
                type="number"
                aria-label="Bäddar"
                value={String(house.beds)}
                onSave={(v) => {
                  const beds = toNumber(v)
                  return beds === null ? undefined : save({ beds })
                }}
              />
              <SavingInput
                type="number"
                aria-label="Extrabäddar"
                value={String(house.extraBeds)}
                onSave={(v) => {
                  const extraBeds = toNumber(v)
                  return extraBeds === null ? undefined : save({ extraBeds })
                }}
              />
            </div>
            <label
              htmlFor="house-url"
              className="text-xs text-muted-foreground"
            >
              SkiStar-länk
            </label>
            <SavingInput
              id="house-url"
              value={house.url ?? ""}
              onSave={(url) => save({ url: url.trim() || null })}
            />
            <label
              htmlFor="house-address"
              className="text-xs text-muted-foreground"
            >
              Adress
            </label>
            <SavingInput
              id="house-address"
              value={house.address ?? ""}
              onSave={(address) => save({ address: address.trim() || null })}
            />
          </div>
          {ctx.houseFields.map((f) => (
            <FieldInput
              key={f.id}
              field={f}
              value={house.fields[f.id]}
              onSave={(v) => saveField(f.id, v)}
            />
          ))}
          <SavingInput
            multiline
            aria-label="Anteckningar"
            placeholder="Anteckningar"
            value={house.notes}
            onSave={(notes) => save({ notes })}
          />
        </Section>

        <footer className="flex items-center justify-between gap-2 border-t border-border pt-4">
          <Button
            size="sm"
            variant="outline"
            disabled={!house.url}
            onClick={async () => {
              await run(refreshSkistar({ data: { ids: [house.id] } }))
              toast("Hämtar från SkiStar…")
            }}
          >
            <ArrowClockwiseIcon />
            Hämta från SkiStar
          </Button>
          <Button
            size="sm"
            variant="destructive"
            onClick={() => setDeleting(true)}
          >
            <TrashIcon />
            Ta bort
          </Button>
        </footer>
      </div>
      <Confirm
        open={deleting}
        onOpenChange={setDeleting}
        title={`Ta bort ${house.name}?`}
        description="De som bor här blir oplacerade."
        action="Ta bort"
        onConfirm={async () => {
          try {
            await deleteHouse({ data: { id: house.id } })
            onClose()
          } catch (error) {
            toast.error(errorText(error, "Det gick inte."))
          }
        }}
      />
    </div>
  )
}
