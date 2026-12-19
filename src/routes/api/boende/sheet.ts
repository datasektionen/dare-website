import { timingSafeEqual } from "node:crypto"
import { createFileRoute } from "@tanstack/react-router"
import { z } from "zod"
import { env } from "@/env"
import { syncSheet } from "@/lib/housing/sheet.server"
import { readFeatures } from "@/lib/settings/features.server"

/**
 * The live link with staben's Google Sheet. The script in the sheet
 * (scripts/boende-sheet.gs) posts every tab here and writes back what it's
 * told. It signs in with BOENDE_SHEET_TOKEN; without one, this is off.
 */

const body = z.object({
  tabs: z
    .array(
      z.object({
        name: z.string().max(200),
        values: z.array(z.array(z.string().max(50_000)).max(200)).max(5000),
      })
    )
    .max(50),
})

function allowed(request: Request) {
  const token = env.BOENDE_SHEET_TOKEN
  if (!token) return false
  const given = Buffer.from(
    request.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? ""
  )
  const wanted = Buffer.from(token)
  return given.length === wanted.length && timingSafeEqual(given, wanted)
}

export const Route = createFileRoute("/api/boende/sheet")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        if (!env.BOENDE_SHEET_TOKEN) return new Response(null, { status: 404 })
        if (!allowed(request)) return new Response(null, { status: 401 })
        if (!(await readFeatures()).housing)
          return Response.json(
            { error: "Boende är avstängt." },
            { status: 409 }
          )
        const parsed = body.safeParse(await request.json().catch(() => null))
        if (!parsed.success)
          return Response.json(
            { error: `Fel format: ${z.prettifyError(parsed.error)}` },
            { status: 400 }
          )
        try {
          return Response.json(await syncSheet(parsed.data.tabs))
        } catch (error) {
          console.error("Sheet sync failed", error)
          return Response.json(
            { error: "Synken misslyckades." },
            { status: 500 }
          )
        }
      },
    },
  },
})
