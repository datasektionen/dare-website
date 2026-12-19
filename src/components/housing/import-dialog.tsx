import { FileArrowUpIcon, FilePdfIcon } from "@phosphor-icons/react"
import { useMemo, useState } from "react"
import { toast } from "sonner"
import { importTable } from "@/lib/housing/functions"
import { exactMatch, suggest } from "@/lib/housing/names"
import { errorText } from "@/lib/housing/net"
import {
  type ColumnPlan,
  type ColumnRole,
  detectKind,
  guessColumns,
  IMPORT_KINDS,
  type ImportKind,
  KIND_ROLES,
  parseTable,
  ROLE_LABELS,
  type Table,
} from "@/lib/housing/table"
import type { FieldKind } from "@/lib/housing/types"
import { cn } from "@/lib/utils"
import type { UploadResult } from "@/routes/api/boende/documents"
import { Button } from "../ui/button"
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "../ui/dialog"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "../ui/select"
import { Textarea } from "../ui/textarea"
import { useBoard } from "./context"
import { uploadDocuments } from "./house-sheet"

/*
 * Importing the sheets: houses, participants and form answers as CSV/TSV
 * (or pasted from a sheet), and SkiStar's booking PDFs. Columns are guessed
 * and can be changed; names that don't match anyone exactly are linked by
 * hand.
 */

const KINDS: Record<FieldKind, string> = {
  bool: "Ja/nej",
  number: "Tal",
  choice: "Val",
  text: "Text",
}

async function readText(file: File) {
  const bytes = new Uint8Array(await file.arrayBuffer())
  const utf8 = new TextDecoder("utf-8").decode(bytes)
  // Excel on Windows still saves CSV in Windows-1252.
  return utf8.includes("�")
    ? new TextDecoder("windows-1252").decode(bytes)
    : utf8
}

type Link = number | "new" | "skip"

export function ImportDialog({
  open,
  onOpenChange,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const { board } = useBoard()
  const [table, setTable] = useState<Table | null>(null)
  const [filename, setFilename] = useState<string | undefined>(undefined)
  const [kind, setKind] = useState<ImportKind>("people")
  const [columns, setColumns] = useState<ColumnPlan[]>([])
  const [links, setLinks] = useState<Record<number, Link>>({})
  const [paste, setPaste] = useState("")
  const [busy, setBusy] = useState(false)
  const [pdfs, setPdfs] = useState<UploadResult[] | null>(null)
  const [dragOver, setDragOver] = useState(false)

  const reset = () => {
    setTable(null)
    setFilename(undefined)
    setColumns([])
    setLinks({})
    setPaste("")
    setPdfs(null)
  }

  const load = (text: string, name?: string) => {
    const parsed = parseTable(text)
    if (!parsed.headers.length || !parsed.rows.length) {
      toast.error("Hittade ingen tabell. Första raden ska vara rubriker.")
      return
    }
    const detected = detectKind(parsed.headers) ?? "people"
    setTable(parsed)
    setFilename(name)
    setKind(detected)
    setColumns(guessColumns(detected, parsed))
    setLinks({})
  }

  const takeFiles = async (files: File[]) => {
    const pdf = files.filter(
      (f) =>
        f.type === "application/pdf" || f.name.toLowerCase().endsWith(".pdf")
    )
    const other = files.filter((f) => !pdf.includes(f))
    if (pdf.length) {
      setBusy(true)
      try {
        setPdfs(await uploadDocuments(pdf))
      } catch (error) {
        toast.error(errorText(error, "Det gick inte."))
      } finally {
        setBusy(false)
      }
    }
    const first = other[0]
    if (!first) return
    if (/\.(xlsx?|numbers|ods)$/i.test(first.name)) {
      toast.error(
        "Spara kalkylarket som CSV först, eller kopiera och klistra in."
      )
      return
    }
    load(await readText(first), first.name)
  }

  const changeKind = (next: ImportKind) => {
    setKind(next)
    if (table) setColumns(guessColumns(next, table))
    setLinks({})
  }

  const nameCol = columns.findIndex((c) => c.role === "name")
  // Rows whose name isn't exactly someone on the board.
  const unmatched = useMemo(() => {
    if (!table || kind === "houses" || nameCol < 0) return []
    const out: {
      row: number
      name: string
      /** The closest people; two equally close (same name) aren't guessed. */
      hits: { id: number; name: string; year: string; score: number }[]
      sure: number | null
      /** Two just as close: pick one by hand (left out until then). */
      tied: boolean
    }[] = []
    const seen = new Set<string>()
    table.rows.forEach((row, r) => {
      const name = (row[nameCol] ?? "").trim()
      if (!name || exactMatch(name, board.people, (p) => p.name)) return
      const key = name.toLowerCase()
      if (seen.has(key)) return
      seen.add(key)
      const hits = suggest(name, board.people, (p) => p.name, {
        limit: 4,
        min: 0.6,
      }).map((h) => ({
        id: h.item.id,
        name: h.item.name,
        year: h.item.year,
        score: h.score,
      }))
      const [top, next] = hits
      const tied = Boolean(
        top && next && top.score >= 0.85 && next.score >= top.score
      )
      out.push({
        row: r,
        name,
        hits,
        sure: top && top.score >= 0.85 && !tied ? top.id : null,
        tied,
      })
    })
    return out
  }, [table, kind, nameCol, board.people])

  const linkFor = (u: (typeof unmatched)[number]): Link =>
    links[u.row] ?? u.sure ?? (u.tied ? "skip" : "new")

  const submit = async () => {
    if (!table) return
    if (nameCol < 0) {
      toast.error("Välj vilken kolumn som är namnet.")
      return
    }
    // The same answer for every row with that name.
    const byName = new Map(
      unmatched.map((u) => [u.name.toLowerCase(), linkFor(u)])
    )
    const rowLinks =
      kind === "houses"
        ? undefined
        : table.rows.map((row) => {
            const name = (row[nameCol] ?? "").trim()
            const exact = exactMatch(name, board.people, (p) => p.name)
            if (exact) return exact.id
            return byName.get(name.toLowerCase()) ?? "new"
          })
    setBusy(true)
    try {
      const result = await importTable({
        data: {
          kind,
          filename,
          headers: table.headers,
          rows: table.rows,
          columns,
          links: rowLinks,
        },
      })
      toast.success(
        `${result.created} nya, ${result.updated} uppdaterade${result.skistar ? `. Hämtar ${result.skistar} från SkiStar…` : "."}`
      )
      reset()
      onOpenChange(false)
    } catch (error) {
      toast.error(errorText(error, "Importen misslyckades."))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) reset()
        onOpenChange(next)
      }}
    >
      <DialogContent className="max-h-[calc(100dvh-2rem)] gap-4 overflow-x-hidden overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="trail-sign font-extrabold text-xl">
            Importera
          </DialogTitle>
        </DialogHeader>

        {!table && !pdfs && (
          <div className="flex flex-col gap-3">
            <label
              className={cn(
                "flex cursor-pointer flex-col items-center justify-center gap-2 border-2 border-dashed border-input bg-muted/40 px-4 py-8 text-center transition-colors hover:bg-muted",
                dragOver && "border-(--piste-blue) bg-[rgb(31_111_235/6%)]"
              )}
              onDragOver={(e) => {
                e.preventDefault()
                setDragOver(true)
              }}
              onDragLeave={() => setDragOver(false)}
              onDrop={(e) => {
                e.preventDefault()
                setDragOver(false)
                void takeFiles([...e.dataTransfer.files])
              }}
            >
              <FileArrowUpIcon className="size-7 text-muted-foreground" />
              <span className="text-sm font-semibold">
                Släpp CSV eller SkiStars PDF:er här
              </span>
              <span className="text-xs text-muted-foreground">
                Boendelista, deltagarlista, formulärsvar eller bokningar
              </span>
              <input
                type="file"
                multiple
                accept=".csv,.tsv,.txt,text/csv,text/tab-separated-values,application/pdf,.pdf"
                className="sr-only"
                onChange={(e) => {
                  void takeFiles([...(e.target.files ?? [])])
                  e.target.value = ""
                }}
              />
            </label>
            <Textarea
              value={paste}
              onChange={(e) => setPaste(e.target.value)}
              placeholder="…eller klistra in rader från ett kalkylark, med rubrikerna överst"
              aria-label="Klistra in"
              className="min-h-24 font-mono text-[11px]"
            />
            <DialogFooter>
              <Button
                disabled={!paste.trim() || busy}
                onClick={() => load(paste)}
              >
                Fortsätt
              </Button>
            </DialogFooter>
          </div>
        )}

        {pdfs && (
          <div className="flex flex-col gap-3">
            <ul className="flex flex-col divide-y divide-border">
              {pdfs.map((r) => (
                <li
                  key={r.filename}
                  className="flex items-center gap-2 py-2 text-xs"
                >
                  <FilePdfIcon className="size-4 shrink-0 text-(--piste-red)" />
                  <span className="min-w-0 flex-1 truncate">{r.filename}</span>
                  {r.houseName ? (
                    <span className="font-semibold text-(--piste-green)">
                      → {r.houseName}
                    </span>
                  ) : (
                    <span className="text-(--piste-red)">{r.error}</span>
                  )}
                </li>
              ))}
            </ul>
            <DialogFooter>
              <Button variant="outline" onClick={reset}>
                Importera mer
              </Button>
              <Button onClick={() => onOpenChange(false)}>Klar</Button>
            </DialogFooter>
          </div>
        )}

        {table && (
          <div className="flex flex-col gap-4">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs text-muted-foreground">
                {filename ?? "Inklistrat"} · {table.rows.length} rader ·
              </span>
              <Select
                value={kind}
                onValueChange={(v) => changeKind(v as ImportKind)}
              >
                <SelectTrigger size="sm" className="bg-white">
                  <SelectValue>{IMPORT_KINDS[kind]}</SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {Object.entries(IMPORT_KINDS).map(([key, label]) => (
                    <SelectItem key={key} value={key}>
                      {label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="flex flex-col divide-y divide-border border border-border">
              {table.headers.map((header, i) => {
                const plan = columns[i]
                const sample = table.rows.find((r) => r[i]?.trim())?.[i] ?? ""
                if (!plan) return null
                const update = (patch: Partial<ColumnPlan>) =>
                  setColumns(
                    columns.map((c, j) => (j === i ? { ...c, ...patch } : c))
                  )
                return (
                  <div
                    // biome-ignore lint/suspicious/noArrayIndexKey: columns are positional
                    key={i}
                    className={cn(
                      "grid grid-cols-[1fr_9.5rem] items-center gap-3 px-3 py-2 sm:grid-cols-[1fr_9.5rem_6.5rem]",
                      plan.role === "skip" && "opacity-55"
                    )}
                  >
                    <div className="flex min-w-0 flex-col">
                      <span className="truncate text-xs font-semibold">
                        {header || `Kolumn ${i + 1}`}
                      </span>
                      <span className="truncate text-[11px] text-muted-foreground">
                        {sample.replace(/\s+/g, " ").slice(0, 80) || "Tom"}
                      </span>
                    </div>
                    <Select
                      value={plan.role}
                      onValueChange={(v) => update({ role: v as ColumnRole })}
                    >
                      <SelectTrigger size="sm" className="w-full bg-white">
                        <SelectValue>{ROLE_LABELS[plan.role]}</SelectValue>
                      </SelectTrigger>
                      <SelectContent>
                        {KIND_ROLES[kind].map((role) => (
                          <SelectItem key={role} value={role}>
                            {ROLE_LABELS[role]}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    {plan.role === "field" ? (
                      <Select
                        value={plan.fieldKind}
                        onValueChange={(v) =>
                          update({ fieldKind: v as FieldKind })
                        }
                      >
                        <SelectTrigger
                          size="sm"
                          className="col-start-2 w-full bg-white sm:col-start-auto"
                        >
                          <SelectValue>{KINDS[plan.fieldKind]}</SelectValue>
                        </SelectTrigger>
                        <SelectContent>
                          {Object.entries(KINDS).map(([key, label]) => (
                            <SelectItem key={key} value={key}>
                              {label}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    ) : (
                      <span className="hidden sm:block" />
                    )}
                  </div>
                )
              })}
            </div>

            {unmatched.length > 0 && (
              <div className="flex flex-col gap-2">
                <h3 className="trail-sign text-base">
                  Namn som inte finns · {unmatched.length}
                </h3>
                <div className="flex max-h-64 flex-col divide-y divide-border overflow-y-auto border border-border">
                  {unmatched.map((u) => {
                    const link = linkFor(u)
                    return (
                      <div
                        key={u.row}
                        className="grid grid-cols-[1fr_12rem] items-center gap-3 px-3 py-1.5"
                      >
                        <span className="truncate text-xs">{u.name}</span>
                        <Select
                          value={String(link)}
                          onValueChange={(v) =>
                            setLinks({
                              ...links,
                              [u.row]:
                                v === "new" || v === "skip" ? v : Number(v),
                            })
                          }
                        >
                          <SelectTrigger size="sm" className="w-full bg-white">
                            <SelectValue>
                              {link === "new"
                                ? "Ny person"
                                : link === "skip"
                                  ? "Hoppa över"
                                  : (board.people.find((p) => p.id === link)
                                      ?.name ?? "")}
                            </SelectValue>
                          </SelectTrigger>
                          <SelectContent>
                            {u.hits.map((hit) => (
                              <SelectItem key={hit.id} value={String(hit.id)}>
                                {hit.name}
                                {hit.year ? ` · ${hit.year}` : ""} (
                                {Math.round(hit.score * 100)}%)
                              </SelectItem>
                            ))}
                            <SelectItem value="new">Ny person</SelectItem>
                            <SelectItem value="skip">Hoppa över</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
                    )
                  })}
                </div>
              </div>
            )}

            <DialogFooter>
              <Button variant="outline" onClick={reset} disabled={busy}>
                Tillbaka
              </Button>
              <Button onClick={submit} disabled={busy}>
                Importera {table.rows.length} rader
              </Button>
            </DialogFooter>
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}
