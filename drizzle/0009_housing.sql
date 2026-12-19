CREATE TABLE "housing_documents" (
	"id" serial PRIMARY KEY NOT NULL,
	"house_id" integer NOT NULL,
	"filename" text NOT NULL,
	"content_type" text NOT NULL,
	"size" integer NOT NULL,
	"content" "bytea" NOT NULL,
	"uploaded_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "housing_events" (
	"id" serial PRIMARY KEY NOT NULL,
	"at" timestamp with time zone DEFAULT now() NOT NULL,
	"by" text NOT NULL,
	"by_name" text NOT NULL,
	"kind" text NOT NULL,
	"summary" text NOT NULL,
	"data" jsonb DEFAULT '{}'::jsonb NOT NULL
);
--> statement-breakpoint
CREATE TABLE "housing_fields" (
	"id" serial PRIMARY KEY NOT NULL,
	"entity" text NOT NULL,
	"name" text NOT NULL,
	"kind" text NOT NULL,
	"options" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"color" text DEFAULT 'blue' NOT NULL,
	"on_card" boolean DEFAULT true NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "housing_houses" (
	"id" serial PRIMARY KEY NOT NULL,
	"code" text,
	"name" text NOT NULL,
	"building" text,
	"beds" integer DEFAULT 0 NOT NULL,
	"extra_beds" integer DEFAULT 0 NOT NULL,
	"url" text,
	"address" text,
	"details" text DEFAULT '' NOT NULL,
	"facts" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"notes" text DEFAULT '' NOT NULL,
	"fields" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"skistar" jsonb,
	"skistar_status" text DEFAULT 'pending' NOT NULL,
	"skistar_fetched_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "housing_people" (
	"id" serial PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"year" text DEFAULT '' NOT NULL,
	"house_id" integer,
	"kthid" text,
	"kthid_status" text,
	"kthid_candidates" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"wish_text" text DEFAULT '' NOT NULL,
	"responded_at" timestamp with time zone,
	"notes" text DEFAULT '' NOT NULL,
	"fields" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"tags" text[] DEFAULT '{}'::text[] NOT NULL,
	"bundle" integer,
	"placed_at" timestamp with time zone,
	"placed_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "housing_reviews" (
	"id" serial PRIMARY KEY NOT NULL,
	"house_id" integer NOT NULL,
	"kthid" text NOT NULL,
	"name" text NOT NULL,
	"rating" smallint,
	"text" text DEFAULT '' NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "housing_wishes" (
	"id" serial PRIMARY KEY NOT NULL,
	"person_id" integer NOT NULL,
	"raw" text DEFAULT '' NOT NULL,
	"target_id" integer,
	"status" text DEFAULT 'open' NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "site_settings" ADD COLUMN "housing_enabled" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "housing_documents" ADD CONSTRAINT "housing_documents_house_id_housing_houses_id_fk" FOREIGN KEY ("house_id") REFERENCES "public"."housing_houses"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "housing_people" ADD CONSTRAINT "housing_people_house_id_housing_houses_id_fk" FOREIGN KEY ("house_id") REFERENCES "public"."housing_houses"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "housing_reviews" ADD CONSTRAINT "housing_reviews_house_id_housing_houses_id_fk" FOREIGN KEY ("house_id") REFERENCES "public"."housing_houses"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "housing_wishes" ADD CONSTRAINT "housing_wishes_person_id_housing_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."housing_people"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "housing_wishes" ADD CONSTRAINT "housing_wishes_target_id_housing_people_id_fk" FOREIGN KEY ("target_id") REFERENCES "public"."housing_people"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "housing_documents_house_id_index" ON "housing_documents" USING btree ("house_id");--> statement-breakpoint
CREATE INDEX "housing_people_house_id_index" ON "housing_people" USING btree ("house_id");--> statement-breakpoint
CREATE INDEX "housing_people_bundle_index" ON "housing_people" USING btree ("bundle");--> statement-breakpoint
CREATE UNIQUE INDEX "housing_reviews_house_id_kthid_index" ON "housing_reviews" USING btree ("house_id","kthid");--> statement-breakpoint
CREATE INDEX "housing_wishes_person_id_index" ON "housing_wishes" USING btree ("person_id");--> statement-breakpoint
CREATE INDEX "housing_wishes_target_id_index" ON "housing_wishes" USING btree ("target_id");