import { useEffect, useRef, useState } from "react"
import { suggest } from "@/lib/housing/names"
import type { Field, FieldValue, Person } from "@/lib/housing/types"
import { cn } from "@/lib/utils"
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "../ui/alert-dialog"
import { Button } from "../ui/button"
import { Input } from "../ui/input"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "../ui/select"
import { Switch } from "../ui/switch"
import { Textarea } from "../ui/textarea"
import { fieldLabel } from "./context"
import { Face } from "./face"
import { MARKER } from "./look"
import { TagChip, YearChip } from "./person-card"

/* Small shared pieces for the sheets and dialogs. */

export function Confirm({
  open,
  onOpenChange,
  title,
  description,
  action,
  onConfirm,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: string
  description?: string
  action: string
  onConfirm: () => void | Promise<void>
}) {
  const [busy, setBusy] = useState(false)
  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          {description && (
            <AlertDialogDescription>{description}</AlertDialogDescription>
          )}
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Avbryt</AlertDialogCancel>
          <Button
            variant="destructive"
            disabled={busy}
            onClick={async () => {
              setBusy(true)
              try {
                await onConfirm()
                onOpenChange(false)
              } finally {
                setBusy(false)
              }
            }}
          >
            {action}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}

/** A section in a sheet, with a trail-sign heading. */
export function Section({
  title,
  aside,
  children,
  className,
}: {
  title: string
  aside?: React.ReactNode
  children: React.ReactNode
  className?: string
}) {
  return (
    <section className={cn("flex flex-col gap-2.5", className)}>
      <div className="flex items-center justify-between gap-2">
        <h3 className="trail-sign text-base">{title}</h3>
        {aside}
      </div>
      {children}
    </section>
  )
}

/**
 * Text that saves when you leave it (or press Enter, for one line). Follows
 * changes from others while you're not typing in it.
 */
export function SavingInput({
  value,
  onSave,
  multiline,
  className,
  ...props
}: {
  value: string
  /** Saves; resolving to `false` means it didn't (the text stays, in red). */
  onSave: (value: string) => unknown
  multiline?: boolean
  className?: string
  placeholder?: string
  "aria-label"?: string
  type?: string
  id?: string
}) {
  const [draft, setDraft] = useState(value)
  // Typed in: until then, someone else's edit just shows up here (and
  // leaving the field doesn't save the old text over it).
  const [dirty, setDirty] = useState(false)
  // What's on its way, and what the server had then: the text stays until
  // the server's copy changes (a slow connection shouldn't make it blink back).
  const [sent, setSent] = useState<{ text: string; before: string } | null>(
    null
  )
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    if (sent && value !== sent.before) setSent(null)
  }, [value, sent])
  useEffect(() => {
    if (!sent) return
    const t = setTimeout(() => setSent(null), 8000)
    return () => clearTimeout(t)
  }, [sent])
  useEffect(() => {
    if (!dirty && !sent && !failed) setDraft(value)
  }, [value, dirty, sent, failed])

  const push = async (text: string) => {
    setFailed(false)
    const result = onSave(text)
    if (!(result instanceof Promise)) return
    setSent({ text, before: value })
    if ((await result) === false) {
      setSent(null)
      setFailed(true)
    }
  }
  const commit = () => {
    setDirty(false)
    if ((dirty || failed) && draft !== value) void push(draft)
    else setFailed(false)
  }
  const revert = () => {
    setDraft(value)
    setDirty(false)
    setFailed(false)
  }
  const edit = (text: string) => {
    setDraft(text)
    setDirty(true)
  }
  // Didn't save: try again once the connection is back.
  const pushRef = useRef(push)
  pushRef.current = push
  const draftRef = useRef(draft)
  draftRef.current = draft
  useEffect(() => {
    if (!failed) return
    const retry = () => void pushRef.current(draftRef.current)
    addEventListener("online", retry)
    return () => removeEventListener("online", retry)
  }, [failed])

  const state = {
    "aria-invalid": failed || undefined,
    title: failed
      ? "Inte sparat. Tryck Enter eller klicka utanför för att försöka igen."
      : undefined,
  }
  if (multiline)
    return (
      <Textarea
        {...props}
        {...state}
        value={draft}
        onChange={(e) => edit(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === "Escape" && draft !== value) {
            e.stopPropagation()
            revert()
          }
        }}
        className={cn("min-h-16 bg-white", className)}
      />
    )
  return (
    <Input
      {...props}
      {...state}
      value={draft}
      onChange={(e) => edit(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === "Enter") (e.target as HTMLInputElement).blur()
        if (e.key === "Escape" && draft !== value) {
          // Undo the edit, not close the sheet.
          e.stopPropagation()
          revert()
        }
      }}
      className={cn("h-8 bg-white", className)}
    />
  )
}

/** Edits one of staben's own fields. */
export function FieldInput({
  field,
  value,
  onSave,
}: {
  field: Field
  value: FieldValue | undefined
  onSave: (value: FieldValue) => unknown
}) {
  const id = `field-${field.id}`
  const label = (
    <label
      htmlFor={id}
      className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground"
    >
      <i
        className="size-2 shrink-0 rounded-full"
        style={{ background: MARKER[field.color] }}
      />
      <span className="truncate">{fieldLabel(field.name)}</span>
    </label>
  )
  let input: React.ReactNode
  if (field.kind === "bool")
    input = (
      <Switch
        id={id}
        checked={value === true}
        onCheckedChange={(checked) => onSave(checked)}
      />
    )
  else if (field.kind === "choice")
    input = (
      <Select
        value={
          value === null || value === undefined || value === ""
            ? null
            : String(value)
        }
        onValueChange={(v) => onSave(v ? String(v) : null)}
      >
        <SelectTrigger id={id} size="sm" className="h-8 w-full bg-white">
          <SelectValue placeholder="Inget" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={null}>Inget</SelectItem>
          {field.options.map((o) => (
            <SelectItem key={o} value={o}>
              {o}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    )
  else
    input = (
      <SavingInput
        id={id}
        type={field.kind === "number" ? "number" : "text"}
        value={value === null || value === undefined ? "" : String(value)}
        onSave={(v) => {
          if (field.kind === "number") {
            const n = Number(v.replace(",", "."))
            return onSave(v.trim() === "" || Number.isNaN(n) ? null : n)
          }
          return onSave(v.trim() || null)
        }}
      />
    )
  return (
    <div className="grid grid-cols-[minmax(0,9rem)_1fr] items-center gap-3">
      {label}
      <div className="flex min-w-0 justify-start">{input}</div>
    </div>
  )
}

/** Find a person by name, with the closest matches first. */
export function PersonPicker({
  people,
  onPick,
  initial = "",
  exclude,
}: {
  people: Person[]
  onPick: (person: Person) => void
  initial?: string
  exclude?: Set<number>
}) {
  const [q, setQ] = useState(initial)
  const pool = exclude ? people.filter((p) => !exclude.has(p.id)) : people
  const hits = q.trim()
    ? suggest(q, pool, (p) => p.name, { limit: 8, min: 0.3 }).map((s) => s.item)
    : pool.slice(0, 8)
  return (
    <div className="flex flex-col gap-2">
      <Input
        autoFocus
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder="Sök namn"
        aria-label="Sök namn"
        className="h-8"
        onKeyDown={(e) => {
          if (e.key === "Enter" && hits[0]) onPick(hits[0])
        }}
      />
      <div className="-mx-1 flex max-h-64 flex-col overflow-y-auto">
        {hits.map((p) => (
          <button
            key={p.id}
            type="button"
            onClick={() => onPick(p)}
            className="flex items-center gap-2 px-2 py-1.5 text-left text-xs hover:bg-accent"
          >
            <Face person={p} size={22} />
            <span className="truncate">{p.name}</span>
            <span className="ml-auto">
              <YearChip year={p.year} />
            </span>
          </button>
        ))}
        {!hits.length && (
          <p className="px-2 py-3 text-xs text-muted-foreground">
            Ingen som heter så.
          </p>
        )}
      </div>
    </div>
  )
}

/**
 * Tags for one or more people: type a new one, or click one in use to put
 * it on everyone (or take it off, when everyone has it).
 */
export function TagPicker({
  people,
  tags,
  onChange,
}: {
  people: Person[]
  /** Every tag in use, most used first. */
  tags: [string, number][]
  onChange: (change: { add?: string[]; remove?: string[] }) => void
}) {
  const [text, setText] = useState("")
  const key = text.trim().toLowerCase()
  const shown = tags.filter(([t]) => !key || t.toLowerCase().includes(key))
  const exact = tags.some(([t]) => t.toLowerCase() === key)
  const add = () => {
    const tag = text.trim()
    if (!tag) return
    onChange({ add: [tag] })
    setText("")
  }
  return (
    <div className="flex flex-col gap-2">
      <Input
        autoFocus
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault()
            add()
          }
        }}
        maxLength={40}
        placeholder="Tagg, till exempel NLG"
        aria-label="Tagg"
      />
      <div className="flex max-h-64 flex-col overflow-y-auto">
        {key && !exact && (
          <button
            type="button"
            onClick={add}
            className="flex items-center gap-2 px-2 py-1.5 text-left text-xs hover:bg-muted"
          >
            Lägg till <TagChip tag={text.trim()} />
          </button>
        )}
        {shown.map(([tag, count]) => {
          const having = people.filter((p) => p.tags.includes(tag)).length
          const all = having === people.length
          return (
            <button
              key={tag}
              type="button"
              aria-pressed={all}
              onClick={() => onChange(all ? { remove: [tag] } : { add: [tag] })}
              className="flex items-center gap-2 px-2 py-1.5 text-left text-xs hover:bg-muted"
            >
              <span
                aria-hidden
                className={cn(
                  "grid size-3.5 place-items-center border border-input text-[10px] leading-none",
                  all && "border-(--piste-black) bg-(--piste-black) text-white"
                )}
              >
                {all ? "✓" : having > 0 ? "–" : ""}
              </span>
              <TagChip tag={tag} />
              <span className="ml-auto text-muted-foreground tabular-nums">
                {count}
              </span>
            </button>
          )
        })}
        {!shown.length && !key && (
          <p className="px-2 py-1.5 text-xs text-muted-foreground">
            Inga taggar än.
          </p>
        )}
      </div>
    </div>
  )
}
