import { createFileRoute } from "@tanstack/react-router"
import { z } from "zod"
import { sheetAllowed, syncSheet } from "@/lib/housing/sheet.server"
import { readFeatures } from "@/lib/settings/features.server"

/**
 * The live link with staben's Google Sheet. The script in the sheet
 * (scripts/boende-sheet.gs) posts every tab here and writes back what it's
 * told. It signs in with the token made under Synka kalkylark on the board;
 * until there is one, this is off.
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

export const Route = createFileRoute("/api/boende/sheet")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const allowed = await sheetAllowed(request.headers.get("authorization"))
        if (allowed === null) return new Response(null, { status: 404 })
        if (!allowed) return new Response(null, { status: 401 })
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
