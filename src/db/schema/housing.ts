import { sql } from "drizzle-orm"
import {
  type AnyPgColumn,
  boolean,
  customType,
  index,
  integer,
  jsonb,
  pgTable,
  serial,
  smallint,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core"
import type {
  FaceCandidate,
  FieldValues,
  HouseFacts,
  SkistarInfo,
  SkistarStatus,
} from "@/lib/housing/types"

/*
 * Boende: placing everyone going on dÅre into the rented apartments, by hand
 * and together. Names and wishes come from staben's own sheets (imported in
 * the dashboard, never committed). Participants agreed to their answers being
 * stored until 30 January 2027, so everything here can be deleted at once.
 */

/** An apartment (usually a SkiStar listing) with a number of beds. */
export const housingHouses = pgTable("housing_houses", {
  id: serial().primaryKey(),
  /** SkiStar's own number, e.g. ADD533. */
  code: text(),
  name: text().notNull(),
  /** The building or area it's in, for grouping (from SkiStar when known). */
  building: text(),
  /** Ordinary beds. */
  beds: integer().notNull().default(0),
  /** Extra beds (sofa beds and the like): "4 + 1" is 4 beds and 1 extra. */
  extraBeds: integer().notNull().default(0),
  /** The SkiStar listing (or the building's page). */
  url: text(),
  address: text(),
  /** About the apartment, e.g. read from SkiStar's booking PDF. */
  details: text().notNull().default(""),
  /** Facts that override SkiStar's (from a booking PDF, or typed in). */
  facts: jsonb().$type<HouseFacts>().notNull().default({}),
  notes: text().notNull().default(""),
  /** Values of staben's own fields, by field id. */
  fields: jsonb().$type<FieldValues>().notNull().default({}),
  /** Photos and facts fetched from SkiStar. */
  skistar: jsonb().$type<SkistarInfo>(),
  skistarStatus: text().$type<SkistarStatus>().notNull().default("pending"),
  skistarFetchedAt: timestamp({ withTimezone: true }),
  createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
})

/** Someone going on the trip. `houseId` is where they've been placed. */
export const housingPeople = pgTable(
  "housing_people",
  {
    id: serial().primaryKey(),
    name: text().notNull(),
    /** Year as written in the sign-up, e.g. "D-23" or "International student". */
    year: text().notNull().default(""),
    houseId: integer().references((): AnyPgColumn => housingHouses.id, {
      onDelete: "set null",
    }),
    /** KTH id, for the face from rfinger. */
    kthid: text(),
    /**
     * How `kthid` was set: `auto` matched on name by the computer (worth a
     * glance), `confirmed` by a person, `none` known to have no match.
     */
    kthidStatus: text({ enum: ["auto", "confirmed", "none"] }),
    /** Possible KTH accounts found by name, for picking the right face. */
    kthidCandidates: jsonb().$type<FaceCandidate[]>().notNull().default([]),
    /** "Andra önskemål" from the form, as written. */
    wishText: text().notNull().default(""),
    /** When their (latest) form answer was sent. */
    respondedAt: timestamp({ withTimezone: true }),
    notes: text().notNull().default(""),
    fields: jsonb().$type<FieldValues>().notNull().default({}),
    /** Staben's labels, like a friend group's name ("NLG"). */
    tags: text().array().notNull().default(sql`'{}'::text[]`),
    /** People who always live together share this number (see Person). */
    bundle: integer(),
    placedAt: timestamp({ withTimezone: true }),
    placedBy: text(),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index().on(t.houseId), index().on(t.bundle)]
)

/**
 * Someone a person wants to live with. `raw` is what they wrote in the form;
 * `targetId` the person it was matched to, if any.
 */
export const housingWishes = pgTable(
  "housing_wishes",
  {
    id: serial().primaryKey(),
    personId: integer()
      .notNull()
      .references(() => housingPeople.id, { onDelete: "cascade" }),
    /** As written in the form; empty for wishes added in the dashboard. */
    raw: text().notNull().default(""),
    targetId: integer().references(() => housingPeople.id, {
      onDelete: "set null",
    }),
    /**
     * `auto`: the name matched exactly. `confirmed`: a person chose the
     * match. `open`: not matched yet. `ignored`: not a person (a group name,
     * a joke, someone not going).
     */
    status: text({ enum: ["auto", "confirmed", "open", "ignored"] })
      .notNull()
      .default("open"),
    position: integer().notNull().default(0),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index().on(t.personId), index().on(t.targetId)]
)

/** Staben's own attributes on houses or people. */
export const housingFields = pgTable("housing_fields", {
  id: serial().primaryKey(),
  entity: text({ enum: ["house", "person"] }).notNull(),
  name: text().notNull(),
  kind: text({ enum: ["bool", "number", "choice", "text"] }).notNull(),
  /** The choices, for `choice` fields. */
  options: jsonb().$type<string[]>().notNull().default([]),
  /** One of the board's marker colours. */
  color: text().notNull().default("blue"),
  /** Shown as a chip on the cards (otherwise only in details and lists). */
  onCard: boolean().notNull().default(true),
  position: integer().notNull().default(0),
  createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
})

/** Everything done on the board, newest last. Moves can be undone from it. */
export const housingEvents = pgTable("housing_events", {
  id: serial().primaryKey(),
  at: timestamp({ withTimezone: true }).notNull().defaultNow(),
  by: text().notNull(),
  byName: text().notNull(),
  kind: text().notNull(),
  /** One line in Swedish, e.g. "Flyttade Ada Lovelace till Grand 5". */
  summary: text().notNull(),
  data: jsonb().$type<Record<string, unknown>>().notNull().default({}),
})

const bytea = customType<{ data: Buffer; driverData: Buffer }>({
  dataType: () => "bytea",
})

/**
 * Files attached to a house, like SkiStar's booking PDF (which also has the
 * door code, so it's only ever served to admins).
 */
export const housingDocuments = pgTable(
  "housing_documents",
  {
    id: serial().primaryKey(),
    houseId: integer()
      .notNull()
      .references(() => housingHouses.id, { onDelete: "cascade" }),
    filename: text().notNull(),
    contentType: text().notNull(),
    size: integer().notNull(),
    content: bytea().notNull(),
    uploadedBy: text().notNull(),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index().on(t.houseId)]
)

/** What someone in staben thinks of a house: stars and a line, one each. */
export const housingReviews = pgTable(
  "housing_reviews",
  {
    id: serial().primaryKey(),
    houseId: integer()
      .notNull()
      .references(() => housingHouses.id, { onDelete: "cascade" }),
    kthid: text().notNull(),
    name: text().notNull(),
    /** 1–5, or null for just a comment. */
    rating: smallint(),
    text: text().notNull().default(""),
    updatedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex().on(t.houseId, t.kthid)]
)

/**
 * The live link with staben's Google Sheet: per tab, what the last sync saw
 * (to apply only rows changed in the sheet), and for placements where each
 * person was agreed to live and what was last written back.
 */
export const housingSheet = pgTable("housing_sheet", {
  key: text().primaryKey(),
  state: jsonb().$type<Record<string, unknown>>().notNull().default({}),
  syncedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
})
