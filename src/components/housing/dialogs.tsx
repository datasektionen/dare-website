import { ArrowCounterClockwiseIcon } from "@phosphor-icons/react"
import { useQuery } from "@tanstack/react-query"
import { useState } from "react"
import { toast } from "sonner"
import { resetBoard, saveHouse, savePerson } from "@/lib/housing/functions"
import { errorText } from "@/lib/housing/net"
import { historyQuery } from "@/lib/housing/queries"
import { parseBeds } from "@/lib/housing/table"
import { Button } from "../ui/button"
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "../ui/dialog"
import { Input } from "../ui/input"
import { Sheet, SheetContent, SheetTitle } from "../ui/sheet"
import { Confirm } from "./bits"
import { FieldsDialog } from "./fields-dialog"
import { ImportDialog } from "./import-dialog"
import { SEE_THROUGH } from "./look"
import { FacesDialog, PairsDialog, WishesDialog } from "./review-dialogs"
import { SheetDialog } from "./sheet-dialog"

export type DialogName =
  | "import"
  | "fields"
  | "wishes"
  | "pairs"
  | "faces"
  | "history"
  | "add-person"
  | "add-house"
  | "sheet"
  | "reset-placements"
  | "reset-all"

const time = new Intl.DateTimeFormat("sv-SE", {
  weekday: "short",
  hour: "2-digit",
  minute: "2-digit",
})

function History({
  open,
  onOpenChange,
  onUndo,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  onUndo: (id: number) => void
}) {
  const { data } = useQuery({ ...historyQuery, enabled: open })
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        overlayClassName={SEE_THROUGH}
        className="w-full gap-0 overflow-y-auto data-[side=right]:w-full data-[side=right]:sm:max-w-md"
      >
        <div className="flex flex-col gap-4 p-5 pt-6">
          <SheetTitle className="trail-sign font-extrabold text-2xl">
            Historik
          </SheetTitle>
          {!data ? (
            <p className="text-xs text-muted-foreground">Laddar…</p>
          ) : data.length === 0 ? (
            <p className="text-xs text-muted-foreground">Inget har hänt än.</p>
          ) : (
            <ol className="flex flex-col divide-y divide-border">
              {data.map((e) => (
                <li key={e.id} className="flex items-start gap-3 py-2">
                  <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <span className="text-xs">{e.summary}</span>
                    <span className="text-[11px] text-muted-foreground">
                      {e.byName} · {time.format(new Date(e.at))}
                    </span>
                  </div>
                  {e.undoable && (
                    <Button
                      size="xs"
                      variant="ghost"
                      onClick={() => onUndo(e.id)}
                    >
                      <ArrowCounterClockwiseIcon />
                      Ångra
                    </Button>
                  )}
                </li>
              ))}
            </ol>
          )}
        </div>
      </SheetContent>
    </Sheet>
  )
}

function AddPerson({
  open,
  onOpenChange,
  onOpenPerson,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  onOpenPerson: (id: number) => void
}) {
  const [name, setName] = useState("")
  const [year, setYear] = useState("")
  const submit = async () => {
    try {
      const person = await savePerson({
        data: { patch: { name: name.trim(), year: year.trim() } },
      })
      setName("")
      setYear("")
      onOpenChange(false)
      if (person) onOpenPerson(person.id)
    } catch (error) {
      toast.error(errorText(error, "Det gick inte."))
    }
  }
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle className="trail-sign font-extrabold text-xl">
            Ny person
          </DialogTitle>
        </DialogHeader>
        <form
          className="flex flex-col gap-3"
          onSubmit={(e) => {
            e.preventDefault()
            if (name.trim()) void submit()
          }}
        >
          <Input
            autoFocus
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Namn"
            aria-label="Namn"
          />
          <Input
            value={year}
            onChange={(e) => setYear(e.target.value)}
            placeholder="Årskurs, till exempel D-25"
            aria-label="Årskurs"
          />
          <DialogFooter>
            <Button type="submit" disabled={!name.trim()}>
              Lägg till
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

function AddHouse({
  open,
  onOpenChange,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const [name, setName] = useState("")
  const [beds, setBeds] = useState("")
  const [url, setUrl] = useState("")
  const submit = async () => {
    try {
      const { beds: b, extraBeds } = parseBeds(beds || "0")
      await saveHouse({
        data: {
          patch: {
            name: name.trim(),
            beds: b,
            extraBeds,
            url: url.trim() || null,
          },
        },
      })
      setName("")
      setBeds("")
      setUrl("")
      onOpenChange(false)
    } catch (error) {
      toast.error(errorText(error, "Det gick inte."))
    }
  }
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle className="trail-sign font-extrabold text-xl">
            Nytt boende
          </DialogTitle>
        </DialogHeader>
        <form
          className="flex flex-col gap-3"
          onSubmit={(e) => {
            e.preventDefault()
            if (name.trim()) void submit()
          }}
        >
          <Input
            autoFocus
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Namn, till exempel Grand 5"
            aria-label="Namn"
          />
          <Input
            value={beds}
            onChange={(e) => setBeds(e.target.value)}
            placeholder="Bäddar, till exempel 4 + 1"
            aria-label="Bäddar"
          />
          <Input
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            placeholder="Länk till SkiStar"
            aria-label="Länk till SkiStar"
            type="url"
          />
          <DialogFooter>
            <Button type="submit" disabled={!name.trim()}>
              Lägg till
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

export function Dialogs({
  open,
  setOpen,
  onOpenPerson,
  onUndo,
}: {
  open: DialogName | null
  setOpen: (dialog: DialogName | null) => void
  onOpenPerson: (id: number) => void
  onUndo: (id: number) => void
}) {
  const props = (name: DialogName) => ({
    open: open === name,
    onOpenChange: (next: boolean) => setOpen(next ? name : null),
  })
  const openPerson = (id: number) => {
    setOpen(null)
    onOpenPerson(id)
  }
  return (
    <>
      <ImportDialog {...props("import")} />
      <FieldsDialog {...props("fields")} />
      <WishesDialog {...props("wishes")} onOpenPerson={openPerson} />
      <PairsDialog {...props("pairs")} onOpenPerson={openPerson} />
      <FacesDialog {...props("faces")} onOpenPerson={openPerson} />
      <History {...props("history")} onUndo={onUndo} />
      <AddPerson {...props("add-person")} onOpenPerson={onOpenPerson} />
      <AddHouse {...props("add-house")} />
      <SheetDialog {...props("sheet")} />
      <Confirm
        {...props("reset-placements")}
        title="Nollställ alla placeringar?"
        description="Alla blir oplacerade. Personer, boenden och önskemål finns kvar. Placeringar i ett kopplat kalkylark kommer tillbaka."
        action="Nollställ"
        onConfirm={async () => {
          await resetBoard({ data: { what: "placements" } })
        }}
      />
      <Confirm
        {...props("reset-all")}
        title="Radera allt?"
        description="Alla personer, boenden, önskemål, fält och dokument raderas. Det går inte att ångra."
        action="Radera allt"
        onConfirm={async () => {
          await resetBoard({ data: { what: "everything" } })
        }}
      />
    </>
  )
}
