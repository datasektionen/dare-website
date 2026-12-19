import { createFileRoute } from "@tanstack/react-router"
import { housingAdmin } from "@/lib/housing/access.server"
import { readVersion } from "@/lib/housing/board.server"
import {
  claim,
  onlineNow,
  publish,
  release,
  subscribe,
  touch,
} from "@/lib/housing/bus.server"
import {
  type LiveMessage,
  MARKER_COLORS,
  type MarkerColor,
  type Presence,
} from "@/lib/housing/types"
import { readFeatures } from "@/lib/settings/features.server"

/**
 * The board's live stream (server-sent events): who's online, then every
 * change and cursor as it happens, and a `ping` every 15 s. Each tab
 * connects with its own `tab` id, which is how it's shown to the others
 * while the stream is open.
 */

/** Everyone gets their own colour while it lasts; the same one per person. */
function pickColor(kthid: string, online: Presence[]): MarkerColor {
  const mine = online.find((p) => p.kthid === kthid)
  if (mine) return mine.color
  const used = new Set(online.map((p) => p.color))
  let hash = 0
  for (const c of kthid) hash = (hash * 31 + c.charCodeAt(0)) >>> 0
  const colors = MARKER_COLORS.filter((c) => c !== "black")
  for (let i = 0; i < colors.length; i++) {
    const color = colors[(hash + i) % colors.length]
    if (!used.has(color)) return color
  }
  return colors[hash % colors.length]
}

export const Route = createFileRoute("/api/boende/events")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const user = await housingAdmin()
        if (user instanceof Response) return user
        const tab = new URL(request.url).searchParams.get("tab") ?? ""
        if (!/^[a-zA-Z0-9-]{8,64}$/.test(tab))
          return new Response(null, { status: 400 })

        const connection = crypto.randomUUID()
        const encoder = new TextEncoder()
        let cleanup = () => {}
        const stream = new ReadableStream<Uint8Array>({
          async start(controller) {
            const send = (chunk: string) => {
              try {
                controller.enqueue(encoder.encode(chunk))
              } catch {
                cleanup()
              }
            }
            const sendMessage = (message: LiveMessage) =>
              send(`data: ${JSON.stringify(message)}\n\n`)
            send("retry: 2000\n\n")
            const unsubscribe = subscribe((message) => {
              // Your own cursor doesn't need to come back to you.
              if (message.type === "presence" && message.presence.id === tab)
                return
              sendMessage(message)
            })
            const me: Presence = {
              id: tab,
              kthid: user.kthid,
              name: user.name,
              color: pickColor(user.kthid, onlineNow()),
              cursor: null,
              dragging: null,
              over: null,
              focus: null,
              view: null,
              say: null,
              at: Date.now(),
            }
            claim(tab, connection)
            await publish({ type: "presence", presence: me })
            sendMessage({
              type: "hello",
              version: await readVersion().catch(() => 0),
              presences: onlineNow(),
              you: tab,
            })
            const heartbeat = setInterval(() => {
              send("event: ping\ndata: {}\n\n")
              touch(tab)
              // Switched off under Inställningar: stop sending the board.
              void readFeatures().then(
                (features) => {
                  if (features.housing) return
                  cleanup()
                  try {
                    controller.close()
                  } catch {}
                },
                () => {}
              )
            }, 15_000)
            let closed = false
            cleanup = () => {
              if (closed) return
              closed = true
              clearInterval(heartbeat)
              unsubscribe()
              if (release(tab, connection))
                void publish({ type: "leave", id: tab })
            }
            request.signal.addEventListener("abort", () => {
              cleanup()
              try {
                controller.close()
              } catch {}
            })
          },
          cancel() {
            cleanup()
          },
        })
        return new Response(stream, {
          headers: {
            "Content-Type": "text/event-stream",
            "Cache-Control": "no-cache, no-transform",
            Connection: "keep-alive",
            "X-Accel-Buffering": "no",
          },
        })
      },
    },
  },
})
