import { createFileRoute } from "@tanstack/react-router"
import { eq } from "drizzle-orm"
import { db } from "@/db"
import { housingDocuments } from "@/db/schema"
import { housingAdmin } from "@/lib/housing/access.server"
import { broadcast, readHouses, record } from "@/lib/housing/board.server"

/** A house's attached file (admins only: booking PDFs have door codes). */
export const Route = createFileRoute("/api/boende/documents/$id")({
  server: {
    handlers: {
      GET: async ({ params }) => {
        const user = await housingAdmin()
        if (user instanceof Response) return user
        const id = Number(params.id)
        if (!Number.isInteger(id) || id <= 0)
          return new Response(null, { status: 400 })
        const [doc] = await db
          .select()
          .from(housingDocuments)
          .where(eq(housingDocuments.id, id))
        if (!doc) return new Response(null, { status: 404 })
        return new Response(new Uint8Array(doc.content), {
          headers: {
            "Content-Type": doc.contentType,
            "Content-Disposition": `inline; filename*=UTF-8''${encodeURIComponent(doc.filename)}`,
            "Cache-Control": "private, no-store",
            "X-Content-Type-Options": "nosniff",
          },
        })
      },
      DELETE: async ({ params }) => {
        const user = await housingAdmin()
        if (user instanceof Response) return user
        const id = Number(params.id)
        if (!Number.isInteger(id) || id <= 0)
          return new Response(null, { status: 400 })
        const [gone] = await db
          .delete(housingDocuments)
          .where(eq(housingDocuments.id, id))
          .returning({ houseId: housingDocuments.houseId })
        if (!gone) return new Response(null, { status: 404 })
        const actor = { kthid: user.kthid, name: user.name }
        const version = await db.transaction((tx) =>
          record(tx, actor, "document", "Tog bort en bifogad fil", {
            house: gone.houseId,
          })
        )
        const [house] = await readHouses([gone.houseId])
        await broadcast({
          version,
          by: actor,
          kind: "document",
          summary: "Tog bort en bifogad fil",
          upsert: { houses: house ? [house] : [] },
        })
        return new Response(null, { status: 204 })
      },
    },
  },
})
