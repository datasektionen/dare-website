import { normalizeKey } from "./names"
import type { HouseFacts } from "./types"

/*
 * SkiStar's booking PDFs ("Dähliehuset Åre Torg 424, Åre By … BOENDEDETALJER
 * Lägenhet på 52 kvm med plats för 4 personer …") describe apartments whose
 * listing we can't link to. This reads the useful part from their text. The
 * door code (PORTKOD) is never copied out of the PDF.
 */

export type Booking = {
  /** The apartment's name from the PDF's title. */
  title: string | null
  details: string
  address: string | null
  facts: HouseFacts
}

const NUMBERS: Record<string, number> = {
  en: 1,
  ett: 1,
  två: 2,
  tva: 2,
  tre: 3,
  fyra: 4,
  fem: 5,
  sex: 6,
}

/** Joins lines broken mid-sentence, keeping paragraphs. */
function unwrap(text: string) {
  return text
    .split("\n")
    .map((line) => line.trim())
    .reduce((out, line) => {
      if (!line) return `${out}\n`
      // New paragraph when the previous line ended a sentence and this one
      // starts one, or for labels like "Övrigt:".
      const breaks = /[.!:]$/.test(out) && /^[A-ZÅÄÖ]/.test(line)
      return out ? `${out}${breaks ? "\n" : " "}${line}` : line
    }, "")
    .replace(/\n{2,}/g, "\n")
    .trim()
}

export function readBooking(text: string): Booking {
  const title =
    text
      .split("\n")
      .map((l) => l.trim())
      .find((l) => /,\s*[^,]+$/.test(l) && !/välkommen/i.test(l))
      ?.replace(/,\s*[^,]+$/, "")
      .trim() ?? null
  const start = text.search(/BOENDEDETALJER/i)
  const end = text.search(/VID ANKOMST/i)
  const section =
    start >= 0
      ? text.slice(
          start + "BOENDEDETALJER".length,
          end > start ? end : undefined
        )
      : text
  const lines = section
    .split("\n")
    .filter((l) => !/PORTKOD|portkod|dörrkod/i.test(l))
  const address =
    lines
      .find((l) => /^\s*Adress:/i.test(l))
      ?.replace(/^\s*Adress:\s*/i, "")
      .trim() || null
  const details = unwrap(
    lines.filter((l) => !/^\s*Adress:/i.test(l)).join("\n")
  )

  const size = section.match(/(\d+)\s*kvm/i)?.[1]
  const capacity = section.match(/plats för ([\d\s+]+?) personer/i)?.[1]
  const bedroomsWord = section.match(
    /\b(\d+|en|ett|två|tva|tre|fyra|fem|sex)\s+sovrum/i
  )?.[1]
  const lift = section.match(/(\d+)\s*m\s+till\s+(?:skid)?lift/i)?.[1]
  const bedrooms = bedroomsWord
    ? (NUMBERS[bedroomsWord.toLowerCase()] ?? Number(bedroomsWord))
    : null

  return {
    title,
    details,
    address,
    facts: {
      size: size ? Number(size) : null,
      bedrooms: Number.isFinite(bedrooms) ? bedrooms : null,
      liftDistance: lift ? Number(lift) : null,
      capacity: capacity ? capacity.replace(/\s+/g, "") : null,
      ...readStay(text),
    },
  }
}

/** One line of text, without the PDF's line breaks. */
const flat = (text: string | undefined) =>
  text?.replace(/\s+/g, " ").trim() || null

/** A sentence starting with `start`, up to its full stop. */
const sentence = (text: string, start: string) =>
  flat(
    text.match(new RegExp(`${start}[\\s\\S]*?\\.(?=\\s+[A-ZÅÄÖ(•]|\\s*$)`))?.[0]
  )

/**
 * Arrival, keys and departure from the rest of the booking: when, where the
 * keys are picked up and handed back, map links and what to do before
 * leaving. Lines with a code are skipped.
 */
export function readStay(text: string): HouseFacts {
  const safe = text
    .split("\n")
    .filter((l) => !/PORTKOD|portkod|dörrkod|nyckelkod/i.test(l))
    .join("\n")
  const part = (from: RegExp, to?: RegExp) => {
    const start = safe.search(from)
    if (start < 0) return ""
    const rest = safe.slice(start)
    const end = to ? rest.slice(1).search(to) : -1
    return end >= 0 ? rest.slice(0, end + 1) : rest
  }
  const leaving = part(/VID AVRESA/i)
  const checkIn = safe.match(
    /Incheckning\s+(\d{4}-\d{2}-\d{2}\s+\d{1,2}[:.]\d{2})(?:\s*\(([^)]*)\))?/
  )
  const checkOut = safe.match(
    /Utcheckning\s+(\d{4}-\d{2}-\d{2}\s+\d{1,2}[:.]\d{2})/
  )
  const late = sentence(safe, "Vänligen meddela ankomst")
  const earlier = checkIn?.[2] ? `${flat(checkIn[2])}.` : null
  const phone = safe.match(/\(\+46\)\s?\d[\d ]{5,}\d/)?.[0]
  const stay = flat(
    part(/UNDER VISTELSEN/i, /Incheckning|VID AVRESA/i).replace(
      /UNDER VISTELSEN/i,
      ""
    )
  )
  const keyReturn = flat(
    leaving
      .match(
        /Nycklar lämnas[\s\S]*?(?=GOOGLE MAPS|Koordinater|Vid frågor|$)/i
      )?.[0]
      ?.replace(/\s*Adress:\s*/i, " Adress: ")
  )
  const tasks = [...leaving.matchAll(/•\s*([^\n•]+)/g)].map((m) => m[1].trim())
  const facts: HouseFacts = {
    checkIn: checkIn ? flat(checkIn[1]) : null,
    checkOut: checkOut ? flat(checkOut[1]) : null,
    keys: sentence(safe, "Nycklar hämtas"),
    keyReturn,
    mapUrl:
      safe.match(/MAPSLÄNK TILL DITT BOENDE\s*→?\s*(https?:\/\/\S+)/i)?.[1] ??
      null,
    returnMapUrl:
      safe.match(
        /MAPSLÄNK TILL UTCHECKNINGSPLATS\s*→?\s*(https?:\/\/\S+)/i
      )?.[1] ?? null,
    parking: sentence(safe, "En parkeringsplats"),
    cleaning: sentence(safe, "Avresestädning"),
    phone: phone ? phone.replace(/\(\+46\)\s?/, "+46 ").trim() : null,
    arrival: [late, earlier].filter(Boolean).join(" ") || null,
    stay,
    checkoutTasks: tasks.length ? tasks : undefined,
  }
  return Object.fromEntries(
    Object.entries(facts).filter(([, v]) => v != null)
  ) as HouseFacts
}

/**
 * Which house a booking belongs to, by the PDF's title or file name (e.g.
 * "Dähliehuset Åre Torg 424.pdf"). Only an exact name counts.
 */
export function matchBooking<T extends { name: string }>(
  houses: T[],
  ...names: (string | null)[]
): T | null {
  for (const name of names) {
    if (!name) continue
    const key = normalizeKey(name.replace(/\.pdf$/i, ""))
    const hit = houses.find((h) => normalizeKey(h.name) === key)
    if (hit) return hit
  }
  return null
}
