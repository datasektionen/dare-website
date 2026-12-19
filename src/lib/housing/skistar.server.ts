import { normalizeKey } from "./names"
import type { SkistarFeature, SkistarInfo, SkistarStatus } from "./types"

/*
 * Photos and facts for the houses, from SkiStar's public catalog so nobody
 * has to tab out to each listing. A listing link ends in the apartment's id
 * (`…/grand-5-8873/`), which SkiStar's own page uses to load its details as
 * JSON. A link to a building's page only gives the building's photos and
 * description. Nothing here is stored as images: photos load from SkiStar.
 */

const ORIGIN = "https://www.skistar.com"
const HEADERS = {
  "User-Agent": "Mozilla/5.0 (compatible; dare-website boende)",
  Accept: "application/json, text/html",
}

/** SkiStar's criteria bits (from its catalog code). */
const CRITERIA: [number, SkistarFeature][] = [
  [8, "sauna"],
  [2, "fireplace"],
  [64, "dishwasher"],
  [16, "dryingCabinet"],
  [128, "balcony"],
  [1, "wifi"],
  [32, "doubleBed"],
  [16384, "carCharging"],
  [512, "closeToLift"],
]

function features(bits: number | null | undefined): SkistarFeature[] {
  if (!bits) return []
  return CRITERIA.filter(([bit]) => bits & bit).map(([, key]) => key)
}

/** The apartment's id at the end of a listing link, if there is one. */
export function accommodationId(url: string): number | null {
  try {
    const u = new URL(url)
    if (!/(^|\.)skistar\.com$/.test(u.hostname)) return null
    const id = u.pathname.match(/-(\d{3,})\/?$/)?.[1]
    return id ? Number(id) : null
  } catch {
    return null
  }
}

export function isSkistarUrl(url: string | null): url is string {
  if (!url) return false
  try {
    return /(^|\.)skistar\.com$/.test(new URL(url).hostname)
  } catch {
    return false
  }
}

async function get(url: string) {
  const res = await fetch(url, {
    headers: HEADERS,
    signal: AbortSignal.timeout(10_000),
  })
  if (!res.ok) throw new Error(`SkiStar answered ${res.status}`)
  return res
}

type Detail = {
  /** The listing's slug, e.g. "areparken-04". */
  Up?: string
  Images?: number[]
  BluePrintImages?: number[]
  AccommodationFacts?: { Label?: string; Text?: string }[]
  NumBedrooms?: number
  NumWC?: number
  NumShowers?: number
  MapSpot?: { Latitude?: number; Longitude?: number }
  SubAreaName?: string
  Name?: string
  B?: number
  Eb?: number
  S?: number
  D?: number
  Cr?: number
}

type SubArea = { n?: string; d?: string; ims?: number[]; c?: number }

/** SkiStar sends some labels with "?" for å, ä and ö. */
const clean = (text: string | undefined) =>
  text
    ?.replace(/N\?rmaste/g, "Närmaste")
    .replace(/m\?tesplats/g, "mötesplats")
    .replace(/\s+/g, " ")
    .trim() || null

/** The apartments a building's page lists: SkiStar's id and name. */
export function listedApartments(html: string) {
  const found = new Map<string, number>()
  for (const m of html.matchAll(/\{"Id":(\d+),"SubAreaId":\d+,"n":"([^"]+)"/g))
    found.set(m[2], Number(m[1]))
  return [...found].map(([name, id]) => ({ id, name }))
}

/** A building's name, description and photos, from its page. */
async function fetchBuilding(url: string) {
  return readBuilding(await (await get(url)).text())
}

function readBuilding(html: string) {
  const start = html.indexOf('"SubAreas":[')
  if (start < 0) return null
  // The first sub-area object, which is a flat JSON object.
  const from = html.indexOf("{", start)
  let depth = 0
  let end = from
  for (; end < html.length; end++) {
    if (html[end] === "{" || html[end] === "[") depth++
    else if (html[end] === "}" || html[end] === "]") depth--
    if (depth === 0) break
  }
  try {
    return JSON.parse(html.slice(from, end + 1)) as SubArea
  } catch {
    return null
  }
}

export type SkistarResult = {
  status: SkistarStatus
  info: SkistarInfo | null
  /** The apartment's own listing, when only its building's page was given. */
  listingUrl?: string
}

const sameName = (a: string, b: string) => normalizeKey(a) === normalizeKey(b)

/**
 * Fetches what SkiStar knows about the listing (or building) at `url`. For a
 * building's page, the apartment called `name` is looked for among the
 * apartments it lists, so a link to the building is enough when SkiStar
 * lists the apartment.
 */
export async function fetchSkistar(
  url: string | null,
  name?: string
): Promise<SkistarResult> {
  if (!isSkistarUrl(url)) return { status: "none", info: null }
  try {
    let id = accommodationId(url)
    let listingUrl: string | undefined
    let page: string | null = null
    if (!id && name) {
      page = await (await get(url)).text()
      id =
        listedApartments(page).find((a) => sameName(a.name, name))?.id ?? null
    }
    if (id) {
      const res = await get(
        `${ORIGIN}/_publicapi/catalog2/app/accommodationdetail/id?cultureName=sv&accommodationId=${id}&currencyId=1&arrivalDate=`
      )
      const d = (await res.json()) as Detail
      const buildingUrl = page ? url : url.replace(/[^/]+\/?$/, "")
      if (page && d.Up)
        listingUrl = `${buildingUrl.replace(/\/?$/, "/")}${d.Up}-${id}/`
      // The building's description isn't in the details; the page has it.
      const building = page
        ? readBuilding(page)
        : await fetchBuilding(buildingUrl).catch(() => null)
      return {
        status: "ok",
        listingUrl,
        info: {
          accommodationId: id,
          name: clean(d.Name),
          building: clean(d.SubAreaName) ?? clean(building?.n),
          description: clean(building?.d),
          images: d.Images ?? [],
          blueprints: d.BluePrintImages ?? [],
          bedrooms: d.NumBedrooms ?? null,
          toilets: d.NumWC ?? null,
          showers: d.NumShowers ?? null,
          beds: d.B ?? null,
          extraBeds: d.Eb ?? null,
          size: d.S || null,
          liftDistance: d.D ?? null,
          features: features(d.Cr),
          facts: (d.AccommodationFacts ?? [])
            .map((f) => ({
              label: clean(f.Label) ?? "",
              text: clean(f.Text) ?? "",
            }))
            .filter((f) => f.label && f.text),
          lat: d.MapSpot?.Latitude ?? null,
          lon: d.MapSpot?.Longitude ?? null,
        },
      }
    }
    const building = page ? readBuilding(page) : await fetchBuilding(url)
    if (!building) return { status: "failed", info: null }
    return {
      status: "building",
      info: {
        accommodationId: null,
        name: null,
        building: clean(building.n),
        description: clean(building.d),
        images: building.ims ?? [],
        blueprints: [],
        bedrooms: null,
        toilets: null,
        showers: null,
        beds: null,
        extraBeds: null,
        size: null,
        liftDistance: null,
        features: features(building.c),
        facts: [],
        lat: null,
        lon: null,
      },
    }
  } catch (error) {
    console.error("SkiStar fetch failed", url, error)
    return { status: "failed", info: null }
  }
}
