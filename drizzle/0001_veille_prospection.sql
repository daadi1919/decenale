CREATE TYPE "public"."lead_origin" AS ENUM('inbound', 'outbound');--> statement-breakpoint
CREATE TYPE "public"."veille_campaign_status" AS ENUM('draft', 'active', 'paused', 'disabled');--> statement-breakpoint
CREATE TYPE "public"."veille_job_status" AS ENUM('queued', 'running', 'paused', 'succeeded', 'failed', 'cancelled');--> statement-breakpoint
CREATE TYPE "public"."veille_job_type" AS ENUM('collect', 'sync', 'enrich', 'transfer');--> statement-breakpoint
ALTER TYPE "public"."form_type" ADD VALUE 'prospect';--> statement-breakpoint
ALTER TYPE "public"."lead_event_type" ADD VALUE 'veille_transfer';--> statement-breakpoint
CREATE TABLE "naf_codes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"nomenclature_id" uuid NOT NULL,
	"code" text NOT NULL,
	"label" text NOT NULL,
	"level" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "naf_correspondences" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"from_code_id" uuid NOT NULL,
	"to_code_id" uuid NOT NULL,
	"kind" text,
	"note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "naf_nomenclatures" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"key" text NOT NULL,
	"label" text NOT NULL,
	"source_url" text,
	"notes" text DEFAULT '' NOT NULL,
	"imported_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "naf_nomenclatures_key_unique" UNIQUE("key")
);
--> statement-breakpoint
CREATE TABLE "veille_campaign_groups" (
	"campaign_id" uuid NOT NULL,
	"group_id" uuid NOT NULL,
	CONSTRAINT "veille_campaign_groups_campaign_id_group_id_pk" PRIMARY KEY("campaign_id","group_id")
);
--> statement-breakpoint
CREATE TABLE "veille_campaign_naf" (
	"campaign_id" uuid NOT NULL,
	"naf_code_id" uuid NOT NULL,
	CONSTRAINT "veille_campaign_naf_campaign_id_naf_code_id_pk" PRIMARY KEY("campaign_id","naf_code_id")
);
--> statement-breakpoint
CREATE TABLE "veille_campaigns" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"status" "veille_campaign_status" DEFAULT 'draft' NOT NULL,
	"priority_id" uuid,
	"criteria" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"sources" text[] DEFAULT '{}'::text[] NOT NULL,
	"event_types" text[] DEFAULT '{}'::text[] NOT NULL,
	"schedule" jsonb,
	"enrichment" jsonb,
	"last_run_at" timestamp with time zone,
	"last_success_at" timestamp with time zone,
	"next_run_at" timestamp with time zone,
	"created_by_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "veille_campaigns_name_unique" UNIQUE("name")
);
--> statement-breakpoint
CREATE TABLE "veille_companies" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"siren" text NOT NULL,
	"name" text,
	"commercial_name" text,
	"enseigne" text,
	"sigle" text,
	"legal_form_code" text,
	"legal_form_label" text,
	"capital_amount" numeric(18, 2),
	"capital_currency" text,
	"naf_code" text,
	"naf_label" text,
	"naf_nomenclature" text,
	"main_activity" text,
	"declared_activities" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"creation_date" date,
	"registration_date" date,
	"activity_start_date" date,
	"admin_status" text,
	"head_siret" text,
	"address" text,
	"postal_code" text,
	"city" text,
	"city_code" text,
	"department" text,
	"region" text,
	"workforce_range" text,
	"is_sole_proprietor" boolean,
	"diffusion_status" text,
	"prospecting_opt_out" boolean DEFAULT false NOT NULL,
	"opt_out_reason" text,
	"sources" text[] DEFAULT '{}'::text[] NOT NULL,
	"first_detected_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_synced_at" timestamp with time zone,
	"enrichment_status" text DEFAULT 'none' NOT NULL,
	"qualification_status" text DEFAULT 'unqualified' NOT NULL,
	"score" integer,
	"score_manual" boolean DEFAULT false NOT NULL,
	"priority_id" uuid,
	"notes" text DEFAULT '' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "veille_companies_siren_unique" UNIQUE("siren")
);
--> statement-breakpoint
CREATE TABLE "veille_company_campaigns" (
	"company_id" uuid NOT NULL,
	"campaign_id" uuid NOT NULL,
	"first_matched_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_matched_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "veille_company_campaigns_company_id_campaign_id_pk" PRIMARY KEY("company_id","campaign_id")
);
--> statement-breakpoint
CREATE TABLE "veille_company_history" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"field" text NOT NULL,
	"old_value" text,
	"new_value" text,
	"source_key" text NOT NULL,
	"user_id" uuid,
	"changed_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "veille_contacts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"establishment_id" uuid,
	"kind" text NOT NULL,
	"value" text NOT NULL,
	"normalized_value" text NOT NULL,
	"scope" text DEFAULT 'company' NOT NULL,
	"contact_label" text,
	"source_key" text NOT NULL,
	"source_url" text,
	"discovered_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_verified_at" timestamp with time zone,
	"confidence" integer,
	"verification_status" text DEFAULT 'unverified' NOT NULL,
	"manual" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "veille_enrichment_attempts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"job_id" uuid,
	"attempt_number" integer NOT NULL,
	"source_key" text NOT NULL,
	"status" text NOT NULL,
	"found" jsonb,
	"error" text,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "veille_enrichment_states" (
	"company_id" uuid PRIMARY KEY NOT NULL,
	"campaign_id" uuid,
	"plan" jsonb NOT NULL,
	"status" text DEFAULT 'scheduled' NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"next_attempt_at" timestamp with time zone,
	"last_attempt_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "veille_establishments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"siret" text NOT NULL,
	"company_id" uuid NOT NULL,
	"siren" text NOT NULL,
	"is_head" boolean DEFAULT false NOT NULL,
	"kind" text,
	"name" text,
	"enseigne" text,
	"address" text,
	"postal_code" text,
	"city" text,
	"city_code" text,
	"department" text,
	"naf_code" text,
	"creation_date" date,
	"admin_status" text,
	"diffusion_status" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "veille_establishments_siret_unique" UNIQUE("siret")
);
--> statement-breakpoint
CREATE TABLE "veille_event_campaigns" (
	"event_id" uuid NOT NULL,
	"campaign_id" uuid NOT NULL,
	CONSTRAINT "veille_event_campaigns_event_id_campaign_id_pk" PRIMARY KEY("event_id","campaign_id")
);
--> statement-breakpoint
CREATE TABLE "veille_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"establishment_siret" text,
	"type" text NOT NULL,
	"effective_date" date,
	"publication_date" date,
	"detected_at" timestamp with time zone DEFAULT now() NOT NULL,
	"source_key" text NOT NULL,
	"source_ref" text,
	"source_url" text,
	"dedup_key" text NOT NULL,
	"old_values" jsonb,
	"new_values" jsonb,
	"summary" text,
	"processing_status" text DEFAULT 'new' NOT NULL,
	"priority_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "veille_events_dedup_key_unique" UNIQUE("dedup_key")
);
--> statement-breakpoint
CREATE TABLE "veille_group_naf" (
	"group_id" uuid NOT NULL,
	"naf_code_id" uuid NOT NULL,
	CONSTRAINT "veille_group_naf_group_id_naf_code_id_pk" PRIMARY KEY("group_id","naf_code_id")
);
--> statement-breakpoint
CREATE TABLE "veille_groups" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "veille_groups_name_unique" UNIQUE("name")
);
--> statement-breakpoint
CREATE TABLE "veille_job_logs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"job_id" uuid,
	"level" text DEFAULT 'info' NOT NULL,
	"source_key" text,
	"message" text NOT NULL,
	"data" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "veille_jobs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"type" "veille_job_type" NOT NULL,
	"status" "veille_job_status" DEFAULT 'queued' NOT NULL,
	"campaign_id" uuid,
	"company_id" uuid,
	"payload" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"progress" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"result" jsonb,
	"error" text,
	"attempts" integer DEFAULT 0 NOT NULL,
	"max_attempts" integer DEFAULT 1 NOT NULL,
	"run_after" timestamp with time zone DEFAULT now() NOT NULL,
	"locked_by" text,
	"locked_until" timestamp with time zone,
	"heartbeat_at" timestamp with time zone,
	"dedup_key" text,
	"trigger" text DEFAULT 'manual' NOT NULL,
	"created_by_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"started_at" timestamp with time zone,
	"finished_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "veille_mandates" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"person_id" uuid NOT NULL,
	"company_id" uuid NOT NULL,
	"role" text,
	"role_code" text,
	"role_key" text NOT NULL,
	"start_date" date,
	"end_date" date,
	"status" text DEFAULT 'unknown' NOT NULL,
	"source_key" text NOT NULL,
	"last_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "veille_opportunities" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"reference" text NOT NULL,
	"company_id" uuid NOT NULL,
	"event_id" uuid,
	"campaign_id" uuid,
	"score" integer,
	"priority_id" uuid,
	"status_id" uuid,
	"notes" text DEFAULT '' NOT NULL,
	"transfer_status" text DEFAULT 'not_transferred' NOT NULL,
	"lead_id" uuid,
	"transferred_at" timestamp with time zone,
	"transferred_by_id" uuid,
	"created_by_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "veille_opportunities_reference_unique" UNIQUE("reference")
);
--> statement-breakpoint
CREATE TABLE "veille_opportunity_statuses" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"label" text NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	"closed" boolean DEFAULT false NOT NULL,
	"color" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "veille_opportunity_statuses_label_unique" UNIQUE("label")
);
--> statement-breakpoint
CREATE TABLE "veille_people" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"last_name" text,
	"first_names" text,
	"denomination" text,
	"legal_siren" text,
	"dedup_key" text NOT NULL,
	"sources" text[] DEFAULT '{}'::text[] NOT NULL,
	"prospecting_opt_out" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "veille_priorities" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"label" text NOT NULL,
	"rank" integer DEFAULT 0 NOT NULL,
	"color" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "veille_priorities_label_unique" UNIQUE("label")
);
--> statement-breakpoint
CREATE TABLE "veille_scoring_criteria" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"condition" jsonb NOT NULL,
	"weight" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "veille_scoring_thresholds" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"min_score" integer NOT NULL,
	"priority_id" uuid NOT NULL,
	"qualifies" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "veille_scoring_thresholds_min_score_unique" UNIQUE("min_score")
);
--> statement-breakpoint
CREATE TABLE "veille_source_usage" (
	"source_key" text NOT NULL,
	"day" date NOT NULL,
	"requests" integer DEFAULT 0 NOT NULL,
	"errors" integer DEFAULT 0 NOT NULL,
	"results" integer DEFAULT 0 NOT NULL,
	"duration_ms" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "veille_source_usage_source_key_day_pk" PRIMARY KEY("source_key","day")
);
--> statement-breakpoint
CREATE TABLE "veille_sources" (
	"key" text PRIMARY KEY NOT NULL,
	"connector" text NOT NULL,
	"name" text NOT NULL,
	"enabled" boolean DEFAULT false NOT NULL,
	"config" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"credentials" text,
	"last_sync_at" timestamp with time zone,
	"last_success_at" timestamp with time zone,
	"last_error" text,
	"last_error_at" timestamp with time zone,
	"request_count" integer DEFAULT 0 NOT NULL,
	"error_count" integer DEFAULT 0 NOT NULL,
	"result_count" integer DEFAULT 0 NOT NULL,
	"quota" jsonb,
	"last_test_at" timestamp with time zone,
	"last_test_ok" boolean,
	"last_test_message" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "veille_sync_states" (
	"campaign_id" uuid NOT NULL,
	"source_key" text NOT NULL,
	"initial_done" boolean DEFAULT false NOT NULL,
	"watermark" text,
	"last_run_at" timestamp with time zone,
	"last_success_at" timestamp with time zone,
	"last_error" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "veille_sync_states_campaign_id_source_key_pk" PRIMARY KEY("campaign_id","source_key")
);
--> statement-breakpoint
CREATE TABLE "veille_watched_naf" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"naf_code_id" uuid NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"note" text DEFAULT '' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "veille_watched_naf_naf_code_id_unique" UNIQUE("naf_code_id")
);
--> statement-breakpoint
CREATE TABLE "veille_workers" (
	"id" text PRIMARY KEY NOT NULL,
	"mode" text NOT NULL,
	"hostname" text,
	"version" text,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_heartbeat_at" timestamp with time zone DEFAULT now() NOT NULL,
	"jobs_processed" integer DEFAULT 0 NOT NULL,
	"last_error" text
);
--> statement-breakpoint
ALTER TABLE "leads" ALTER COLUMN "form_key" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "leads" ALTER COLUMN "consent_text" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "leads" ALTER COLUMN "consent_at" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "leads" ADD COLUMN "origin" "lead_origin" DEFAULT 'inbound' NOT NULL;--> statement-breakpoint
ALTER TABLE "naf_codes" ADD CONSTRAINT "naf_codes_nomenclature_id_naf_nomenclatures_id_fk" FOREIGN KEY ("nomenclature_id") REFERENCES "public"."naf_nomenclatures"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "naf_correspondences" ADD CONSTRAINT "naf_correspondences_from_code_id_naf_codes_id_fk" FOREIGN KEY ("from_code_id") REFERENCES "public"."naf_codes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "naf_correspondences" ADD CONSTRAINT "naf_correspondences_to_code_id_naf_codes_id_fk" FOREIGN KEY ("to_code_id") REFERENCES "public"."naf_codes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "veille_campaign_groups" ADD CONSTRAINT "veille_campaign_groups_campaign_id_veille_campaigns_id_fk" FOREIGN KEY ("campaign_id") REFERENCES "public"."veille_campaigns"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "veille_campaign_groups" ADD CONSTRAINT "veille_campaign_groups_group_id_veille_groups_id_fk" FOREIGN KEY ("group_id") REFERENCES "public"."veille_groups"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "veille_campaign_naf" ADD CONSTRAINT "veille_campaign_naf_campaign_id_veille_campaigns_id_fk" FOREIGN KEY ("campaign_id") REFERENCES "public"."veille_campaigns"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "veille_campaign_naf" ADD CONSTRAINT "veille_campaign_naf_naf_code_id_naf_codes_id_fk" FOREIGN KEY ("naf_code_id") REFERENCES "public"."naf_codes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "veille_campaigns" ADD CONSTRAINT "veille_campaigns_priority_id_veille_priorities_id_fk" FOREIGN KEY ("priority_id") REFERENCES "public"."veille_priorities"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "veille_campaigns" ADD CONSTRAINT "veille_campaigns_created_by_id_users_id_fk" FOREIGN KEY ("created_by_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "veille_companies" ADD CONSTRAINT "veille_companies_priority_id_veille_priorities_id_fk" FOREIGN KEY ("priority_id") REFERENCES "public"."veille_priorities"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "veille_company_campaigns" ADD CONSTRAINT "veille_company_campaigns_company_id_veille_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."veille_companies"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "veille_company_campaigns" ADD CONSTRAINT "veille_company_campaigns_campaign_id_veille_campaigns_id_fk" FOREIGN KEY ("campaign_id") REFERENCES "public"."veille_campaigns"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "veille_company_history" ADD CONSTRAINT "veille_company_history_company_id_veille_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."veille_companies"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "veille_company_history" ADD CONSTRAINT "veille_company_history_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "veille_contacts" ADD CONSTRAINT "veille_contacts_company_id_veille_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."veille_companies"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "veille_contacts" ADD CONSTRAINT "veille_contacts_establishment_id_veille_establishments_id_fk" FOREIGN KEY ("establishment_id") REFERENCES "public"."veille_establishments"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "veille_enrichment_attempts" ADD CONSTRAINT "veille_enrichment_attempts_company_id_veille_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."veille_companies"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "veille_enrichment_attempts" ADD CONSTRAINT "veille_enrichment_attempts_job_id_veille_jobs_id_fk" FOREIGN KEY ("job_id") REFERENCES "public"."veille_jobs"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "veille_enrichment_states" ADD CONSTRAINT "veille_enrichment_states_company_id_veille_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."veille_companies"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "veille_enrichment_states" ADD CONSTRAINT "veille_enrichment_states_campaign_id_veille_campaigns_id_fk" FOREIGN KEY ("campaign_id") REFERENCES "public"."veille_campaigns"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "veille_establishments" ADD CONSTRAINT "veille_establishments_company_id_veille_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."veille_companies"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "veille_event_campaigns" ADD CONSTRAINT "veille_event_campaigns_event_id_veille_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."veille_events"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "veille_event_campaigns" ADD CONSTRAINT "veille_event_campaigns_campaign_id_veille_campaigns_id_fk" FOREIGN KEY ("campaign_id") REFERENCES "public"."veille_campaigns"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "veille_events" ADD CONSTRAINT "veille_events_company_id_veille_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."veille_companies"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "veille_events" ADD CONSTRAINT "veille_events_priority_id_veille_priorities_id_fk" FOREIGN KEY ("priority_id") REFERENCES "public"."veille_priorities"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "veille_group_naf" ADD CONSTRAINT "veille_group_naf_group_id_veille_groups_id_fk" FOREIGN KEY ("group_id") REFERENCES "public"."veille_groups"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "veille_group_naf" ADD CONSTRAINT "veille_group_naf_naf_code_id_naf_codes_id_fk" FOREIGN KEY ("naf_code_id") REFERENCES "public"."naf_codes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "veille_job_logs" ADD CONSTRAINT "veille_job_logs_job_id_veille_jobs_id_fk" FOREIGN KEY ("job_id") REFERENCES "public"."veille_jobs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "veille_jobs" ADD CONSTRAINT "veille_jobs_campaign_id_veille_campaigns_id_fk" FOREIGN KEY ("campaign_id") REFERENCES "public"."veille_campaigns"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "veille_jobs" ADD CONSTRAINT "veille_jobs_company_id_veille_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."veille_companies"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "veille_jobs" ADD CONSTRAINT "veille_jobs_created_by_id_users_id_fk" FOREIGN KEY ("created_by_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "veille_mandates" ADD CONSTRAINT "veille_mandates_person_id_veille_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."veille_people"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "veille_mandates" ADD CONSTRAINT "veille_mandates_company_id_veille_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."veille_companies"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "veille_opportunities" ADD CONSTRAINT "veille_opportunities_company_id_veille_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."veille_companies"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "veille_opportunities" ADD CONSTRAINT "veille_opportunities_event_id_veille_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."veille_events"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "veille_opportunities" ADD CONSTRAINT "veille_opportunities_campaign_id_veille_campaigns_id_fk" FOREIGN KEY ("campaign_id") REFERENCES "public"."veille_campaigns"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "veille_opportunities" ADD CONSTRAINT "veille_opportunities_priority_id_veille_priorities_id_fk" FOREIGN KEY ("priority_id") REFERENCES "public"."veille_priorities"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "veille_opportunities" ADD CONSTRAINT "veille_opportunities_status_id_veille_opportunity_statuses_id_fk" FOREIGN KEY ("status_id") REFERENCES "public"."veille_opportunity_statuses"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "veille_opportunities" ADD CONSTRAINT "veille_opportunities_lead_id_leads_id_fk" FOREIGN KEY ("lead_id") REFERENCES "public"."leads"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "veille_opportunities" ADD CONSTRAINT "veille_opportunities_transferred_by_id_users_id_fk" FOREIGN KEY ("transferred_by_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "veille_opportunities" ADD CONSTRAINT "veille_opportunities_created_by_id_users_id_fk" FOREIGN KEY ("created_by_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "veille_people" ADD CONSTRAINT "veille_people_company_id_veille_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."veille_companies"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "veille_scoring_thresholds" ADD CONSTRAINT "veille_scoring_thresholds_priority_id_veille_priorities_id_fk" FOREIGN KEY ("priority_id") REFERENCES "public"."veille_priorities"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "veille_sync_states" ADD CONSTRAINT "veille_sync_states_campaign_id_veille_campaigns_id_fk" FOREIGN KEY ("campaign_id") REFERENCES "public"."veille_campaigns"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "veille_watched_naf" ADD CONSTRAINT "veille_watched_naf_naf_code_id_naf_codes_id_fk" FOREIGN KEY ("naf_code_id") REFERENCES "public"."naf_codes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "naf_codes_nomenclature_code_uq" ON "naf_codes" USING btree ("nomenclature_id","code");--> statement-breakpoint
CREATE INDEX "naf_codes_code_idx" ON "naf_codes" USING btree ("code");--> statement-breakpoint
CREATE UNIQUE INDEX "naf_corr_uq" ON "naf_correspondences" USING btree ("from_code_id","to_code_id");--> statement-breakpoint
CREATE INDEX "naf_corr_to_idx" ON "naf_correspondences" USING btree ("to_code_id");--> statement-breakpoint
CREATE INDEX "veille_companies_naf_idx" ON "veille_companies" USING btree ("naf_code");--> statement-breakpoint
CREATE INDEX "veille_companies_postal_idx" ON "veille_companies" USING btree ("postal_code");--> statement-breakpoint
CREATE INDEX "veille_companies_dept_idx" ON "veille_companies" USING btree ("department");--> statement-breakpoint
CREATE INDEX "veille_companies_creation_idx" ON "veille_companies" USING btree ("creation_date");--> statement-breakpoint
CREATE INDEX "veille_companies_detected_idx" ON "veille_companies" USING btree ("first_detected_at");--> statement-breakpoint
CREATE INDEX "veille_company_campaigns_campaign_idx" ON "veille_company_campaigns" USING btree ("campaign_id");--> statement-breakpoint
CREATE INDEX "veille_company_history_company_idx" ON "veille_company_history" USING btree ("company_id");--> statement-breakpoint
CREATE UNIQUE INDEX "veille_contacts_uq" ON "veille_contacts" USING btree ("company_id","kind","normalized_value");--> statement-breakpoint
CREATE INDEX "veille_contacts_kind_idx" ON "veille_contacts" USING btree ("kind");--> statement-breakpoint
CREATE INDEX "veille_enrichment_attempts_company_idx" ON "veille_enrichment_attempts" USING btree ("company_id");--> statement-breakpoint
CREATE INDEX "veille_establishments_company_idx" ON "veille_establishments" USING btree ("company_id");--> statement-breakpoint
CREATE INDEX "veille_events_company_idx" ON "veille_events" USING btree ("company_id");--> statement-breakpoint
CREATE INDEX "veille_events_type_idx" ON "veille_events" USING btree ("type");--> statement-breakpoint
CREATE INDEX "veille_events_detected_idx" ON "veille_events" USING btree ("detected_at");--> statement-breakpoint
CREATE INDEX "veille_job_logs_job_idx" ON "veille_job_logs" USING btree ("job_id");--> statement-breakpoint
CREATE INDEX "veille_job_logs_created_idx" ON "veille_job_logs" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "veille_jobs_status_run_idx" ON "veille_jobs" USING btree ("status","run_after");--> statement-breakpoint
CREATE INDEX "veille_jobs_created_idx" ON "veille_jobs" USING btree ("created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "veille_jobs_active_dedup_uq" ON "veille_jobs" USING btree ("dedup_key") WHERE "veille_jobs"."status" in ('queued', 'running', 'paused') and "veille_jobs"."dedup_key" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "veille_mandates_uq" ON "veille_mandates" USING btree ("person_id","role_key");--> statement-breakpoint
CREATE INDEX "veille_mandates_company_idx" ON "veille_mandates" USING btree ("company_id");--> statement-breakpoint
CREATE UNIQUE INDEX "veille_opportunities_event_uq" ON "veille_opportunities" USING btree ("company_id","event_id") WHERE "veille_opportunities"."event_id" is not null;--> statement-breakpoint
CREATE INDEX "veille_opportunities_company_idx" ON "veille_opportunities" USING btree ("company_id");--> statement-breakpoint
CREATE INDEX "veille_opportunities_status_idx" ON "veille_opportunities" USING btree ("status_id");--> statement-breakpoint
CREATE INDEX "veille_opportunities_lead_idx" ON "veille_opportunities" USING btree ("lead_id");--> statement-breakpoint
CREATE UNIQUE INDEX "veille_people_uq" ON "veille_people" USING btree ("company_id","dedup_key");--> statement-breakpoint
CREATE INDEX "leads_origin_idx" ON "leads" USING btree ("origin");--> statement-breakpoint
CREATE INDEX "leads_siren_idx" ON "leads" USING btree ("siren");