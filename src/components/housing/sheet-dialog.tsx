import { CopyIcon, ProhibitIcon, XIcon } from "@phosphor-icons/react"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import { useState } from "react"
import { toast } from "sonner"
import {
  linkSheetScript,
  setSheetName,
  unlinkSheetScript,
} from "@/lib/housing/functions"
import { sheetQuery } from "@/lib/housing/queries"
import type { SheetName } from "@/lib/housing/sheet"
import script from "../../../scripts/boende-sheet.gs?raw"
import { Button } from "../ui/button"
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "../ui/dialog"
import { Popover, PopoverContent, PopoverTrigger } from "../ui/popover"
import { run } from "./attempt"
import { Confirm, PersonPicker } from "./bits"
import { useBoard } from "./context"
import { Face } from "./face"

/*
 * The live link with staben's Google Sheet: the script to paste into it,
 * when it last synced, and the names in it that the board couldn't place,
 * to link to someone ("Bert", "Kungen") or set aside ("stab").
 */

const time = new Intl.DateTimeFormat("sv-SE", {
  weekday: "short",
  hour: "2-digit",
  minute: "2-digit",
})

/** The script with this board's address and token filled in. */
function filled(token: string) {
  return script
    .replace(
      /^const BOENDE_URL = .*$/m,
      `const BOENDE_URL = ${JSON.stringify(`${location.origin}/api/boende/sheet`)}`
    )
    .replace(
      /^const BOENDE_TOKEN = .*$/m,
      `const BOENDE_TOKEN = ${JSON.stringify(token)}`
    )
}

export function SheetDialog({
  open,
  onOpenChange,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const client = useQueryClient()
  const { data } = useQuery({
    ...sheetQuery,
    enabled: open,
    refetchInterval: open ? 20_000 : false,
  })
  const [unlinking, setUnlinking] = useState(false)
  const refresh = () =>
    client.invalidateQueries({ queryKey: sheetQuery.queryKey })
  const name = async (typed: string, personId: number | null) => {
    await run(setSheetName({ data: { name: typed, personId } }))
    await refresh()
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] gap-4 overflow-x-hidden overflow-y-auto sm:max-w-xl">
        <DialogHeader className="pr-8">
          <DialogTitle className="trail-sign font-extrabold text-xl">
            Synka kalkylark
          </DialogTitle>
        </DialogHeader>
        {!data ? (
          <p className="text-xs text-muted-foreground">Laddar…</p>
        ) : (
          <>
            <ol className="flex list-decimal flex-col gap-2 pl-5 text-sm marker:text-muted-foreground">
              <li>
                {data.token ? (
                  <Button
                    size="sm"
                    onClick={() =>
                      navigator.clipboard
                        .writeText(filled(data.token ?? ""))
                        .then(
                          () => toast("Skriptet är kopierat."),
                          () => toast.error("Kunde inte kopiera.")
                        )
                    }
                  >
                    <CopyIcon />
                    Kopiera skriptet
                  </Button>
                ) : (
                  <Button
                    size="sm"
                    onClick={async () => {
                      await run(linkSheetScript())
                      await refresh()
                    }}
                  >
                    Skapa skript
                  </Button>
                )}
              </li>
              <li>
                I arket: <b>Tillägg → Apps Script</b>. Klistra in över allt och
                spara.
              </li>
              <li>
                Välj <b>install</b>, tryck <b>Kör</b> och godkänn.
              </li>
            </ol>
            {data.token && (
              <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
                <span>
                  {data.at
                    ? `Synkad ${time.format(new Date(data.at))}`
                    : "Väntar på arket"}
                </span>
                <Button
                  size="xs"
                  variant="ghost"
                  onClick={() => setUnlinking(true)}
                >
                  Koppla från
                </Button>
              </div>
            )}
            {data.unknown.length > 0 && (
              <section className="flex flex-col gap-1">
                <h3 className="trail-sign font-bold text-sm">
                  Namn i arket · {data.unknown.length}
                </h3>
                <ul className="flex flex-col divide-y divide-border">
                  {data.unknown.map((u) => (
                    <UnknownRow key={u.name} entry={u} onName={name} />
                  ))}
                </ul>
              </section>
            )}
            {data.aliases.length > 0 && (
              <section className="flex flex-col gap-1">
                <h3 className="trail-sign font-bold text-sm">Kopplade namn</h3>
                <ul className="flex flex-col divide-y divide-border">
                  {data.aliases.map((a) => (
                    <AliasRow
                      key={a.name}
                      name={a.name}
                      personId={a.id}
                      onForget={() => name(a.name, null)}
                    />
                  ))}
                </ul>
              </section>
            )}
          </>
        )}
        <Confirm
          open={unlinking}
          onOpenChange={setUnlinking}
          title="Koppla från kalkylarket?"
          description="Skriptet i arket slutar fungera. Placeringarna finns kvar på båda ställena."
          action="Koppla från"
          onConfirm={async () => {
            await run(unlinkSheetScript())
            await refresh()
          }}
        />
      </DialogContent>
    </Dialog>
  )
}

function UnknownRow({
  entry,
  onName,
}: {
  entry: SheetName
  onName: (typed: string, personId: number | null) => Promise<void>
}) {
  const { derived, board } = useBoard()
  const [picking, setPicking] = useState(false)
  const hint = entry.hint ? derived.peopleById.get(entry.hint) : undefined
  return (
    <li className="flex flex-wrap items-center gap-x-2 gap-y-1 py-2">
      <b className="min-w-0 truncate text-sm">”{entry.name}”</b>
      <span className="text-[11px] text-muted-foreground">
        {entry.tab} rad {entry.row}
      </span>
      <span className="ml-auto flex shrink-0 items-center gap-0.5">
        {hint && (
          <button
            type="button"
            onClick={() => onName(entry.name, hint.id)}
            className="flex items-center gap-1.5 border border-dashed border-input py-0.5 pr-2 pl-0.5 text-xs hover:bg-[rgb(31_111_235/10%)]"
          >
            <Face person={hint} size={20} />
            {hint.name}
          </button>
        )}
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
              initial={entry.name}
              onPick={(p) => {
                setPicking(false)
                onName(entry.name, p.id)
              }}
            />
          </PopoverContent>
        </Popover>
        <Button
          size="icon-xs"
          variant="ghost"
          aria-label="Inte en person"
          title="Inte en person"
          onClick={() => onName(entry.name, 0)}
        >
          <ProhibitIcon />
        </Button>
      </span>
    </li>
  )
}

function AliasRow({
  name,
  personId,
  onForget,
}: {
  name: string
  personId: number
  onForget: () => void
}) {
  const { derived } = useBoard()
  const person = derived.peopleById.get(personId)
  return (
    <li className="flex items-center gap-2 py-1.5 text-xs">
      <span className="min-w-0 truncate">”{name}”</span>
      <span className="text-muted-foreground">→</span>
      {person ? (
        <span className="flex min-w-0 items-center gap-1.5">
          <Face person={person} size={20} />
          <span className="truncate">{person.name}</span>
        </span>
      ) : (
        <span className="text-muted-foreground">
          {personId ? "borttagen" : "inte en person"}
        </span>
      )}
      <Button
        size="icon-xs"
        variant="ghost"
        className="ml-auto"
        aria-label={`Glöm ${name}`}
        title="Glöm"
        onClick={onForget}
      >
        <XIcon />
      </Button>
    </li>
  )
}
