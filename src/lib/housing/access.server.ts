import { getAppSession } from "@/lib/auth/session.server"
import type { SessionUser } from "@/lib/auth/types"
import { readFeatures } from "@/lib/settings/features.server"

/**
 * For the board's plain API routes (live stream, cursors, files): the
 * signed-in admin, or the response to send instead.
 */
export async function housingAdmin(): Promise<SessionUser | Response> {
  const session = await getAppSession()
  const user = session.data.user
  if (!user) return new Response(null, { status: 401 })
  if (!user.isAdmin) return new Response(null, { status: 403 })
  if (!(await readFeatures()).housing)
    return new Response(null, { status: 409 })
  return user
}
