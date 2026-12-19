import {
  ArrowDownIcon,
  ArrowUpIcon,
  PlusIcon,
  TrashIcon,
} from "@phosphor-icons/react"
import { useState } from "react"
import { deleteField, saveField } from "@/lib/housing/functions"
import {
  type Field,
  type FieldEntity,
  type FieldKind,
  MARKER_COLORS,
  type MarkerColor,
} from "@/lib/housing/types"
import { Button } from "../ui/button"
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "../ui/dialog"
import { Input } from "../ui/input"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "../ui/select"
import { Switch } from "../ui/switch"
import { Tabs, TabsList, TabsTrigger } from "../ui/tabs"
import { run, saved } from "./attempt"
import { Confirm, SavingInput } from "./bits"
import { useBoard } from "./context"
import { MARKER, MARKER_NAMES } from "./look"

/*
 * Staben's own fields on people and houses: yes/no flags, numbers, choices
 * or text. Shown as chips on the cards when "På kortet" is on.
 */

const KINDS: Record<FieldKind, string> = {
  bool: "Ja/nej",
  number: "Tal",
  choice: "Val",
  text: "Text",
}

function ColorPicker({
  value,
  onChange,
}: {
  value: MarkerColor
  onChange: (color: MarkerColor) => void
}) {
  return (
    <Select value={value} onValueChange={(v) => onChange(v as MarkerColor)}>
      <SelectTrigger size="sm" className="w-12 bg-white px-2" aria-label="Färg">
        <SelectValue>
          <i
            className="size-3 rounded-full"
            style={{ background: MARKER[value] }}
          />
        </SelectValue>
      </SelectTrigger>
      <SelectContent>
        {MARKER_COLORS.map((c) => (
          <SelectItem key={c} value={c}>
            <i
              className="size-3 rounded-full"
              style={{ background: MARKER[c] }}
            />
            {MARKER_NAMES[c]}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}

function FieldRow({
  field,
  first,
  last,
  onMove,
}: {
  field: Field
  first: boolean
  last: boolean
  onMove: (dir: -1 | 1) => void
}) {
  const [deleting, setDeleting] = useState(false)
  const save = (patch: Partial<Omit<Field, "id">>) =>
    saved(saveField({ data: { id: field.id, patch } }))
  return (
    <li className="flex flex-col gap-2 py-2.5">
      <div className="flex items-center gap-2">
        <ColorPicker
          value={field.color}
          onChange={(color) => save({ color })}
        />
        <SavingInput
          aria-label="Namn"
          value={field.name}
          onSave={(name) => name.trim() && save({ name })}
          className="min-w-0 flex-1"
        />
        <span className="w-12 shrink-0 text-[11px] text-muted-foreground">
          {KINDS[field.kind]}
        </span>
        <span className="flex shrink-0 items-center gap-1.5 text-[11px] text-muted-foreground">
          <Switch
            size="sm"
            aria-label={`Visa ${field.name} på kortet`}
            checked={field.onCard}
            onCheckedChange={(onCard) => save({ onCard })}
          />
          På kortet
        </span>
        <span className="flex shrink-0">
          <Button
            size="icon-xs"
            variant="ghost"
            aria-label="Flytta upp"
            disabled={first}
            onClick={() => onMove(-1)}
          >
            <ArrowUpIcon />
          </Button>
          <Button
            size="icon-xs"
            variant="ghost"
            aria-label="Flytta ned"
            disabled={last}
            onClick={() => onMove(1)}
          >
            <ArrowDownIcon />
          </Button>
          <Button
            size="icon-xs"
            variant="ghost"
            aria-label={`Ta bort ${field.name}`}
            onClick={() => setDeleting(true)}
          >
            <TrashIcon />
          </Button>
        </span>
      </div>
      {field.kind === "choice" && (
        <SavingInput
          aria-label="Val"
          placeholder="Val, separerade med komma"
          value={field.options.join(", ")}
          onSave={(v) =>
            save({
              options: v
                .split(",")
                .map((o) => o.trim())
                .filter(Boolean),
            })
          }
          className="ml-14"
        />
      )}
      <Confirm
        open={deleting}
        onOpenChange={setDeleting}
        title={`Ta bort ${field.name}?`}
        description="Värdena försvinner från alla."
        action="Ta bort"
        onConfirm={() => run(deleteField({ data: { id: field.id } }))}
      />
    </li>
  )
}

export function FieldsDialog({
  open,
  onOpenChange,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const { personFields, houseFields } = useBoard()
  const [entity, setEntity] = useState<FieldEntity>("person")
  const [name, setName] = useState("")
  const [kind, setKind] = useState<FieldKind>("bool")
  const fields = entity === "person" ? personFields : houseFields

  const move = async (index: number, dir: -1 | 1) => {
    const other = fields[index + dir]
    const field = fields[index]
    if (!other || !field) return
    // Renumber so positions are distinct, then swap.
    const order = fields.map((f) => f.id)
    order[index] = other.id
    order[index + dir] = field.id
    await Promise.all(
      order.map((id, position) =>
        fields.find((f) => f.id === id)?.position === position
          ? null
          : run(saveField({ data: { id, patch: { position } } }))
      )
    )
  }

  const add = async () => {
    if (!name.trim()) return
    const used = new Set(fields.map((f) => f.color))
    const color =
      MARKER_COLORS.find((c) => !used.has(c) && c !== "black") ?? "blue"
    await run(
      saveField({
        data: {
          patch: {
            entity,
            name: name.trim(),
            kind,
            options: [],
            color,
            onCard: true,
            position: fields.length,
          },
        },
      })
    )
    setName("")
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-x-hidden overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle className="trail-sign font-extrabold text-xl">
            Fält
          </DialogTitle>
        </DialogHeader>
        <Tabs value={entity} onValueChange={(v) => setEntity(v as FieldEntity)}>
          <TabsList>
            <TabsTrigger value="person">Personer</TabsTrigger>
            <TabsTrigger value="house">Boenden</TabsTrigger>
          </TabsList>
        </Tabs>
        {fields.length ? (
          <ul className="flex flex-col divide-y divide-border">
            {fields.map((f, i) => (
              <FieldRow
                key={f.id}
                field={f}
                first={i === 0}
                last={i === fields.length - 1}
                onMove={(dir) => void move(i, dir)}
              />
            ))}
          </ul>
        ) : (
          <p className="text-xs text-muted-foreground">Inga fält än.</p>
        )}
        <form
          className="flex items-center gap-2 border-t border-border pt-3"
          onSubmit={(e) => {
            e.preventDefault()
            void add()
          }}
        >
          <Input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={
              entity === "person"
                ? "Till exempel Snarkar"
                : "Till exempel Bastu"
            }
            aria-label="Nytt fält"
            className="h-8 flex-1 bg-white"
          />
          <Select value={kind} onValueChange={(v) => setKind(v as FieldKind)}>
            <SelectTrigger size="sm" className="h-8 w-24 bg-white">
              <SelectValue>{KINDS[kind]}</SelectValue>
            </SelectTrigger>
            <SelectContent>
              {Object.entries(KINDS).map(([key, label]) => (
                <SelectItem key={key} value={key}>
                  {label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button type="submit" disabled={!name.trim()}>
            <PlusIcon />
            Lägg till
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  )
}
