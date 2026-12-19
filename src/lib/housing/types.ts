/*
 * Boende (housing placement): the board's shapes, shared by the server and
 * the browser.
 */

export type FieldValue = boolean | number | string | null
/** Values of staben's own fields, keyed by field id. */
export type FieldValues = Record<string, FieldValue>

/**
 * `pending`: not fetched yet. `ok`: the apartment's own listing. `building`:
 * only the building's page was linked, so photos are the building's.
 * `failed`: SkiStar didn't answer. `none`: no SkiStar link.
 */
export type SkistarStatus = "pending" | "ok" | "building" | "failed" | "none"

/** What we know from SkiStar about a house. */
export type SkistarInfo = {
  /** SkiStar's id for the apartment; null when only the building is known. */
  accommodationId: number | null
  name: string | null
  /** The building or area, e.g. "Dähliehuset Åre Torg". */
  building: string | null
  /** The building's description. */
  description: string | null
  /** Photo ids (see `skistarImage`). */
  images: number[]
  /** Floor plans. */
  blueprints: number[]
  bedrooms: number | null
  toilets: number | null
  showers: number | null
  beds: number | null
  extraBeds: number | null
  /** Square metres. */
  size: number | null
  /** Metres to the nearest lift. */
  liftDistance: number | null
  /** Keys of `SKISTAR_FEATURES`. */
  features: SkistarFeature[]
  facts: { label: string; text: string }[]
  lat: number | null
  lon: number | null
}

export const SKISTAR_FEATURES = {
  sauna: "Bastu",
  fireplace: "Kamin",
  dishwasher: "Diskmaskin",
  dryingCabinet: "Torkskåp",
  balcony: "Balkong",
  wifi: "Wifi",
  doubleBed: "Dubbelsäng",
  carCharging: "Laddstolpe",
  closeToLift: "Nära lift",
} as const
export type SkistarFeature = keyof typeof SKISTAR_FEATURES

/** Facts known without SkiStar's listing (from a booking PDF or typed in). */
export type HouseFacts = {
  size?: number | null
  bedrooms?: number | null
  liftDistance?: number | null
  /** "plats för 2+2 personer", as the booking says it. */
  capacity?: string | null
  /** From the booking PDF: "2027-01-17 16:00". */
  checkIn?: string | null
  checkOut?: string | null
  /** Where the keys are picked up, and handed back. */
  keys?: string | null
  keyReturn?: string | null
  /** Google Maps links to the apartment and to where the keys go back. */
  mapUrl?: string | null
  returnMapUrl?: string | null
  parking?: string | null
  cleaning?: string | null
  /** The landlord's phone number for questions and late arrivals. */
  phone?: string | null
  /** Late arrival, quiet hours and the like, as the booking says them. */
  arrival?: string | null
  stay?: string | null
  /** What to do before leaving. */
  checkoutTasks?: string[]
  /** Other columns from staben's list of houses ("Husdjursförbud: Ja"). */
  info?: { label: string; text: string }[]
}

export type HouseDocument = { id: number; filename: string; size: number }

export type House = {
  id: number
  code: string | null
  name: string
  building: string | null
  beds: number
  extraBeds: number
  url: string | null
  address: string | null
  details: string
  facts: HouseFacts
  documents: HouseDocument[]
  notes: string
  fields: FieldValues
  skistar: SkistarInfo | null
  skistarStatus: SkistarStatus
}

export type KthidStatus = "auto" | "confirmed" | "none"

export type FaceCandidate = { kthid: string; name: string; yearTag?: string }

export type Person = {
  id: number
  name: string
  year: string
  houseId: number | null
  kthid: string | null
  kthidStatus: KthidStatus | null
  kthidCandidates: FaceCandidate[]
  wishText: string
  /** ISO time of their latest form answer, if any. */
  respondedAt: string | null
  notes: string
  fields: FieldValues
  /** Staben's labels, like a friend group's name ("NLG", "DKM"). */
  tags: string[]
  /**
   * People linked to always live together (a couple, best friends) share
   * this number; moving one moves them all. Null when not linked.
   */
  bundle: number | null
  placedBy: string | null
}

export type WishStatus = "auto" | "confirmed" | "open" | "ignored"

export type Wish = {
  id: number
  personId: number
  raw: string
  targetId: number | null
  status: WishStatus
  position: number
}

export type FieldEntity = "house" | "person"
export type FieldKind = "bool" | "number" | "choice" | "text"

export type Field = {
  id: number
  entity: FieldEntity
  name: string
  kind: FieldKind
  options: string[]
  color: MarkerColor
  onCard: boolean
  position: number
}

/** Colours staben can give fields (and that collaborators get). */
export const MARKER_COLORS = [
  "blue",
  "green",
  "red",
  "black",
  "wood",
  "violet",
  "teal",
  "amber",
] as const
export type MarkerColor = (typeof MARKER_COLORS)[number]

/** Someone's stars and words on a house. */
export type Review = {
  id: number
  houseId: number
  kthid: string
  name: string
  /** 1–5, or null for just a comment. */
  rating: number | null
  text: string
  updatedAt: string
}

export type Board = {
  /** Id of the latest change; patches with a higher one are newer. */
  version: number
  houses: House[]
  people: Person[]
  wishes: Wish[]
  fields: Field[]
  reviews: Review[]
}

export type Actor = { kthid: string; name: string }

/** One change to the board, sent to everyone looking at it. */
export type BoardPatch = {
  version: number
  by: Actor
  kind: string
  summary: string
  upsert?: {
    houses?: House[]
    people?: Person[]
    wishes?: Wish[]
    fields?: Field[]
    reviews?: Review[]
  }
  remove?: {
    houses?: number[]
    people?: number[]
    wishes?: number[]
    fields?: number[]
    reviews?: number[]
  }
  /** Too big to patch (an import): everyone fetches the board again. */
  reload?: boolean
}

/**
 * Where someone's pointer is, relative to an element both screens have
 * (`house:12`, `person:5`, `pool`…), since everyone's layout differs.
 */
export type CursorSpot = { anchor: string; x: number; y: number }

/** Someone with the board open (one per browser tab). */
export type Presence = {
  id: string
  kthid: string
  name: string
  color: MarkerColor
  cursor: CursorSpot | null
  /** People they're dragging right now. */
  dragging: number[] | null
  /** The anchor they're dragging over. */
  over: string | null
  /** The person or house they have open. */
  focus: string | null
  /** Which view they're in. */
  view: BoardViewName | null
  /** What they're typing next to their cursor (cursor chat). */
  say: string | null
  at: number
}

export const BOARD_VIEWS = ["street", "map", "list"] as const
export type BoardViewName = (typeof BOARD_VIEWS)[number]

/** Reactions anyone can send flying from their cursor. */
export const EMOTES = [
  "fire",
  "heart",
  "clap",
  "thumbs",
  "eyes",
  "party",
] as const
export type Emote = (typeof EMOTES)[number]

/** A moment shown to everyone: a reaction, or a ping at a spot. */
export type Flare = {
  id: string
  tab: string
  kthid: string
  name: string
  color: MarkerColor
  kind: "emote" | "ping"
  emote: Emote | null
  spot: CursorSpot
}

/** What the live stream sends. */
export type LiveMessage =
  | { type: "hello"; version: number; presences: Presence[]; you: string }
  | { type: "patch"; patch: BoardPatch }
  | { type: "presence"; presence: Presence }
  | { type: "leave"; id: string }
  | { type: "flare"; flare: Flare }

export type HistoryEntry = {
  id: number
  at: string
  by: string
  byName: string
  kind: string
  summary: string
  /** Moves can be undone. */
  undoable: boolean
}
