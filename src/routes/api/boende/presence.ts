import { createFileRoute } from "@tanstack/react-router"
import { z } from "zod"
import { housingAdmin } from "@/lib/housing/access.server"
import { presenceOf, publish } from "@/lib/housing/bus.server"
import { BOARD_VIEWS } from "@/lib/housing/types"

/**
 * Where a tab's pointer is and what it's dragging, sent many times a second
 * while it moves. Plain JSON in, nothing out; passed on to everyone else
 * through the live stream.
 */

const anchor = z
  .string()
  .max(40)
  .regex(/^[a-z]+(:\d+)?$/)
const body = z.object({
  tab: z.string().regex(/^[a-zA-Z0-9-]{8,64}$/),
  cursor: z
    .object({
      anchor,
      x: z.number().min(-1).max(2),
      y: z.number().min(-1).max(2),
    })
    .nullable(),
  dragging: z.array(z.number().int().positive()).max(200).nullable(),
  over: anchor.nullable(),
  focus: anchor.nullable(),
  view: z.enum(BOARD_VIEWS).nullable().default(null),
  say: z
    .string()
    .max(120)
    .transform((s) => s.replace(/\s+/g, " ").slice(0, 80))
    .nullable()
    .default(null),
})

export const Route = createFileRoute("/api/boende/presence")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const user = await housingAdmin()
        if (user instanceof Response) return user
        const parsed = body.safeParse(await request.json().catch(() => null))
        if (!parsed.success) return new Response(null, { status: 400 })
        const { tab, ...state } = parsed.data
        const current = presenceOf(tab)
        // Only for a tab whose live stream is open, and only your own.
        if (!current || current.kthid !== user.kthid)
          return new Response(null, { status: 409 })
        await publish({
          type: "presence",
          presence: { ...current, ...state, at: Date.now() },
        })
        return new Response(null, { status: 204 })
      },
    },
  },
})
