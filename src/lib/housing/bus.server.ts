import { client } from "@/db"
import type { LiveMessage, Presence } from "./types"

/*
 * Fans board changes and everyone's cursors out to every open board, like
 * the battle bus: delivered locally right away and sent with Postgres NOTIFY
 * so other app instances hear them too (each ignores its own echo).
 *
 * Who's online lives in memory: a tab is online while its live stream is
 * open, and its cursor is whatever it last posted.
 */

const CHANNEL = "housing"
type Listener = (message: LiveMessage) => void

const globalForBus = globalThis as unknown as {
  housingInstance?: string
  housingListeners?: Set<Listener>
  housingListening?: Promise<unknown>
  housingOnNotify?: (payload: string) => void
  housingPresence?: Map<string, Presence>
  housingOwners?: Map<string, string>
}
globalForBus.housingInstance ??= crypto.randomUUID()
globalForBus.housingListeners ??= new Set()
globalForBus.housingPresence ??= new Map()
globalForBus.housingOwners ??= new Map()
const INSTANCE = globalForBus.housingInstance
const listeners = globalForBus.housingListeners
const presences = globalForBus.housingPresence
/** Which connection a tab is on now (a tab that reconnects gets a new one). */
const owners = globalForBus.housingOwners

function emit(message: LiveMessage) {
  if (message.type === "presence")
    presences.set(message.presence.id, message.presence)
  if (message.type === "leave") presences.delete(message.id)
  for (const listener of listeners) listener(message)
}

globalForBus.housingOnNotify = (payload) => {
  try {
    const { origin, message } = JSON.parse(payload)
    if (origin !== INSTANCE && message?.type) emit(message)
  } catch {
    // Not ours or malformed; ignore.
  }
}

function ensureListening() {
  globalForBus.housingListening ??= client
    .listen(CHANNEL, (payload) => globalForBus.housingOnNotify?.(payload))
    .catch((error) => {
      console.error("LISTEN housing failed", error)
      globalForBus.housingListening = undefined
    })
}

export function subscribe(listener: Listener) {
  ensureListening()
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

/** NOTIFY payloads must stay under 8000 bytes. */
const NOTIFY_LIMIT = 7900

export async function publish(message: LiveMessage) {
  emit(message)
  let payload = JSON.stringify({ origin: INSTANCE, message })
  if (Buffer.byteLength(payload) > NOTIFY_LIMIT && message.type === "patch") {
    // Too big for NOTIFY: other instances fetch the board again instead.
    const { upsert: _u, remove: _r, ...rest } = message.patch
    payload = JSON.stringify({
      origin: INSTANCE,
      message: { type: "patch", patch: { ...rest, reload: true } },
    })
  }
  await client.notify(CHANNEL, payload).catch((error) => {
    console.error("NOTIFY housing failed", error)
  })
}

/** Everyone online right now, dropping tabs that went quiet long ago. */
export function onlineNow(): Presence[] {
  const stale = Date.now() - 10 * 60_000
  for (const [id, p] of presences) if (p.at < stale) presences.delete(id)
  return [...presences.values()]
}

export function presenceOf(id: string) {
  return presences.get(id)
}

/** A tab's stream opened: this connection is the one that counts now. */
export function claim(tab: string, connection: string) {
  owners.set(tab, connection)
}

/**
 * A tab's stream closed. True if it was the tab's current connection, so the
 * tab has really left (an old one noticed late mustn't remove the new one).
 */
export function release(tab: string, connection: string) {
  if (owners.get(tab) !== connection) return false
  owners.delete(tab)
  return true
}

/** Still there (the stream's heartbeat), even without moving the pointer. */
export function touch(tab: string) {
  const p = presences.get(tab)
  if (p) p.at = Date.now()
}
