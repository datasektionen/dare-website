import { createFileRoute } from "@tanstack/react-router"
import { eq } from "drizzle-orm"
import { extractText, getDocumentProxy } from "unpdf"
import { db } from "@/db"
import { housingDocuments, housingHouses } from "@/db/schema"
import { housingAdmin } from "@/lib/housing/access.server"
import { broadcast, readHouses, record } from "@/lib/housing/board.server"
import { matchBooking, readBooking } from "@/lib/housing/booking"

/**
 * Upload SkiStar's booking PDFs (or other files) for houses. Each PDF is
 * read for the apartment's details and attached to its house: the one given
 * as `houseId`, or the one named in the PDF or its file name.
 */

const MAX_SIZE = 5 * 1024 * 1024

export type UploadResult = {
  filename: string
  houseId: number | null
  houseName: string | null
  /** Why it wasn't attached. */
  error?: string
}

async function pdfText(bytes: Uint8Array) {
  try {
    const pdf = await getDocumentProxy(bytes)
    const { text } = await extractText(pdf, { mergePages: true })
    return text
  } catch {
    return ""
  }
}

export const Route = createFileRoute("/api/boende/documents")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const user = await housingAdmin()
        if (user instanceof Response) return user
        const form = await request.formData().catch(() => null)
        if (!form) return new Response(null, { status: 400 })
        const houseId = Number(form.get("houseId")) || null
        const files = form
          .getAll("files")
          .filter((f): f is File => typeof f === "object" && "arrayBuffer" in f)
        const houses = await db
          .select({ id: housingHouses.id, name: housingHouses.name })
          .from(housingHouses)
        const actor = { kthid: user.kthid, name: user.name }
        const results: UploadResult[] = []

        for (const file of files) {
          const filename = file.name.slice(0, 200)
          if (file.size > MAX_SIZE) {
            results.push({
              filename,
              houseId: null,
              houseName: null,
              error: "Filen är större än 5 MB.",
            })
            continue
          }
          const bytes = new Uint8Array(await file.arrayBuffer())
          const isPdf =
            file.type === "application/pdf" || /\.pdf$/i.test(filename)
          const booking = isPdf
            ? readBooking(await pdfText(bytes.slice()))
            : null
          const house = houseId
            ? houses.find((h) => h.id === houseId)
            : matchBooking(houses, booking?.title ?? null, filename)
          if (!house) {
            results.push({
              filename,
              houseId: null,
              houseName: null,
              error: "Hittade inget boende med det namnet.",
            })
            continue
          }
          const version = await db.transaction(async (tx) => {
            await tx.insert(housingDocuments).values({
              houseId: house.id,
              filename,
              contentType: isPdf
                ? "application/pdf"
                : file.type || "application/octet-stream",
              size: file.size,
              content: Buffer.from(bytes),
              uploadedBy: user.kthid,
            })
            const [current] = await tx
              .select()
              .from(housingHouses)
              .where(eq(housingHouses.id, house.id))
            if (booking?.details) {
              // Fill in what's missing; never overwrite what staben typed.
              const facts = { ...current.facts }
              for (const [key, value] of Object.entries(booking.facts))
                if (value != null && facts[key as keyof typeof facts] == null)
                  Object.assign(facts, { [key]: value })
              await tx
                .update(housingHouses)
                .set({
                  details: current.details || booking.details,
                  address: current.address || booking.address,
                  facts,
                  updatedAt: new Date(),
                })
                .where(eq(housingHouses.id, house.id))
            }
            return record(
              tx,
              actor,
              "document",
              `Bifogade ${filename} till ${house.name}`,
              { house: house.id }
            )
          })
          const [updated] = await readHouses([house.id])
          await broadcast({
            version,
            by: actor,
            kind: "document",
            summary: `Bifogade ${filename} till ${house.name}`,
            upsert: { houses: [updated] },
          })
          results.push({ filename, houseId: house.id, houseName: house.name })
        }
        return Response.json(results)
      },
    },
  },
})
