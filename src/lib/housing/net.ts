/*
 * Talking to the server over a bad connection: which failures are worth
 * another try (no answer, or the proxy's error page while the site
 * restarts), and what to tell people instead of a stack trace or HTML.
 */

/** What the server says when the session has run out. */
export const LOGGED_OUT = "Du är inte inloggad."

const FETCH_FAILED =
  /failed to fetch|networkerror|network request failed|load failed|fetch failed|network connection was lost|internet connection appears to be offline/i
const PROXY_PAGE =
  /^\s*<|bad gateway|service unavailable|gateway time-?out|invariant failed/i
const NOT_PROSE = /^\s*[<[{]/

/** No answer from the server: offline, timed out, or the site restarting. */
export function isNetworkError(error: unknown): boolean {
  if (typeof navigator !== "undefined" && navigator.onLine === false)
    return true
  if (!(error instanceof Error)) return false
  if (error.name === "TimeoutError" || error.name === "AbortError") return true
  if (error instanceof TypeError && FETCH_FAILED.test(error.message))
    return true
  return PROXY_PAGE.test(error.message)
}

export function isLoggedOut(error: unknown) {
  return error instanceof Error && error.message === LOGGED_OUT
}

/** A sentence for a toast. */
export function errorText(error: unknown, fallback = "Det gick inte.") {
  if (isNetworkError(error))
    return "Ingen kontakt med servern. Försök igen om en stund."
  if (
    error instanceof Error &&
    error.message &&
    error.message.length < 200 &&
    !NOT_PROSE.test(error.message)
  )
    return error.message
  return fallback
}

/** Stops waiting for an answer after a while (it may still have arrived). */
export function patience(ms = 20_000): AbortSignal | undefined {
  return typeof AbortSignal !== "undefined" && "timeout" in AbortSignal
    ? AbortSignal.timeout(ms)
    : undefined
}
