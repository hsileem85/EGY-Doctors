-- EGY Doctors development schema only: NO database records or credentials.
-- Run only against a NEW EMPTY development database. Not a production migration.

BEGIN;

SET LOCAL standard_conforming_strings = on;

SET LOCAL search_path = public, pg_catalog;

CREATE SCHEMA IF NOT EXISTS public;

CREATE EXTENSION IF NOT EXISTS "pgcrypto" WITH SCHEMA public;

CREATE TYPE public."post_type" AS ENUM ('article', 'tip', 'video');

CREATE SEQUENCE public."admin_notifications_id_seq" AS integer INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1 NO CYCLE;

CREATE SEQUENCE public."appointment_reminder_deliveries_id_seq" AS integer INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1 NO CYCLE;

CREATE SEQUENCE public."appointments_id_seq" AS integer INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1 NO CYCLE;

CREATE SEQUENCE public."areas_id_seq" AS integer INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1 NO CYCLE;

CREATE SEQUENCE public."center_clinics_id_seq" AS integer INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1 NO CYCLE;

CREATE SEQUENCE public."cities_id_seq" AS integer INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1 NO CYCLE;

CREATE SEQUENCE public."clinics_id_seq" AS integer INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1 NO CYCLE;

CREATE SEQUENCE public."doctor_follows_id_seq" AS integer INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1 NO CYCLE;

CREATE SEQUENCE public."doctors_id_seq" AS integer INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1 NO CYCLE;

CREATE SEQUENCE public."magazine_post_comments_id_seq" AS integer INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1 NO CYCLE;

CREATE SEQUENCE public."magazine_post_likes_id_seq" AS integer INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1 NO CYCLE;

CREATE SEQUENCE public."magazine_posts_id_seq" AS integer INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1 NO CYCLE;

CREATE SEQUENCE public."medical_centers_id_seq" AS integer INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1 NO CYCLE;

CREATE SEQUENCE public."notifications_id_seq" AS integer INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1 NO CYCLE;

CREATE SEQUENCE public."password_reset_tokens_id_seq" AS integer INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1 NO CYCLE;

CREATE SEQUENCE public."payments_id_seq" AS integer INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1 NO CYCLE;

CREATE SEQUENCE public."push_subscriptions_id_seq" AS integer INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1 NO CYCLE;

CREATE SEQUENCE public."reviews_id_seq" AS integer INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1 NO CYCLE;

CREATE SEQUENCE public."services_id_seq" AS integer INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1 NO CYCLE;

CREATE SEQUENCE public."specialties_id_seq" AS integer INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1 NO CYCLE;

CREATE SEQUENCE public."tenant_uploads_id_seq" AS integer INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1 NO CYCLE;

CREATE SEQUENCE public."users_id_seq" AS integer INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1 NO CYCLE;

CREATE SEQUENCE public."vouchers_id_seq" AS integer INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1 NO CYCLE;

CREATE TABLE public."admin_notifications" (
  "id" integer DEFAULT nextval('admin_notifications_id_seq'::regclass) NOT NULL,
  "type" text NOT NULL,
  "title" text NOT NULL,
  "body" text NOT NULL,
  "user_id" integer,
  "is_read" boolean DEFAULT false NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE public."appointment_reminder_deliveries" (
  "id" integer DEFAULT nextval('appointment_reminder_deliveries_id_seq'::regclass) NOT NULL,
  "appointment_id" integer NOT NULL,
  "kind" text NOT NULL,
  "delivered_at" timestamp with time zone DEFAULT now(),
  "status" text DEFAULT 'sent'::text NOT NULL,
  "attempt_count" integer DEFAULT 0 NOT NULL,
  "next_attempt_at" timestamp with time zone DEFAULT now() NOT NULL,
  "claimed_at" timestamp with time zone,
  "last_error" text
);

CREATE TABLE public."appointments" (
  "id" integer DEFAULT nextval('appointments_id_seq'::regclass) NOT NULL,
  "doctor_id" integer NOT NULL,
  "clinic_id" integer,
  "patient_user_id" integer,
  "patient_name" character varying(255) NOT NULL,
  "patient_phone" character varying(50) NOT NULL,
  "appointment_date" date NOT NULL,
  "appointment_time" character varying(20) NOT NULL,
  "status" text DEFAULT 'pending'::text NOT NULL,
  "notes" text,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  "is_follow_up" boolean DEFAULT false NOT NULL,
  "fee_charged" integer,
  "completed_at" timestamp with time zone,
  "visit_completion_requested_at" timestamp with time zone,
  "patient_confirmed_at" timestamp with time zone,
  "review_reminder_enabled" boolean DEFAULT false NOT NULL,
  "patient_confirmation_required" boolean DEFAULT false NOT NULL,
  "visit_dispute_reason" text,
  "visit_dispute_explanation" text,
  "visit_disputed_at" timestamp with time zone,
  "visit_dispute_resolved_at" timestamp with time zone,
  "visit_dispute_resolved_by" integer,
  "visit_dispute_resolution" text,
  "visit_dispute_resolution_notes" text
);

CREATE TABLE public."areas" (
  "id" integer DEFAULT nextval('areas_id_seq'::regclass) NOT NULL,
  "city_id" integer NOT NULL,
  "name" character varying(100) NOT NULL,
  "display_order" integer DEFAULT 0 NOT NULL,
  "is_active" character varying(10) DEFAULT 'true'::character varying NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  "name_ar" character varying(100) NOT NULL
);

CREATE TABLE public."bank_accounts" (
  "id" uuid DEFAULT gen_random_uuid() NOT NULL,
  "owner_type" text NOT NULL,
  "owner_id" text NOT NULL,
  "account_holder_name" text NOT NULL,
  "bank_name" text NOT NULL,
  "account_number" text,
  "iban" text,
  "branch_name" text,
  "swift_code" text,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE public."center_clinics" (
  "id" integer DEFAULT nextval('center_clinics_id_seq'::regclass) NOT NULL,
  "medical_center_id" integer NOT NULL,
  "name" text NOT NULL,
  "specialty" text,
  "doctor_id" integer,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE public."cities" (
  "id" integer DEFAULT nextval('cities_id_seq'::regclass) NOT NULL,
  "name" character varying(100) NOT NULL,
  "display_order" integer DEFAULT 0 NOT NULL,
  "is_active" character varying(10) DEFAULT 'true'::character varying NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  "name_ar" character varying(100) NOT NULL
);

CREATE TABLE public."clinics" (
  "id" integer DEFAULT nextval('clinics_id_seq'::regclass) NOT NULL,
  "doctor_id" integer NOT NULL,
  "name_en" character varying(255) NOT NULL,
  "area_id" integer,
  "address" text,
  "map_url" text,
  "phone" character varying(50),
  "fee" integer,
  "lat" double precision,
  "lng" double precision,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  "name" character varying(255),
  "follow_up_days" integer DEFAULT 15,
  "follow_up_price" integer,
  "booking_confirmation_method" text DEFAULT 'automatic'::text NOT NULL,
  "schedule" text,
  "availability_period" text,
  "availability_from" date,
  "availability_to" date,
  "sessions_per_hour" integer,
  "accepted_payment_methods" text[] DEFAULT ARRAY['CASH'::text, 'CARD'::text, 'WALLET'::text] NOT NULL
);

CREATE TABLE public."doctor_follows" (
  "id" integer DEFAULT nextval('doctor_follows_id_seq'::regclass) NOT NULL,
  "follower_id" integer NOT NULL,
  "doctor_id" integer,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "medical_center_id" integer
);

CREATE TABLE public."doctors" (
  "id" integer DEFAULT nextval('doctors_id_seq'::regclass) NOT NULL,
  "user_id" integer NOT NULL,
  "name_en" character varying(255) NOT NULL,
  "specialty_id" integer,
  "city_id" integer,
  "area_id" integer,
  "clinic_address" text,
  "bio_en" text,
  "image" text,
  "fee" integer,
  "experience" integer,
  "license" character varying(100),
  "rating" double precision DEFAULT 0,
  "reviews" integer DEFAULT 0,
  "account_status" text DEFAULT 'incomplete'::text NOT NULL,
  "onboarding_status" text DEFAULT 'pending'::text NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  "name" character varying(255),
  "bio" text,
  "is_active" boolean DEFAULT true NOT NULL,
  "website_url" text,
  "facebook_url" text,
  "instagram_url" text,
  "tiktok_url" text,
  "youtube_url" text,
  "x_url" text,
  "subscription_status" text DEFAULT 'INACTIVE'::text NOT NULL,
  "subscription_plan" text DEFAULT 'SEMI_ANNUAL'::text NOT NULL,
  "subscription_end_date" timestamp with time zone,
  "is_trial_used" boolean DEFAULT false NOT NULL,
  "has_vezeeta_profile" boolean DEFAULT false NOT NULL,
  "affiliated_center_id" integer,
  "schedule" text,
  "availability_period" text,
  "availability_from" date,
  "availability_to" date,
  "sessions_per_hour" integer,
  "is_submitted_for_review" boolean DEFAULT false NOT NULL
);

CREATE TABLE public."magazine_post_comments" (
  "id" integer DEFAULT nextval('magazine_post_comments_id_seq'::regclass) NOT NULL,
  "post_id" integer NOT NULL,
  "user_id" integer NOT NULL,
  "user_name" character varying(255) NOT NULL,
  "text" text NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE public."magazine_post_likes" (
  "id" integer DEFAULT nextval('magazine_post_likes_id_seq'::regclass) NOT NULL,
  "post_id" integer NOT NULL,
  "user_id" integer NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE public."magazine_posts" (
  "id" integer DEFAULT nextval('magazine_posts_id_seq'::regclass) NOT NULL,
  "doctor_id" integer,
  "type" post_type NOT NULL,
  "title" character varying(500),
  "content" text,
  "media_url" character varying(2000),
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "shares_count" integer DEFAULT 0 NOT NULL,
  "medical_center_id" integer
);

CREATE TABLE public."medical_centers" (
  "id" integer DEFAULT nextval('medical_centers_id_seq'::regclass) NOT NULL,
  "user_id" integer NOT NULL,
  "name" text DEFAULT 'Medical Center'::text NOT NULL,
  "name_ar" text,
  "type" text DEFAULT 'clinic'::text NOT NULL,
  "phone" text,
  "address" text,
  "city_id" integer,
  "commercial_registration_number" text,
  "image" text,
  "bio" text,
  "bio_ar" text,
  "is_active" boolean DEFAULT true NOT NULL,
  "subscription_status" text DEFAULT 'INACTIVE'::text NOT NULL,
  "subscription_plan" text DEFAULT 'SEMI_ANNUAL'::text NOT NULL,
  "subscription_end_date" timestamp with time zone,
  "is_trial_used" boolean DEFAULT false NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  "sub_type" text,
  "is_approved" boolean DEFAULT false NOT NULL,
  "has_vezeeta_profile" boolean DEFAULT false NOT NULL,
  "website" text,
  "facebook" text,
  "instagram" text,
  "lat" double precision,
  "lng" double precision,
  "services" integer[],
  "slug" text,
  "custom_domain" text,
  "custom_domain_verified" boolean DEFAULT false NOT NULL,
  "custom_domain_verification_token" text,
  "tenant_settings" jsonb DEFAULT '{}'::jsonb NOT NULL
);

CREATE TABLE public."notifications" (
  "id" integer DEFAULT nextval('notifications_id_seq'::regclass) NOT NULL,
  "user_id" integer NOT NULL,
  "type" text DEFAULT 'new_post'::text NOT NULL,
  "title" text NOT NULL,
  "body" text NOT NULL,
  "data" jsonb,
  "is_read" boolean DEFAULT false NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE public."password_reset_tokens" (
  "id" integer DEFAULT nextval('password_reset_tokens_id_seq'::regclass) NOT NULL,
  "user_id" integer NOT NULL,
  "token" character varying(255) NOT NULL,
  "expires_at" timestamp with time zone NOT NULL,
  "used_at" timestamp with time zone,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE public."payments" (
  "id" integer DEFAULT nextval('payments_id_seq'::regclass) NOT NULL,
  "doctor_id" integer,
  "paymob_order_id" text,
  "paymob_transaction_id" text,
  "plan_type" text NOT NULL,
  "amount" double precision NOT NULL,
  "currency" text DEFAULT 'EGP'::text NOT NULL,
  "voucher_code" text,
  "status" text DEFAULT 'PENDING'::text NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "paid_at" timestamp with time zone,
  "medical_center_id" integer,
  "cashback_amount" double precision DEFAULT 0 NOT NULL,
  "escrow_owner_type" text,
  "escrow_owner_id" text,
  "escrowed_at" timestamp with time zone,
  "appointment_id" integer
);

CREATE TABLE public."push_subscriptions" (
  "id" integer DEFAULT nextval('push_subscriptions_id_seq'::regclass) NOT NULL,
  "user_id" integer NOT NULL,
  "endpoint" text NOT NULL,
  "p256dh" text NOT NULL,
  "auth" text NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE public."reviews" (
  "id" integer DEFAULT nextval('reviews_id_seq'::regclass) NOT NULL,
  "doctor_id" integer NOT NULL,
  "patient_user_id" integer,
  "patient_name" character varying(255) NOT NULL,
  "rating" integer NOT NULL,
  "text" text,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "appointment_id" integer
);

CREATE TABLE public."services" (
  "id" integer DEFAULT nextval('services_id_seq'::regclass) NOT NULL,
  "name" character varying(100) NOT NULL,
  "name_ar" character varying(100) NOT NULL,
  "display_order" integer DEFAULT 0 NOT NULL,
  "is_active" character varying(10) DEFAULT 'true'::character varying NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  "is_veterinary" boolean DEFAULT false NOT NULL
);

CREATE TABLE public."site_settings" (
  "key" text NOT NULL,
  "value" text NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE public."specialties" (
  "id" integer DEFAULT nextval('specialties_id_seq'::regclass) NOT NULL,
  "name" character varying(100) NOT NULL,
  "description" character varying(500),
  "display_order" integer DEFAULT 0 NOT NULL,
  "is_active" character varying(10) DEFAULT 'true'::character varying NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  "short_name" character varying(50),
  "name_ar" character varying(100) NOT NULL
);

CREATE TABLE public."system_settings" (
  "id" integer DEFAULT 1 NOT NULL,
  "deduction_type" text DEFAULT 'FIXED'::text NOT NULL,
  "deduction_value" numeric(14,2) DEFAULT 50 NOT NULL,
  "platform_share_percentage" numeric(5,2) DEFAULT 50 NOT NULL,
  "cashback_share_percentage" numeric(5,2) DEFAULT 50 NOT NULL,
  "min_doctor_wallet_balance" numeric(14,2) DEFAULT 50 NOT NULL,
  "subscription_model_enabled" boolean DEFAULT false NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  "review_prompt_delay_hours" integer DEFAULT 6 NOT NULL,
  "review_cashback_amount" numeric(14,2) DEFAULT 25 NOT NULL
);

CREATE TABLE public."tenant_uploads" (
  "id" integer DEFAULT nextval('tenant_uploads_id_seq'::regclass) NOT NULL,
  "medical_center_id" integer NOT NULL,
  "object_path" text NOT NULL,
  "kind" text NOT NULL,
  "content_type" text NOT NULL,
  "size" integer NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "status" text DEFAULT 'PENDING'::text NOT NULL
);

CREATE TABLE public."users" (
  "id" integer DEFAULT nextval('users_id_seq'::regclass) NOT NULL,
  "name" character varying(255) NOT NULL,
  "email" character varying(255),
  "phone" character varying(50) NOT NULL,
  "password_hash" text NOT NULL,
  "role" text DEFAULT 'patient'::text NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  "national_id" character varying(50),
  "syndicate_number" character varying(100),
  "name_ar" character varying(255),
  "is_active" boolean DEFAULT true NOT NULL,
  "assistant_clinic_id" integer,
  "assistant_doctor_id" integer,
  "site_language" text DEFAULT 'en'::text NOT NULL,
  "notification_language" text DEFAULT 'ar'::text NOT NULL,
  "notify_via_email" boolean DEFAULT true NOT NULL,
  "notify_via_sms" boolean DEFAULT false NOT NULL,
  "notify_via_whatsapp" boolean DEFAULT false NOT NULL,
  "push_new_posts" boolean DEFAULT true NOT NULL,
  "push_appointment_reminders" boolean DEFAULT true NOT NULL,
  "push_review_requests" boolean DEFAULT true NOT NULL,
  "push_wallet_alerts" boolean DEFAULT true NOT NULL
);

CREATE TABLE public."vouchers" (
  "id" integer DEFAULT nextval('vouchers_id_seq'::regclass) NOT NULL,
  "code" text NOT NULL,
  "discount_percentage" double precision DEFAULT 0 NOT NULL,
  "additional_free_days" integer DEFAULT 0 NOT NULL,
  "expiration_date" timestamp with time zone,
  "is_active" boolean DEFAULT true NOT NULL,
  "max_uses" integer,
  "current_uses" integer DEFAULT 0 NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE public."wallet_transactions" (
  "id" uuid DEFAULT gen_random_uuid() NOT NULL,
  "wallet_id" uuid NOT NULL,
  "type" text NOT NULL,
  "category" text NOT NULL,
  "amount" numeric(14,2) NOT NULL,
  "balance_post" numeric(14,2) NOT NULL,
  "reference_id" text,
  "description" text NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "pending_funds_post" numeric(14,2),
  "reserved_cashback_post" numeric(14,2)
);

CREATE TABLE public."wallets" (
  "id" uuid DEFAULT gen_random_uuid() NOT NULL,
  "owner_type" text NOT NULL,
  "owner_id" text NOT NULL,
  "balance" numeric(14,2) DEFAULT 0 NOT NULL,
  "pending_funds" numeric(14,2) DEFAULT 0 NOT NULL,
  "currency" text DEFAULT 'EGP'::text NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  "reserved_cashback" numeric(14,2) DEFAULT 0 NOT NULL
);

CREATE TABLE public."withdrawal_requests" (
  "id" uuid DEFAULT gen_random_uuid() NOT NULL,
  "doctor_user_id" text NOT NULL,
  "amount" numeric(14,2) NOT NULL,
  "bank_account_id" uuid NOT NULL,
  "status" text DEFAULT 'PENDING'::text NOT NULL,
  "admin_note" text,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  "completed_at" timestamp with time zone
);

ALTER SEQUENCE public."specialties_id_seq" OWNED BY public."specialties"."id";

ALTER SEQUENCE public."cities_id_seq" OWNED BY public."cities"."id";

ALTER SEQUENCE public."areas_id_seq" OWNED BY public."areas"."id";

ALTER SEQUENCE public."admin_notifications_id_seq" OWNED BY public."admin_notifications"."id";

ALTER SEQUENCE public."reviews_id_seq" OWNED BY public."reviews"."id";

ALTER SEQUENCE public."clinics_id_seq" OWNED BY public."clinics"."id";

ALTER SEQUENCE public."appointments_id_seq" OWNED BY public."appointments"."id";

ALTER SEQUENCE public."doctors_id_seq" OWNED BY public."doctors"."id";

ALTER SEQUENCE public."password_reset_tokens_id_seq" OWNED BY public."password_reset_tokens"."id";

ALTER SEQUENCE public."users_id_seq" OWNED BY public."users"."id";

ALTER SEQUENCE public."center_clinics_id_seq" OWNED BY public."center_clinics"."id";

ALTER SEQUENCE public."magazine_posts_id_seq" OWNED BY public."magazine_posts"."id";

ALTER SEQUENCE public."magazine_post_comments_id_seq" OWNED BY public."magazine_post_comments"."id";

ALTER SEQUENCE public."magazine_post_likes_id_seq" OWNED BY public."magazine_post_likes"."id";

ALTER SEQUENCE public."services_id_seq" OWNED BY public."services"."id";

ALTER SEQUENCE public."doctor_follows_id_seq" OWNED BY public."doctor_follows"."id";

ALTER SEQUENCE public."vouchers_id_seq" OWNED BY public."vouchers"."id";

ALTER SEQUENCE public."payments_id_seq" OWNED BY public."payments"."id";

ALTER SEQUENCE public."medical_centers_id_seq" OWNED BY public."medical_centers"."id";

ALTER SEQUENCE public."notifications_id_seq" OWNED BY public."notifications"."id";

ALTER SEQUENCE public."push_subscriptions_id_seq" OWNED BY public."push_subscriptions"."id";

ALTER SEQUENCE public."appointment_reminder_deliveries_id_seq" OWNED BY public."appointment_reminder_deliveries"."id";

ALTER SEQUENCE public."tenant_uploads_id_seq" OWNED BY public."tenant_uploads"."id";

ALTER TABLE public."admin_notifications" ADD CONSTRAINT "admin_notifications_pkey" PRIMARY KEY (id);

ALTER TABLE public."appointment_reminder_deliveries" ADD CONSTRAINT "appointment_reminder_deliveries_pkey" PRIMARY KEY (id);

ALTER TABLE public."appointments" ADD CONSTRAINT "appointments_pkey" PRIMARY KEY (id);

ALTER TABLE public."areas" ADD CONSTRAINT "areas_pkey" PRIMARY KEY (id);

ALTER TABLE public."bank_accounts" ADD CONSTRAINT "bank_accounts_pkey" PRIMARY KEY (id);

ALTER TABLE public."center_clinics" ADD CONSTRAINT "center_clinics_pkey" PRIMARY KEY (id);

ALTER TABLE public."cities" ADD CONSTRAINT "cities_name_unique" UNIQUE (name);

ALTER TABLE public."cities" ADD CONSTRAINT "cities_pkey" PRIMARY KEY (id);

ALTER TABLE public."clinics" ADD CONSTRAINT "clinics_pkey" PRIMARY KEY (id);

ALTER TABLE public."doctor_follows" ADD CONSTRAINT "doctor_follows_pkey" PRIMARY KEY (id);

ALTER TABLE public."doctors" ADD CONSTRAINT "doctors_pkey" PRIMARY KEY (id);

ALTER TABLE public."doctors" ADD CONSTRAINT "doctors_user_id_unique" UNIQUE (user_id);

ALTER TABLE public."magazine_post_comments" ADD CONSTRAINT "magazine_post_comments_pkey" PRIMARY KEY (id);

ALTER TABLE public."magazine_post_likes" ADD CONSTRAINT "magazine_post_likes_pkey" PRIMARY KEY (id);

ALTER TABLE public."magazine_posts" ADD CONSTRAINT "magazine_posts_pkey" PRIMARY KEY (id);

ALTER TABLE public."medical_centers" ADD CONSTRAINT "medical_centers_pkey" PRIMARY KEY (id);

ALTER TABLE public."medical_centers" ADD CONSTRAINT "medical_centers_user_id_key" UNIQUE (user_id);

ALTER TABLE public."notifications" ADD CONSTRAINT "notifications_pkey" PRIMARY KEY (id);

ALTER TABLE public."password_reset_tokens" ADD CONSTRAINT "password_reset_tokens_pkey" PRIMARY KEY (id);

ALTER TABLE public."password_reset_tokens" ADD CONSTRAINT "password_reset_tokens_token_unique" UNIQUE (token);

ALTER TABLE public."payments" ADD CONSTRAINT "payments_pkey" PRIMARY KEY (id);

ALTER TABLE public."payments" ADD CONSTRAINT "payments_status_check" CHECK ((status = ANY (ARRAY['PENDING'::text, 'PAID'::text, 'FAILED'::text, 'REFUND_PENDING'::text, 'REFUND_REQUESTED'::text, 'REFUNDED'::text, 'SETTLED'::text])));

ALTER TABLE public."push_subscriptions" ADD CONSTRAINT "push_subscriptions_endpoint_key" UNIQUE (endpoint);

ALTER TABLE public."push_subscriptions" ADD CONSTRAINT "push_subscriptions_pkey" PRIMARY KEY (id);

ALTER TABLE public."reviews" ADD CONSTRAINT "reviews_pkey" PRIMARY KEY (id);

ALTER TABLE public."services" ADD CONSTRAINT "services_name_key" UNIQUE (name);

ALTER TABLE public."services" ADD CONSTRAINT "services_pkey" PRIMARY KEY (id);

ALTER TABLE public."site_settings" ADD CONSTRAINT "site_settings_pkey" PRIMARY KEY (key);

ALTER TABLE public."specialties" ADD CONSTRAINT "specialties_name_unique" UNIQUE (name);

ALTER TABLE public."specialties" ADD CONSTRAINT "specialties_pkey" PRIMARY KEY (id);

ALTER TABLE public."system_settings" ADD CONSTRAINT "system_settings_pkey" PRIMARY KEY (id);

ALTER TABLE public."tenant_uploads" ADD CONSTRAINT "tenant_uploads_kind_check" CHECK ((kind = ANY (ARRAY['logo'::text, 'favicon'::text, 'font'::text])));

ALTER TABLE public."tenant_uploads" ADD CONSTRAINT "tenant_uploads_object_path_key" UNIQUE (object_path);

ALTER TABLE public."tenant_uploads" ADD CONSTRAINT "tenant_uploads_pkey" PRIMARY KEY (id);

ALTER TABLE public."tenant_uploads" ADD CONSTRAINT "tenant_uploads_status_check" CHECK ((status = ANY (ARRAY['PENDING'::text, 'ACTIVE'::text, 'REJECTED'::text])));

ALTER TABLE public."users" ADD CONSTRAINT "users_email_unique" UNIQUE (email);

ALTER TABLE public."users" ADD CONSTRAINT "users_phone_unique" UNIQUE (phone);

ALTER TABLE public."users" ADD CONSTRAINT "users_pkey" PRIMARY KEY (id);

ALTER TABLE public."vouchers" ADD CONSTRAINT "vouchers_code_key" UNIQUE (code);

ALTER TABLE public."vouchers" ADD CONSTRAINT "vouchers_pkey" PRIMARY KEY (id);

ALTER TABLE public."wallet_transactions" ADD CONSTRAINT "wallet_transactions_pkey" PRIMARY KEY (id);

ALTER TABLE public."wallets" ADD CONSTRAINT "wallets_pkey" PRIMARY KEY (id);

ALTER TABLE public."withdrawal_requests" ADD CONSTRAINT "withdrawal_requests_pkey" PRIMARY KEY (id);

ALTER TABLE public."admin_notifications" ADD CONSTRAINT "admin_notifications_user_id_users_id_fk" FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE;

ALTER TABLE public."appointment_reminder_deliveries" ADD CONSTRAINT "appointment_reminder_deliveries_appointment_id_fkey" FOREIGN KEY (appointment_id) REFERENCES appointments(id) ON DELETE CASCADE;

ALTER TABLE public."center_clinics" ADD CONSTRAINT "center_clinics_medical_center_id_fkey" FOREIGN KEY (medical_center_id) REFERENCES medical_centers(id) ON DELETE CASCADE;

ALTER TABLE public."doctor_follows" ADD CONSTRAINT "doctor_follows_doctor_id_doctors_id_fk" FOREIGN KEY (doctor_id) REFERENCES doctors(id) ON DELETE CASCADE;

ALTER TABLE public."doctor_follows" ADD CONSTRAINT "doctor_follows_follower_id_users_id_fk" FOREIGN KEY (follower_id) REFERENCES users(id) ON DELETE CASCADE;

ALTER TABLE public."doctors" ADD CONSTRAINT "doctors_affiliated_center_id_fkey" FOREIGN KEY (affiliated_center_id) REFERENCES medical_centers(id) ON DELETE SET NULL;

ALTER TABLE public."magazine_post_comments" ADD CONSTRAINT "magazine_post_comments_post_id_magazine_posts_id_fk" FOREIGN KEY (post_id) REFERENCES magazine_posts(id) ON DELETE CASCADE;

ALTER TABLE public."magazine_post_comments" ADD CONSTRAINT "magazine_post_comments_user_id_users_id_fk" FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE;

ALTER TABLE public."magazine_post_likes" ADD CONSTRAINT "magazine_post_likes_post_id_magazine_posts_id_fk" FOREIGN KEY (post_id) REFERENCES magazine_posts(id) ON DELETE CASCADE;

ALTER TABLE public."magazine_post_likes" ADD CONSTRAINT "magazine_post_likes_user_id_users_id_fk" FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE;

ALTER TABLE public."notifications" ADD CONSTRAINT "notifications_user_id_fkey" FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE;

ALTER TABLE public."push_subscriptions" ADD CONSTRAINT "push_subscriptions_user_id_fkey" FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE;

ALTER TABLE public."reviews" ADD CONSTRAINT "reviews_appointment_id_fkey" FOREIGN KEY (appointment_id) REFERENCES appointments(id) ON DELETE SET NULL;

ALTER TABLE public."tenant_uploads" ADD CONSTRAINT "tenant_uploads_medical_center_id_fkey" FOREIGN KEY (medical_center_id) REFERENCES medical_centers(id) ON DELETE CASCADE;

ALTER TABLE public."wallet_transactions" ADD CONSTRAINT "wallet_transactions_wallet_id_fkey" FOREIGN KEY (wallet_id) REFERENCES wallets(id) ON DELETE CASCADE;

ALTER TABLE public."withdrawal_requests" ADD CONSTRAINT "withdrawal_requests_bank_account_id_fkey" FOREIGN KEY (bank_account_id) REFERENCES bank_accounts(id);

CREATE UNIQUE INDEX appointment_reminder_appointment_kind_unique ON public.appointment_reminder_deliveries USING btree (appointment_id, kind);

CREATE INDEX appointments_completed_at_idx ON public.appointments USING btree (completed_at);

CREATE INDEX appointments_patient_status_idx ON public.appointments USING btree (patient_user_id, status);

CREATE UNIQUE INDEX bank_accounts_owner_unique ON public.bank_accounts USING btree (owner_type, owner_id);

CREATE UNIQUE INDEX doctor_follows_follower_doctor_idx ON public.doctor_follows USING btree (follower_id, doctor_id);

CREATE UNIQUE INDEX idx_payments_paymob_order_id ON public.payments USING btree (paymob_order_id) WHERE (paymob_order_id IS NOT NULL);

CREATE UNIQUE INDEX magazine_post_likes_post_user_idx ON public.magazine_post_likes USING btree (post_id, user_id);

CREATE INDEX medical_centers_custom_domain_lookup_idx ON public.medical_centers USING btree (custom_domain, custom_domain_verified);

CREATE UNIQUE INDEX medical_centers_custom_domain_unique ON public.medical_centers USING btree (custom_domain) WHERE (custom_domain IS NOT NULL);

CREATE UNIQUE INDEX medical_centers_slug_unique ON public.medical_centers USING btree (slug);

CREATE INDEX notifications_user_id_idx ON public.notifications USING btree (user_id);

CREATE INDEX notifications_user_unread_idx ON public.notifications USING btree (user_id, is_read) WHERE (is_read = false);

CREATE INDEX push_subscriptions_user_id_idx ON public.push_subscriptions USING btree (user_id);

CREATE UNIQUE INDEX reviews_appointment_id_unique ON public.reviews USING btree (appointment_id);

CREATE UNIQUE INDEX wallet_transactions_cashback_reserve_reference_unique ON public.wallet_transactions USING btree (wallet_id, reference_id) WHERE (category = 'CASHBACK_RESERVE'::text);

CREATE UNIQUE INDEX wallet_transactions_doctor_approval_gift_unique ON public.wallet_transactions USING btree (wallet_id, reference_id) WHERE ((category = 'ADMIN_GIFT'::text) AND (reference_id ~~ 'doctor-approval-gift:%'::text));

CREATE UNIQUE INDEX wallet_transactions_review_cashback_reference_unique ON public.wallet_transactions USING btree (wallet_id, reference_id) WHERE ((category = 'CASHBACK_REWARD'::text) AND (reference_id ~~ 'review:%'::text));

CREATE INDEX wallet_transactions_wallet_created_idx ON public.wallet_transactions USING btree (wallet_id, created_at DESC);

CREATE UNIQUE INDEX wallet_transactions_withdrawal_payout_unique ON public.wallet_transactions USING btree (wallet_id, reference_id) WHERE (category = 'WITHDRAWAL_PAYOUT'::text);

CREATE UNIQUE INDEX wallets_owner_type_owner_id_unique ON public.wallets USING btree (owner_type, owner_id);

COMMIT;
