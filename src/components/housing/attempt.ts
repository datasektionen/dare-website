import { toast } from "sonner"
import { errorText } from "@/lib/housing/net"

/*
 * Calling the server from a button or a field: on failure, a toast that
 * says why in words (not a proxy's HTML page), and nothing thrown.
 */

/** The answer, or `undefined` if it failed. */
export async function run<T>(
  promise: Promise<T>,
  fallback = "Det gick inte."
): Promise<T | undefined> {
  try {
    return await promise
  } catch (error) {
    toast.error(errorText(error, fallback))
    return undefined
  }
}

/** Whether it was saved. */
export async function saved(promise: Promise<unknown>): Promise<boolean> {
  try {
    await promise
    return true
  } catch (error) {
    toast.error(errorText(error, "Kunde inte spara."), { id: "housing-save" })
    return false
  }
}
