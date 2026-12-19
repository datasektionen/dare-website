import { createFileRoute } from "@tanstack/react-router"
import { z } from "zod"
import { housingAdmin } from "@/lib/housing/access.server"
import { presenceOf, publish } from "@/lib/housing/bus.server"
import { EMOTES } from "@/lib/housing/types"

/**
 * A reaction or a ping from someone's cursor, passed on to everyone else
 * right away and never stored. A tab gets a handful a second at most.
 */

const body = z.object({
  tab: z.string().regex(/^[a-zA-Z0-9-]{8,64}$/),
  id: z.string().regex(/^[a-zA-Z0-9-]{4,64}$/),
  kind: z.enum(["emote", "ping"]),
  emote: z.enum(EMOTES).nullable(),
  spot: z.object({
    anchor: z
      .string()
      .max(40)
      .regex(/^[a-z]+(:\d+)?$/),
    x: z.number().min(-1).max(2),
    y: z.number().min(-1).max(2),
  }),
})

const globalForFlares = globalThis as unknown as {
  housingFlares?: Map<string, number[]>
}
globalForFlares.housingFlares ??= new Map()
const recent = globalForFlares.housingFlares

export const Route = createFileRoute("/api/boende/flare")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const user = await housingAdmin()
        if (user instanceof Response) return user
        const parsed = body.safeParse(await request.json().catch(() => null))
        if (!parsed.success) return new Response(null, { status: 400 })
        const { tab, ...flare } = parsed.data
        const presence = presenceOf(tab)
        if (!presence || presence.kthid !== user.kthid)
          return new Response(null, { status: 409 })
        const now = Date.now()
        const times = (recent.get(tab) ?? []).filter((t) => now - t < 2000)
        if (times.length >= 8) return new Response(null, { status: 429 })
        recent.set(tab, [...times, now])
        if (recent.size > 500)
          for (const [key, list] of recent)
            if (list.every((t) => now - t > 2000)) recent.delete(key)
        await publish({
          type: "flare",
          flare: {
            ...flare,
            emote: flare.kind === "emote" ? flare.emote : null,
            tab,
            kthid: presence.kthid,
            name: presence.name,
            color: presence.color,
          },
        })
        return new Response(null, { status: 204 })
      },
    },
  },
})
