-- Every table as it was in the live database on 2026-12-26. For new, empty databases only.



SET statement_timeout = 0;
SET lock_timeout = 0;
SET idle_in_transaction_session_timeout = 0;
SET client_encoding = 'UTF8';
SET standard_conforming_strings = on;
SELECT pg_catalog.set_config('search_path', '', false);
SET check_function_bodies = false;
SET xmloption = content;
SET client_min_messages = warning;
SET row_security = off;


CREATE SCHEMA IF NOT EXISTS "public";


ALTER SCHEMA "public" OWNER TO "pg_database_owner";


COMMENT ON SCHEMA "public" IS 'standard public schema';



CREATE OR REPLACE FUNCTION "public"."set_store_settings_updated_at"() RETURNS "trigger"
    LANGUAGE "plpgsql"
    AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;


ALTER FUNCTION "public"."set_store_settings_updated_at"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."set_updated_at"() RETURNS "trigger"
    LANGUAGE "plpgsql"
    AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$;


ALTER FUNCTION "public"."set_updated_at"() OWNER TO "postgres";

SET default_tablespace = '';

SET default_table_access_method = "heap";


CREATE TABLE IF NOT EXISTS "public"."about_us_story" (
    "id" integer NOT NULL,
    "description" "text" NOT NULL,
    "image_url" character varying(255),
    "last_updated_at" timestamp without time zone DEFAULT CURRENT_TIMESTAMP
);


ALTER TABLE "public"."about_us_story" OWNER TO "postgres";


CREATE SEQUENCE IF NOT EXISTS "public"."about_us_story_id_seq"
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


ALTER SEQUENCE "public"."about_us_story_id_seq" OWNER TO "postgres";


ALTER SEQUENCE "public"."about_us_story_id_seq" OWNED BY "public"."about_us_story"."id";



CREATE TABLE IF NOT EXISTS "public"."admins" (
    "id" bigint NOT NULL,
    "email" "text" NOT NULL,
    "password_hash" "text" NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL
);


ALTER TABLE "public"."admins" OWNER TO "postgres";


CREATE SEQUENCE IF NOT EXISTS "public"."admins_id_seq"
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


ALTER SEQUENCE "public"."admins_id_seq" OWNER TO "postgres";


ALTER SEQUENCE "public"."admins_id_seq" OWNED BY "public"."admins"."id";



CREATE TABLE IF NOT EXISTS "public"."announcement_bar" (
    "id" bigint NOT NULL,
    "message" "text" NOT NULL,
    "link_text" "text",
    "link_url" "text",
    "is_active" boolean DEFAULT true NOT NULL,
    "speed" integer DEFAULT 20 NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL
);


ALTER TABLE "public"."announcement_bar" OWNER TO "postgres";


CREATE SEQUENCE IF NOT EXISTS "public"."announcement_bar_id_seq"
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


ALTER SEQUENCE "public"."announcement_bar_id_seq" OWNER TO "postgres";


ALTER SEQUENCE "public"."announcement_bar_id_seq" OWNED BY "public"."announcement_bar"."id";



CREATE TABLE IF NOT EXISTS "public"."categories" (
    "id" integer NOT NULL,
    "name" "text" NOT NULL,
    "slug" "text" NOT NULL,
    "description" "text",
    "image_url" character varying(255),
    "sort_order" integer DEFAULT 0,
    "created_at" timestamp without time zone DEFAULT CURRENT_TIMESTAMP,
    "updated_at" timestamp without time zone DEFAULT CURRENT_TIMESTAMP,
    "status" "text" DEFAULT 'active'::"text" NOT NULL,
    CONSTRAINT "categories_status_check" CHECK (("status" = ANY (ARRAY['active'::"text", 'inactive'::"text"])))
);


ALTER TABLE "public"."categories" OWNER TO "postgres";


CREATE SEQUENCE IF NOT EXISTS "public"."categories_id_seq"
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


ALTER SEQUENCE "public"."categories_id_seq" OWNER TO "postgres";


ALTER SEQUENCE "public"."categories_id_seq" OWNED BY "public"."categories"."id";



CREATE TABLE IF NOT EXISTS "public"."contact_info" (
    "id" integer NOT NULL,
    "visit_store_lines" "text"[] DEFAULT '{}'::"text"[] NOT NULL,
    "email_lines" "text"[] DEFAULT '{}'::"text"[] NOT NULL,
    "phone_lines" "text"[] DEFAULT '{}'::"text"[] NOT NULL,
    "hours_lines" "text"[] DEFAULT '{}'::"text"[] NOT NULL,
    "updated_at" timestamp without time zone DEFAULT CURRENT_TIMESTAMP
);


ALTER TABLE "public"."contact_info" OWNER TO "postgres";


CREATE SEQUENCE IF NOT EXISTS "public"."contact_info_id_seq"
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


ALTER SEQUENCE "public"."contact_info_id_seq" OWNER TO "postgres";


ALTER SEQUENCE "public"."contact_info_id_seq" OWNED BY "public"."contact_info"."id";



CREATE TABLE IF NOT EXISTS "public"."contact_messages" (
    "id" integer NOT NULL,
    "name" "text" NOT NULL,
    "email" "text" NOT NULL,
    "phone" "text",
    "subject" "text" NOT NULL,
    "message" "text" NOT NULL,
    "created_at" timestamp without time zone DEFAULT CURRENT_TIMESTAMP
);


ALTER TABLE "public"."contact_messages" OWNER TO "postgres";


CREATE SEQUENCE IF NOT EXISTS "public"."contact_messages_id_seq"
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


ALTER SEQUENCE "public"."contact_messages_id_seq" OWNER TO "postgres";


ALTER SEQUENCE "public"."contact_messages_id_seq" OWNED BY "public"."contact_messages"."id";



CREATE TABLE IF NOT EXISTS "public"."coupons" (
    "id" bigint NOT NULL,
    "code" "text" NOT NULL,
    "discount_type" "text" NOT NULL,
    "discount_value" numeric(10,2) NOT NULL,
    "expiry_date" timestamp with time zone NOT NULL,
    "usage_limit" integer,
    "used_count" integer DEFAULT 0 NOT NULL,
    "status" "text" DEFAULT 'active'::"text" NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone,
    CONSTRAINT "coupons_discount_type_check" CHECK (("discount_type" = ANY (ARRAY['percentage'::"text", 'fixed'::"text"]))),
    CONSTRAINT "coupons_status_check" CHECK (("status" = ANY (ARRAY['active'::"text", 'inactive'::"text"])))
);


ALTER TABLE "public"."coupons" OWNER TO "postgres";


CREATE SEQUENCE IF NOT EXISTS "public"."coupons_id_seq"
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


ALTER SEQUENCE "public"."coupons_id_seq" OWNER TO "postgres";


ALTER SEQUENCE "public"."coupons_id_seq" OWNED BY "public"."coupons"."id";



CREATE TABLE IF NOT EXISTS "public"."customer_addresses" (
    "id" bigint NOT NULL,
    "customer_id" bigint NOT NULL,
    "label" "text",
    "full_name" "text" NOT NULL,
    "phone" "text" NOT NULL,
    "street" "text" NOT NULL,
    "house" "text",
    "apartment" "text",
    "city" "text" NOT NULL,
    "region" "text",
    "postal_code" "text" NOT NULL,
    "country" "text" NOT NULL,
    "is_default" boolean DEFAULT false NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"()
);


ALTER TABLE "public"."customer_addresses" OWNER TO "postgres";


CREATE SEQUENCE IF NOT EXISTS "public"."customer_addresses_id_seq"
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


ALTER SEQUENCE "public"."customer_addresses_id_seq" OWNER TO "postgres";


ALTER SEQUENCE "public"."customer_addresses_id_seq" OWNED BY "public"."customer_addresses"."id";



CREATE TABLE IF NOT EXISTS "public"."customers" (
    "id" bigint NOT NULL,
    "full_name" "text",
    "email" "text",
    "phone" "text",
    "created_at" timestamp with time zone DEFAULT "now"(),
    "auth_user_id" "uuid",
    "last_auth_method" "text"
);


ALTER TABLE "public"."customers" OWNER TO "postgres";


CREATE SEQUENCE IF NOT EXISTS "public"."customers_id_seq"
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


ALTER SEQUENCE "public"."customers_id_seq" OWNER TO "postgres";


ALTER SEQUENCE "public"."customers_id_seq" OWNED BY "public"."customers"."id";



CREATE TABLE IF NOT EXISTS "public"."delivery_zones" (
    "id" bigint NOT NULL,
    "country" "text" NOT NULL,
    "city" "text",
    "postal_code" "text",
    "phase_label" "text",
    "active" boolean DEFAULT true NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "conditional" numeric,
    "delivery_fee" numeric,
    "min_order_amount" numeric
);


ALTER TABLE "public"."delivery_zones" OWNER TO "postgres";


ALTER TABLE "public"."delivery_zones" ALTER COLUMN "id" ADD GENERATED BY DEFAULT AS IDENTITY (
    SEQUENCE NAME "public"."delivery_zones_id_seq"
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);



CREATE TABLE IF NOT EXISTS "public"."docs_pages" (
    "id" bigint NOT NULL,
    "slug" "text" NOT NULL,
    "title" "text" NOT NULL,
    "content" "text" DEFAULT ''::"text" NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL
);


ALTER TABLE "public"."docs_pages" OWNER TO "postgres";


CREATE SEQUENCE IF NOT EXISTS "public"."docs_pages_id_seq"
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


ALTER SEQUENCE "public"."docs_pages_id_seq" OWNER TO "postgres";


ALTER SEQUENCE "public"."docs_pages_id_seq" OWNED BY "public"."docs_pages"."id";



CREATE TABLE IF NOT EXISTS "public"."email_jobs" (
    "id" bigint NOT NULL,
    "order_id" bigint NOT NULL,
    "job_type" "text" NOT NULL,
    "payload" "jsonb" DEFAULT '{}'::"jsonb" NOT NULL,
    "status" "text" DEFAULT 'pending'::"text" NOT NULL,
    "attempts" integer DEFAULT 0 NOT NULL,
    "next_attempt_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "last_error" "text",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "email_jobs_job_type_check" CHECK (("job_type" = ANY (ARRAY['status_update'::"text", 'order_confirmation'::"text", 'order_cancellation'::"text", 'owner_new_order'::"text", 'owner'::"text"]))),
    CONSTRAINT "email_jobs_status_check" CHECK (("status" = ANY (ARRAY['pending'::"text", 'processing'::"text", 'retry'::"text", 'sent'::"text", 'failed'::"text"])))
);


ALTER TABLE "public"."email_jobs" OWNER TO "postgres";


CREATE SEQUENCE IF NOT EXISTS "public"."email_jobs_id_seq"
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


ALTER SEQUENCE "public"."email_jobs_id_seq" OWNER TO "postgres";


ALTER SEQUENCE "public"."email_jobs_id_seq" OWNED BY "public"."email_jobs"."id";



CREATE TABLE IF NOT EXISTS "public"."faqs" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "question" "text" NOT NULL,
    "answer" "text" NOT NULL,
    "is_published" boolean DEFAULT true NOT NULL,
    "sort_order" integer DEFAULT 0 NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL
);


ALTER TABLE "public"."faqs" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."founders" (
    "id" integer NOT NULL,
    "name" "text" NOT NULL,
    "role" "text" NOT NULL,
    "bio" "text" NOT NULL,
    "image_url" character varying(255),
    "sort_order" integer DEFAULT 0,
    "created_at" timestamp without time zone DEFAULT CURRENT_TIMESTAMP,
    "updated_at" timestamp without time zone DEFAULT CURRENT_TIMESTAMP
);


ALTER TABLE "public"."founders" OWNER TO "postgres";


CREATE SEQUENCE IF NOT EXISTS "public"."founders_id_seq"
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


ALTER SEQUENCE "public"."founders_id_seq" OWNER TO "postgres";


ALTER SEQUENCE "public"."founders_id_seq" OWNED BY "public"."founders"."id";



CREATE TABLE IF NOT EXISTS "public"."guest_order_otps" (
    "id" bigint NOT NULL,
    "email" "text" NOT NULL,
    "code_hash" "text" NOT NULL,
    "attempts" integer DEFAULT 0 NOT NULL,
    "expires_at" timestamp with time zone NOT NULL,
    "used_at" timestamp with time zone,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL
);


ALTER TABLE "public"."guest_order_otps" OWNER TO "postgres";


ALTER TABLE "public"."guest_order_otps" ALTER COLUMN "id" ADD GENERATED BY DEFAULT AS IDENTITY (
    SEQUENCE NAME "public"."guest_order_otps_id_seq"
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);



CREATE TABLE IF NOT EXISTS "public"."hero_slides" (
    "id" bigint NOT NULL,
    "image_url" "text" NOT NULL,
    "mobile_image_url" "text",
    "button_link" "text"
);


ALTER TABLE "public"."hero_slides" OWNER TO "postgres";


CREATE SEQUENCE IF NOT EXISTS "public"."hero_slides_id_seq"
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


ALTER SEQUENCE "public"."hero_slides_id_seq" OWNER TO "postgres";


ALTER SEQUENCE "public"."hero_slides_id_seq" OWNED BY "public"."hero_slides"."id";



CREATE TABLE IF NOT EXISTS "public"."homepage_section_defs" (
    "id" bigint NOT NULL,
    "section_key" character varying(80) NOT NULL,
    "title" character varying(160) NOT NULL,
    "subtitle" character varying(255),
    "type" "text" NOT NULL,
    "image_url" "text",
    "link_url" "text",
    "cta_label" character varying(80),
    "card_size" "text",
    "sort_order" integer DEFAULT 0 NOT NULL,
    "is_active" boolean DEFAULT true NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "homepage_section_defs_card_size_check" CHECK (("card_size" = ANY (ARRAY['wide'::"text", 'narrow'::"text"]))),
    CONSTRAINT "homepage_section_defs_type_check" CHECK (("type" = ANY (ARRAY['products'::"text", 'banner'::"text"])))
);


ALTER TABLE "public"."homepage_section_defs" OWNER TO "postgres";


CREATE SEQUENCE IF NOT EXISTS "public"."homepage_section_defs_id_seq"
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


ALTER SEQUENCE "public"."homepage_section_defs_id_seq" OWNER TO "postgres";


ALTER SEQUENCE "public"."homepage_section_defs_id_seq" OWNED BY "public"."homepage_section_defs"."id";



CREATE TABLE IF NOT EXISTS "public"."homepage_sections" (
    "id" bigint NOT NULL,
    "section_key" "text" NOT NULL,
    "product_id" bigint NOT NULL,
    "sort_order" integer DEFAULT 0 NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"(),
    "variant_id" bigint
);


ALTER TABLE "public"."homepage_sections" OWNER TO "postgres";


CREATE SEQUENCE IF NOT EXISTS "public"."homepage_sections_id_seq"
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


ALTER SEQUENCE "public"."homepage_sections_id_seq" OWNER TO "postgres";


ALTER SEQUENCE "public"."homepage_sections_id_seq" OWNED BY "public"."homepage_sections"."id";



CREATE TABLE IF NOT EXISTS "public"."leadership_team" (
    "id" integer NOT NULL,
    "name" "text" NOT NULL,
    "title" "text" NOT NULL,
    "description" "text" NOT NULL,
    "image_url" character varying(255),
    "sort_order" integer DEFAULT 0,
    "created_at" timestamp without time zone DEFAULT CURRENT_TIMESTAMP,
    "updated_at" timestamp without time zone DEFAULT CURRENT_TIMESTAMP
);


ALTER TABLE "public"."leadership_team" OWNER TO "postgres";


CREATE SEQUENCE IF NOT EXISTS "public"."leadership_team_id_seq"
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


ALTER SEQUENCE "public"."leadership_team_id_seq" OWNER TO "postgres";


ALTER SEQUENCE "public"."leadership_team_id_seq" OWNED BY "public"."leadership_team"."id";



CREATE TABLE IF NOT EXISTS "public"."order_items" (
    "id" bigint NOT NULL,
    "order_id" bigint,
    "product_id" bigint NOT NULL,
    "variant_id" bigint,
    "product_name" "text" NOT NULL,
    "variant_name" "text",
    "unit_price" numeric(10,2) NOT NULL,
    "quantity" integer NOT NULL,
    "total_price" numeric(10,2) NOT NULL
);


ALTER TABLE "public"."order_items" OWNER TO "postgres";


CREATE SEQUENCE IF NOT EXISTS "public"."order_items_id_seq"
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


ALTER SEQUENCE "public"."order_items_id_seq" OWNER TO "postgres";


ALTER SEQUENCE "public"."order_items_id_seq" OWNED BY "public"."order_items"."id";



CREATE TABLE IF NOT EXISTS "public"."order_status_history" (
    "id" bigint NOT NULL,
    "order_id" bigint,
    "status" "text" NOT NULL,
    "changed_at" timestamp with time zone DEFAULT "now"(),
    "note" "text"
);


ALTER TABLE "public"."order_status_history" OWNER TO "postgres";


CREATE SEQUENCE IF NOT EXISTS "public"."order_status_history_id_seq"
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


ALTER SEQUENCE "public"."order_status_history_id_seq" OWNER TO "postgres";


ALTER SEQUENCE "public"."order_status_history_id_seq" OWNED BY "public"."order_status_history"."id";



CREATE TABLE IF NOT EXISTS "public"."orders" (
    "id" bigint NOT NULL,
    "order_number" "text" NOT NULL,
    "customer_id" bigint,
    "customer_name" "text" NOT NULL,
    "customer_email" "text" NOT NULL,
    "customer_phone" "text" NOT NULL,
    "address_street" "text" NOT NULL,
    "address_house" "text",
    "address_apartment" "text",
    "address_city" "text",
    "address_region" "text",
    "address_postal_code" "text",
    "address_country" "text" NOT NULL,
    "subtotal" numeric(10,2) NOT NULL,
    "shipping_fee" numeric(10,2) DEFAULT 0 NOT NULL,
    "tax_amount" numeric(10,2) DEFAULT 0 NOT NULL,
    "discount_amount" numeric(10,2) DEFAULT 0 NOT NULL,
    "total_amount" numeric(10,2) NOT NULL,
    "status" "text" DEFAULT 'pending'::"text" NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"(),
    "customer_address_id" bigint,
    "order_code" "text",
    "coupon_code" "text"
);


ALTER TABLE "public"."orders" OWNER TO "postgres";


CREATE SEQUENCE IF NOT EXISTS "public"."orders_id_seq"
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


ALTER SEQUENCE "public"."orders_id_seq" OWNER TO "postgres";


ALTER SEQUENCE "public"."orders_id_seq" OWNED BY "public"."orders"."id";



CREATE TABLE IF NOT EXISTS "public"."payments" (
    "id" bigint NOT NULL,
    "order_id" bigint,
    "method" "text" NOT NULL,
    "status" "text" NOT NULL,
    "transaction_id" "text",
    "amount" numeric(10,2) NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"(),
    "payment_brand" "text",
    "payment_method_type" "text",
    "payment_product_id" integer,
    "worldline_payment_id" "text"
);


ALTER TABLE "public"."payments" OWNER TO "postgres";


CREATE SEQUENCE IF NOT EXISTS "public"."payments_id_seq"
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


ALTER SEQUENCE "public"."payments_id_seq" OWNER TO "postgres";


ALTER SEQUENCE "public"."payments_id_seq" OWNED BY "public"."payments"."id";



CREATE TABLE IF NOT EXISTS "public"."product_images" (
    "id" integer NOT NULL,
    "product_id" integer NOT NULL,
    "image_url" character varying(255) NOT NULL,
    "sort_order" integer DEFAULT 0
);


ALTER TABLE "public"."product_images" OWNER TO "postgres";


CREATE SEQUENCE IF NOT EXISTS "public"."product_images_id_seq"
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


ALTER SEQUENCE "public"."product_images_id_seq" OWNER TO "postgres";


ALTER SEQUENCE "public"."product_images_id_seq" OWNED BY "public"."product_images"."id";



CREATE TABLE IF NOT EXISTS "public"."product_reviews" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "product_id" bigint NOT NULL,
    "order_id" bigint NOT NULL,
    "order_item_id" bigint NOT NULL,
    "customer_id" bigint,
    "reviewer_name" "text",
    "reviewer_email" "text",
    "rating" integer NOT NULL,
    "review_text" "text",
    "image_url" "text",
    "is_published" boolean DEFAULT false NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "product_reviews_rating_check" CHECK ((("rating" >= 1) AND ("rating" <= 5)))
);


ALTER TABLE "public"."product_reviews" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."product_variants" (
    "id" integer NOT NULL,
    "product_id" integer NOT NULL,
    "name" "text" NOT NULL,
    "type" "text",
    "price" numeric(10,2) NOT NULL,
    "stock_quantity" integer DEFAULT 0,
    "sku" "text",
    "sort_order" integer DEFAULT 0,
    "original_price" numeric,
    "discount_percentage" "text",
    "discount_color" "text"
);


ALTER TABLE "public"."product_variants" OWNER TO "postgres";


CREATE SEQUENCE IF NOT EXISTS "public"."product_variants_id_seq"
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


ALTER SEQUENCE "public"."product_variants_id_seq" OWNER TO "postgres";


ALTER SEQUENCE "public"."product_variants_id_seq" OWNED BY "public"."product_variants"."id";



CREATE TABLE IF NOT EXISTS "public"."products" (
    "id" integer NOT NULL,
    "subcategory_id" integer NOT NULL,
    "name" "text" NOT NULL,
    "slug" "text" NOT NULL,
    "description" "text",
    "price" numeric(10,2) NOT NULL,
    "original_price" numeric(10,2),
    "image_url" character varying(255),
    "discount_percentage" "text",
    "discount_color" "text",
    "rating" numeric(3,1),
    "reviews" integer,
    "in_stock" boolean DEFAULT true,
    "weight" "text",
    "origin" "text",
    "created_at" timestamp without time zone DEFAULT CURRENT_TIMESTAMP,
    "updated_at" timestamp without time zone DEFAULT CURRENT_TIMESTAMP,
    "sku" "text",
    "tax_percent" numeric(5,2),
    "shipping_method" "text",
    "status" "text" DEFAULT 'active'::"text",
    "stock_quantity" integer DEFAULT 0,
    "low_stock_level" integer DEFAULT 10,
    "main_variant_id" bigint
);


ALTER TABLE "public"."products" OWNER TO "postgres";


CREATE SEQUENCE IF NOT EXISTS "public"."products_id_seq"
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


ALTER SEQUENCE "public"."products_id_seq" OWNER TO "postgres";


ALTER SEQUENCE "public"."products_id_seq" OWNED BY "public"."products"."id";



CREATE TABLE IF NOT EXISTS "public"."scheduled_pricing" (
    "id" bigint NOT NULL,
    "product_id" bigint,
    "normal_price" numeric(10,2) NOT NULL,
    "scheduled_price" numeric(10,2) NOT NULL,
    "discount_percent" numeric(5,2),
    "schedule_type" "text" DEFAULT 'discount_campaign'::"text" NOT NULL,
    "start_at" timestamp with time zone NOT NULL,
    "end_at" timestamp with time zone NOT NULL,
    "status" "text" DEFAULT 'scheduled'::"text" NOT NULL,
    "notes" "text",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "variant_id" bigint,
    "product_type" "text" DEFAULT 'normal'::"text",
    "special_product_id" integer,
    CONSTRAINT "scheduled_price_time_check" CHECK (("end_at" > "start_at")),
    CONSTRAINT "scheduled_price_value_check" CHECK ((("scheduled_price" > (0)::numeric) AND ("normal_price" > (0)::numeric)))
);


ALTER TABLE "public"."scheduled_pricing" OWNER TO "postgres";


ALTER TABLE "public"."scheduled_pricing" ALTER COLUMN "id" ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME "public"."scheduled_pricing_id_seq"
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);



CREATE TABLE IF NOT EXISTS "public"."shipping_rates" (
    "id" bigint NOT NULL,
    "name" "text" NOT NULL,
    "type" "text" NOT NULL,
    "min_order" numeric(10,2),
    "max_order" numeric(10,2),
    "price" numeric(10,2) NOT NULL,
    "zone" "text",
    "estimated_days" "text",
    "active" boolean DEFAULT true NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"()
);


ALTER TABLE "public"."shipping_rates" OWNER TO "postgres";


CREATE SEQUENCE IF NOT EXISTS "public"."shipping_rates_id_seq"
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


ALTER SEQUENCE "public"."shipping_rates_id_seq" OWNER TO "postgres";


ALTER SEQUENCE "public"."shipping_rates_id_seq" OWNED BY "public"."shipping_rates"."id";



CREATE TABLE IF NOT EXISTS "public"."special_categories" (
    "id" bigint NOT NULL,
    "name" "text" NOT NULL,
    "slug" "text" NOT NULL,
    "description" "text",
    "pickup_only" boolean DEFAULT true,
    "pickup_address" "text",
    "status" "text" DEFAULT 'active'::"text",
    "created_at" timestamp with time zone DEFAULT "now"(),
    "updated_at" timestamp with time zone DEFAULT "now"(),
    "image_url" "text"
);


ALTER TABLE "public"."special_categories" OWNER TO "postgres";


ALTER TABLE "public"."special_categories" ALTER COLUMN "id" ADD GENERATED BY DEFAULT AS IDENTITY (
    SEQUENCE NAME "public"."special_categories_id_seq"
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);



CREATE TABLE IF NOT EXISTS "public"."special_category_labels" (
    "id" bigint NOT NULL,
    "category_id" bigint NOT NULL,
    "name" "text" NOT NULL,
    "color" "text",
    "is_active" boolean DEFAULT true NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL
);


ALTER TABLE "public"."special_category_labels" OWNER TO "postgres";


ALTER TABLE "public"."special_category_labels" ALTER COLUMN "id" ADD GENERATED BY DEFAULT AS IDENTITY (
    SEQUENCE NAME "public"."special_category_labels_id_seq"
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);



CREATE TABLE IF NOT EXISTS "public"."special_products" (
    "id" bigint NOT NULL,
    "category_id" bigint,
    "subcategory_id" bigint,
    "name" "text" NOT NULL,
    "slug" "text" NOT NULL,
    "description" "text",
    "price" numeric(10,2) NOT NULL,
    "image_url" "text",
    "preorder_only" boolean DEFAULT true,
    "cutoff_time" time without time zone,
    "bulk_order_limit" integer,
    "available_days" "text"[],
    "status" "text" DEFAULT 'active'::"text",
    "sort_order" integer DEFAULT 0,
    "created_at" timestamp with time zone DEFAULT "now"(),
    "updated_at" timestamp with time zone DEFAULT "now"(),
    "original_price" numeric,
    "discount_percentage" "text",
    "discount_color" "text",
    "label_id" bigint,
    "pickup_day" "text",
    "pickup_time" "text",
    "order_start_date" "date",
    "order_end_date" "date",
    "pickup_date" "date",
    "order_before_day" "text"
);


ALTER TABLE "public"."special_products" OWNER TO "postgres";


ALTER TABLE "public"."special_products" ALTER COLUMN "id" ADD GENERATED BY DEFAULT AS IDENTITY (
    SEQUENCE NAME "public"."special_products_id_seq"
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);



CREATE TABLE IF NOT EXISTS "public"."special_subcategories" (
    "id" bigint NOT NULL,
    "category_id" bigint,
    "name" "text" NOT NULL,
    "slug" "text" NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"(),
    "updated_at" timestamp with time zone DEFAULT "now"(),
    "description" "text",
    "status" "text" DEFAULT 'active'::"text",
    "image_url" "text",
    "pickup_address" "text"
);


ALTER TABLE "public"."special_subcategories" OWNER TO "postgres";


ALTER TABLE "public"."special_subcategories" ALTER COLUMN "id" ADD GENERATED BY DEFAULT AS IDENTITY (
    SEQUENCE NAME "public"."special_subcategories_id_seq"
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);



CREATE TABLE IF NOT EXISTS "public"."store_settings" (
    "id" bigint DEFAULT 1 NOT NULL,
    "store_name" "text" DEFAULT 'FoodHub'::"text" NOT NULL,
    "store_email" "text",
    "support_email" "text",
    "phone" "text",
    "address" "text",
    "tax_rate" numeric(5,2) DEFAULT 5.00 NOT NULL,
    "currency_code" "text" DEFAULT 'EUR'::"text" NOT NULL,
    "maintenance_enabled" boolean DEFAULT false NOT NULL,
    "maintenance_message" "text",
    "shipping_note" "text",
    "logo_url" "text",
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "smtp_email" "text",
    "smtp_password" "text",
    "smtp_host" "text",
    "smtp_port" integer,
    "smtp_secure" boolean DEFAULT false,
    "excluded_free_shipping_category_ids" integer[] DEFAULT '{}'::integer[] NOT NULL,
    "delivery_schedule_enabled" boolean DEFAULT false NOT NULL,
    "order_accept_days" "jsonb" DEFAULT '[]'::"jsonb" NOT NULL,
    "delivery_days" "jsonb" DEFAULT '[]'::"jsonb" NOT NULL,
    "delivery_time_window" "text",
    "delivery_time_blocks" "jsonb" DEFAULT '[]'::"jsonb" NOT NULL,
    "vat_number" "text",
    "excluded_free_shipping_special_category_ids" "jsonb",
    "home_hero_text_enabled" boolean DEFAULT false NOT NULL,
    "home_hero_h1_text" "text"
);


ALTER TABLE "public"."store_settings" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."subcategories" (
    "id" integer NOT NULL,
    "category_id" integer NOT NULL,
    "name" "text" NOT NULL,
    "slug" "text" NOT NULL,
    "image_url" character varying(255),
    "sort_order" integer DEFAULT 0,
    "created_at" timestamp without time zone DEFAULT CURRENT_TIMESTAMP,
    "updated_at" timestamp without time zone DEFAULT CURRENT_TIMESTAMP
);


ALTER TABLE "public"."subcategories" OWNER TO "postgres";


CREATE SEQUENCE IF NOT EXISTS "public"."subcategories_id_seq"
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


ALTER SEQUENCE "public"."subcategories_id_seq" OWNER TO "postgres";


ALTER SEQUENCE "public"."subcategories_id_seq" OWNED BY "public"."subcategories"."id";



CREATE TABLE IF NOT EXISTS "public"."support_messages" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "ticket_id" "uuid" NOT NULL,
    "sender_role" "text" NOT NULL,
    "message" "text" NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL
);


ALTER TABLE "public"."support_messages" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."support_tickets" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "user_id" "uuid",
    "guest_email" "text",
    "guest_name" "text",
    "subject" "text",
    "message" "text" NOT NULL,
    "status" "text" DEFAULT 'open'::"text" NOT NULL,
    "priority" "text" DEFAULT 'normal'::"text" NOT NULL,
    "category" "text",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "user_name" "text",
    "user_email" "text"
);


ALTER TABLE "public"."support_tickets" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."trends" (
    "id" integer NOT NULL,
    "title" "text" NOT NULL,
    "description" "text",
    "image_url" character varying(255),
    "sort_order" integer DEFAULT 0,
    "created_at" timestamp without time zone DEFAULT CURRENT_TIMESTAMP,
    "updated_at" timestamp without time zone DEFAULT CURRENT_TIMESTAMP,
    "link_url" "text"
);


ALTER TABLE "public"."trends" OWNER TO "postgres";


CREATE SEQUENCE IF NOT EXISTS "public"."trends_id_seq"
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


ALTER SEQUENCE "public"."trends_id_seq" OWNER TO "postgres";


ALTER SEQUENCE "public"."trends_id_seq" OWNED BY "public"."trends"."id";



ALTER TABLE ONLY "public"."about_us_story" ALTER COLUMN "id" SET DEFAULT "nextval"('"public"."about_us_story_id_seq"'::"regclass");



ALTER TABLE ONLY "public"."admins" ALTER COLUMN "id" SET DEFAULT "nextval"('"public"."admins_id_seq"'::"regclass");



ALTER TABLE ONLY "public"."announcement_bar" ALTER COLUMN "id" SET DEFAULT "nextval"('"public"."announcement_bar_id_seq"'::"regclass");



ALTER TABLE ONLY "public"."categories" ALTER COLUMN "id" SET DEFAULT "nextval"('"public"."categories_id_seq"'::"regclass");



ALTER TABLE ONLY "public"."contact_info" ALTER COLUMN "id" SET DEFAULT "nextval"('"public"."contact_info_id_seq"'::"regclass");



ALTER TABLE ONLY "public"."contact_messages" ALTER COLUMN "id" SET DEFAULT "nextval"('"public"."contact_messages_id_seq"'::"regclass");



ALTER TABLE ONLY "public"."coupons" ALTER COLUMN "id" SET DEFAULT "nextval"('"public"."coupons_id_seq"'::"regclass");



ALTER TABLE ONLY "public"."customer_addresses" ALTER COLUMN "id" SET DEFAULT "nextval"('"public"."customer_addresses_id_seq"'::"regclass");



ALTER TABLE ONLY "public"."customers" ALTER COLUMN "id" SET DEFAULT "nextval"('"public"."customers_id_seq"'::"regclass");



ALTER TABLE ONLY "public"."docs_pages" ALTER COLUMN "id" SET DEFAULT "nextval"('"public"."docs_pages_id_seq"'::"regclass");



ALTER TABLE ONLY "public"."email_jobs" ALTER COLUMN "id" SET DEFAULT "nextval"('"public"."email_jobs_id_seq"'::"regclass");



ALTER TABLE ONLY "public"."founders" ALTER COLUMN "id" SET DEFAULT "nextval"('"public"."founders_id_seq"'::"regclass");



ALTER TABLE ONLY "public"."hero_slides" ALTER COLUMN "id" SET DEFAULT "nextval"('"public"."hero_slides_id_seq"'::"regclass");



ALTER TABLE ONLY "public"."homepage_section_defs" ALTER COLUMN "id" SET DEFAULT "nextval"('"public"."homepage_section_defs_id_seq"'::"regclass");



ALTER TABLE ONLY "public"."homepage_sections" ALTER COLUMN "id" SET DEFAULT "nextval"('"public"."homepage_sections_id_seq"'::"regclass");



ALTER TABLE ONLY "public"."leadership_team" ALTER COLUMN "id" SET DEFAULT "nextval"('"public"."leadership_team_id_seq"'::"regclass");



ALTER TABLE ONLY "public"."order_items" ALTER COLUMN "id" SET DEFAULT "nextval"('"public"."order_items_id_seq"'::"regclass");



ALTER TABLE ONLY "public"."order_status_history" ALTER COLUMN "id" SET DEFAULT "nextval"('"public"."order_status_history_id_seq"'::"regclass");



ALTER TABLE ONLY "public"."orders" ALTER COLUMN "id" SET DEFAULT "nextval"('"public"."orders_id_seq"'::"regclass");



ALTER TABLE ONLY "public"."payments" ALTER COLUMN "id" SET DEFAULT "nextval"('"public"."payments_id_seq"'::"regclass");



ALTER TABLE ONLY "public"."product_images" ALTER COLUMN "id" SET DEFAULT "nextval"('"public"."product_images_id_seq"'::"regclass");



ALTER TABLE ONLY "public"."product_variants" ALTER COLUMN "id" SET DEFAULT "nextval"('"public"."product_variants_id_seq"'::"regclass");



ALTER TABLE ONLY "public"."products" ALTER COLUMN "id" SET DEFAULT "nextval"('"public"."products_id_seq"'::"regclass");



ALTER TABLE ONLY "public"."shipping_rates" ALTER COLUMN "id" SET DEFAULT "nextval"('"public"."shipping_rates_id_seq"'::"regclass");



ALTER TABLE ONLY "public"."subcategories" ALTER COLUMN "id" SET DEFAULT "nextval"('"public"."subcategories_id_seq"'::"regclass");



ALTER TABLE ONLY "public"."trends" ALTER COLUMN "id" SET DEFAULT "nextval"('"public"."trends_id_seq"'::"regclass");



ALTER TABLE ONLY "public"."about_us_story"
    ADD CONSTRAINT "about_us_story_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."admins"
    ADD CONSTRAINT "admins_email_key" UNIQUE ("email");



ALTER TABLE ONLY "public"."admins"
    ADD CONSTRAINT "admins_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."announcement_bar"
    ADD CONSTRAINT "announcement_bar_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."categories"
    ADD CONSTRAINT "categories_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."categories"
    ADD CONSTRAINT "categories_slug_key" UNIQUE ("slug");



ALTER TABLE ONLY "public"."contact_info"
    ADD CONSTRAINT "contact_info_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."contact_messages"
    ADD CONSTRAINT "contact_messages_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."coupons"
    ADD CONSTRAINT "coupons_code_key" UNIQUE ("code");



ALTER TABLE ONLY "public"."coupons"
    ADD CONSTRAINT "coupons_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."customer_addresses"
    ADD CONSTRAINT "customer_addresses_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."customers"
    ADD CONSTRAINT "customers_auth_user_id_key" UNIQUE ("auth_user_id");



ALTER TABLE ONLY "public"."customers"
    ADD CONSTRAINT "customers_email_key" UNIQUE ("email");



ALTER TABLE ONLY "public"."customers"
    ADD CONSTRAINT "customers_phone_key" UNIQUE ("phone");



ALTER TABLE ONLY "public"."customers"
    ADD CONSTRAINT "customers_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."delivery_zones"
    ADD CONSTRAINT "delivery_zones_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."docs_pages"
    ADD CONSTRAINT "docs_pages_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."docs_pages"
    ADD CONSTRAINT "docs_pages_slug_key" UNIQUE ("slug");



ALTER TABLE ONLY "public"."email_jobs"
    ADD CONSTRAINT "email_jobs_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."faqs"
    ADD CONSTRAINT "faqs_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."founders"
    ADD CONSTRAINT "founders_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."guest_order_otps"
    ADD CONSTRAINT "guest_order_otps_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."hero_slides"
    ADD CONSTRAINT "hero_slides_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."homepage_section_defs"
    ADD CONSTRAINT "homepage_section_defs_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."homepage_section_defs"
    ADD CONSTRAINT "homepage_section_defs_section_key_key" UNIQUE ("section_key");



ALTER TABLE ONLY "public"."homepage_sections"
    ADD CONSTRAINT "homepage_sections_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."leadership_team"
    ADD CONSTRAINT "leadership_team_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."order_items"
    ADD CONSTRAINT "order_items_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."order_status_history"
    ADD CONSTRAINT "order_status_history_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."orders"
    ADD CONSTRAINT "orders_order_number_key" UNIQUE ("order_number");



ALTER TABLE ONLY "public"."orders"
    ADD CONSTRAINT "orders_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."payments"
    ADD CONSTRAINT "payments_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."product_images"
    ADD CONSTRAINT "product_images_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."product_reviews"
    ADD CONSTRAINT "product_reviews_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."product_variants"
    ADD CONSTRAINT "product_variants_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."products"
    ADD CONSTRAINT "products_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."products"
    ADD CONSTRAINT "products_subcategory_id_slug_key" UNIQUE ("subcategory_id", "slug");



ALTER TABLE ONLY "public"."scheduled_pricing"
    ADD CONSTRAINT "scheduled_pricing_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."shipping_rates"
    ADD CONSTRAINT "shipping_rates_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."special_categories"
    ADD CONSTRAINT "special_categories_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."special_categories"
    ADD CONSTRAINT "special_categories_slug_key" UNIQUE ("slug");



ALTER TABLE ONLY "public"."special_category_labels"
    ADD CONSTRAINT "special_category_labels_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."special_products"
    ADD CONSTRAINT "special_products_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."special_products"
    ADD CONSTRAINT "special_products_slug_key" UNIQUE ("slug");



ALTER TABLE ONLY "public"."special_subcategories"
    ADD CONSTRAINT "special_subcategories_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."store_settings"
    ADD CONSTRAINT "store_settings_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."subcategories"
    ADD CONSTRAINT "subcategories_category_id_slug_key" UNIQUE ("category_id", "slug");



ALTER TABLE ONLY "public"."subcategories"
    ADD CONSTRAINT "subcategories_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."support_messages"
    ADD CONSTRAINT "support_messages_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."support_tickets"
    ADD CONSTRAINT "support_tickets_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."trends"
    ADD CONSTRAINT "trends_pkey" PRIMARY KEY ("id");



CREATE INDEX "announcement_bar_updated_at_idx" ON "public"."announcement_bar" USING "btree" ("updated_at" DESC);



CREATE INDEX "categories_sort_order_idx" ON "public"."categories" USING "btree" ("sort_order");



CREATE INDEX "categories_status_idx" ON "public"."categories" USING "btree" ("status");



CREATE INDEX "coupons_expiry_idx" ON "public"."coupons" USING "btree" ("expiry_date");



CREATE INDEX "coupons_status_idx" ON "public"."coupons" USING "btree" ("status");



CREATE INDEX "delivery_zones_city_idx" ON "public"."delivery_zones" USING "btree" ("city");



CREATE INDEX "delivery_zones_country_idx" ON "public"."delivery_zones" USING "btree" ("country");



CREATE INDEX "delivery_zones_postal_idx" ON "public"."delivery_zones" USING "btree" ("postal_code");



CREATE INDEX "email_jobs_status_next_attempt_idx" ON "public"."email_jobs" USING "btree" ("status", "next_attempt_at");



CREATE INDEX "founders_sort_order_idx" ON "public"."founders" USING "btree" ("sort_order");



CREATE INDEX "guest_order_otps_email_idx" ON "public"."guest_order_otps" USING "btree" ("email");



CREATE INDEX "idx_customer_addresses_customer_id" ON "public"."customer_addresses" USING "btree" ("customer_id");



CREATE INDEX "idx_customer_addresses_default" ON "public"."customer_addresses" USING "btree" ("customer_id", "is_default");



CREATE INDEX "idx_customers_auth_user_id" ON "public"."customers" USING "btree" ("auth_user_id");



CREATE INDEX "idx_homepage_section_defs_active_order" ON "public"."homepage_section_defs" USING "btree" ("is_active", "sort_order");



CREATE INDEX "idx_homepage_sections_key" ON "public"."homepage_sections" USING "btree" ("section_key");



CREATE INDEX "idx_homepage_sections_product" ON "public"."homepage_sections" USING "btree" ("product_id");



CREATE INDEX "idx_order_items_order_id" ON "public"."order_items" USING "btree" ("order_id");



CREATE INDEX "idx_orders_email" ON "public"."orders" USING "btree" ("customer_email");



CREATE INDEX "idx_orders_phone" ON "public"."orders" USING "btree" ("customer_phone");



CREATE INDEX "idx_orders_status" ON "public"."orders" USING "btree" ("status");



CREATE INDEX "idx_scheduled_pricing_product_id" ON "public"."scheduled_pricing" USING "btree" ("product_id");



CREATE INDEX "idx_scheduled_pricing_status" ON "public"."scheduled_pricing" USING "btree" ("status");



CREATE INDEX "idx_scheduled_pricing_time" ON "public"."scheduled_pricing" USING "btree" ("start_at", "end_at");



CREATE INDEX "ix_product_reviews_product" ON "public"."product_reviews" USING "btree" ("product_id");



CREATE INDEX "ix_product_reviews_published" ON "public"."product_reviews" USING "btree" ("is_published");



CREATE INDEX "leadership_team_sort_order_idx" ON "public"."leadership_team" USING "btree" ("sort_order");



CREATE UNIQUE INDEX "orders_order_code_idx" ON "public"."orders" USING "btree" ("order_code");



CREATE INDEX "product_images_product_id_idx" ON "public"."product_images" USING "btree" ("product_id");



CREATE INDEX "product_variants_product_id_idx" ON "public"."product_variants" USING "btree" ("product_id");



CREATE UNIQUE INDEX "store_settings_singleton" ON "public"."store_settings" USING "btree" ("id");



CREATE INDEX "subcategories_category_id_idx" ON "public"."subcategories" USING "btree" ("category_id");



CREATE INDEX "subcategories_sort_order_idx" ON "public"."subcategories" USING "btree" ("sort_order");



CREATE INDEX "trends_sort_order_idx" ON "public"."trends" USING "btree" ("sort_order");



CREATE UNIQUE INDEX "uniq_homepage_section_product_variant" ON "public"."homepage_sections" USING "btree" ("section_key", "product_id", COALESCE("variant_id", (0)::bigint));



CREATE UNIQUE INDEX "ux_product_reviews_order_item" ON "public"."product_reviews" USING "btree" ("order_item_id");



CREATE OR REPLACE TRIGGER "docs_pages_set_updated_at" BEFORE UPDATE ON "public"."docs_pages" FOR EACH ROW EXECUTE FUNCTION "public"."set_updated_at"();



CREATE OR REPLACE TRIGGER "set_faqs_updated_at" BEFORE UPDATE ON "public"."faqs" FOR EACH ROW EXECUTE FUNCTION "public"."set_updated_at"();



CREATE OR REPLACE TRIGGER "set_support_tickets_updated_at" BEFORE UPDATE ON "public"."support_tickets" FOR EACH ROW EXECUTE FUNCTION "public"."set_updated_at"();



CREATE OR REPLACE TRIGGER "trg_scheduled_pricing_updated_at" BEFORE UPDATE ON "public"."scheduled_pricing" FOR EACH ROW EXECUTE FUNCTION "public"."set_updated_at"();



CREATE OR REPLACE TRIGGER "trg_store_settings_updated_at" BEFORE UPDATE ON "public"."store_settings" FOR EACH ROW EXECUTE FUNCTION "public"."set_store_settings_updated_at"();



ALTER TABLE ONLY "public"."customer_addresses"
    ADD CONSTRAINT "customer_addresses_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "public"."customers"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."customers"
    ADD CONSTRAINT "customers_auth_user_id_fkey" FOREIGN KEY ("auth_user_id") REFERENCES "auth"."users"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."email_jobs"
    ADD CONSTRAINT "email_jobs_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."order_items"
    ADD CONSTRAINT "order_items_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."order_status_history"
    ADD CONSTRAINT "order_status_history_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."orders"
    ADD CONSTRAINT "orders_customer_address_id_fkey" FOREIGN KEY ("customer_address_id") REFERENCES "public"."customer_addresses"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."orders"
    ADD CONSTRAINT "orders_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "public"."customers"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."payments"
    ADD CONSTRAINT "payments_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."product_images"
    ADD CONSTRAINT "product_images_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."product_reviews"
    ADD CONSTRAINT "product_reviews_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "public"."customers"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."product_reviews"
    ADD CONSTRAINT "product_reviews_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."product_reviews"
    ADD CONSTRAINT "product_reviews_order_item_id_fkey" FOREIGN KEY ("order_item_id") REFERENCES "public"."order_items"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."product_reviews"
    ADD CONSTRAINT "product_reviews_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."product_variants"
    ADD CONSTRAINT "product_variants_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."products"
    ADD CONSTRAINT "products_main_variant_id_fkey" FOREIGN KEY ("main_variant_id") REFERENCES "public"."product_variants"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."products"
    ADD CONSTRAINT "products_subcategory_id_fkey" FOREIGN KEY ("subcategory_id") REFERENCES "public"."subcategories"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."scheduled_pricing"
    ADD CONSTRAINT "scheduled_pricing_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."special_products"
    ADD CONSTRAINT "special_products_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "public"."special_categories"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."special_products"
    ADD CONSTRAINT "special_products_subcategory_id_fkey" FOREIGN KEY ("subcategory_id") REFERENCES "public"."special_subcategories"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."special_subcategories"
    ADD CONSTRAINT "special_subcategories_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "public"."special_categories"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."subcategories"
    ADD CONSTRAINT "subcategories_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "public"."categories"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."support_messages"
    ADD CONSTRAINT "support_messages_ticket_id_fkey" FOREIGN KEY ("ticket_id") REFERENCES "public"."support_tickets"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."support_tickets"
    ADD CONSTRAINT "support_tickets_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "auth"."users"("id") ON DELETE SET NULL;



GRANT USAGE ON SCHEMA "public" TO "postgres";
GRANT USAGE ON SCHEMA "public" TO "anon";
GRANT USAGE ON SCHEMA "public" TO "authenticated";
GRANT USAGE ON SCHEMA "public" TO "service_role";



GRANT ALL ON FUNCTION "public"."set_store_settings_updated_at"() TO "anon";
GRANT ALL ON FUNCTION "public"."set_store_settings_updated_at"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."set_store_settings_updated_at"() TO "service_role";



GRANT ALL ON FUNCTION "public"."set_updated_at"() TO "anon";
GRANT ALL ON FUNCTION "public"."set_updated_at"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."set_updated_at"() TO "service_role";



GRANT ALL ON TABLE "public"."about_us_story" TO "anon";
GRANT ALL ON TABLE "public"."about_us_story" TO "authenticated";
GRANT ALL ON TABLE "public"."about_us_story" TO "service_role";



GRANT ALL ON SEQUENCE "public"."about_us_story_id_seq" TO "anon";
GRANT ALL ON SEQUENCE "public"."about_us_story_id_seq" TO "authenticated";
GRANT ALL ON SEQUENCE "public"."about_us_story_id_seq" TO "service_role";



GRANT ALL ON TABLE "public"."admins" TO "anon";
GRANT ALL ON TABLE "public"."admins" TO "authenticated";
GRANT ALL ON TABLE "public"."admins" TO "service_role";



GRANT ALL ON SEQUENCE "public"."admins_id_seq" TO "anon";
GRANT ALL ON SEQUENCE "public"."admins_id_seq" TO "authenticated";
GRANT ALL ON SEQUENCE "public"."admins_id_seq" TO "service_role";



GRANT ALL ON TABLE "public"."announcement_bar" TO "anon";
GRANT ALL ON TABLE "public"."announcement_bar" TO "authenticated";
GRANT ALL ON TABLE "public"."announcement_bar" TO "service_role";



GRANT ALL ON SEQUENCE "public"."announcement_bar_id_seq" TO "anon";
GRANT ALL ON SEQUENCE "public"."announcement_bar_id_seq" TO "authenticated";
GRANT ALL ON SEQUENCE "public"."announcement_bar_id_seq" TO "service_role";



GRANT ALL ON TABLE "public"."categories" TO "anon";
GRANT ALL ON TABLE "public"."categories" TO "authenticated";
GRANT ALL ON TABLE "public"."categories" TO "service_role";



GRANT ALL ON SEQUENCE "public"."categories_id_seq" TO "anon";
GRANT ALL ON SEQUENCE "public"."categories_id_seq" TO "authenticated";
GRANT ALL ON SEQUENCE "public"."categories_id_seq" TO "service_role";



GRANT ALL ON TABLE "public"."contact_info" TO "anon";
GRANT ALL ON TABLE "public"."contact_info" TO "authenticated";
GRANT ALL ON TABLE "public"."contact_info" TO "service_role";



GRANT ALL ON SEQUENCE "public"."contact_info_id_seq" TO "anon";
GRANT ALL ON SEQUENCE "public"."contact_info_id_seq" TO "authenticated";
GRANT ALL ON SEQUENCE "public"."contact_info_id_seq" TO "service_role";



GRANT ALL ON TABLE "public"."contact_messages" TO "anon";
GRANT ALL ON TABLE "public"."contact_messages" TO "authenticated";
GRANT ALL ON TABLE "public"."contact_messages" TO "service_role";



GRANT ALL ON SEQUENCE "public"."contact_messages_id_seq" TO "anon";
GRANT ALL ON SEQUENCE "public"."contact_messages_id_seq" TO "authenticated";
GRANT ALL ON SEQUENCE "public"."contact_messages_id_seq" TO "service_role";



GRANT ALL ON TABLE "public"."coupons" TO "anon";
GRANT ALL ON TABLE "public"."coupons" TO "authenticated";
GRANT ALL ON TABLE "public"."coupons" TO "service_role";



GRANT ALL ON SEQUENCE "public"."coupons_id_seq" TO "anon";
GRANT ALL ON SEQUENCE "public"."coupons_id_seq" TO "authenticated";
GRANT ALL ON SEQUENCE "public"."coupons_id_seq" TO "service_role";



GRANT ALL ON TABLE "public"."customer_addresses" TO "anon";
GRANT ALL ON TABLE "public"."customer_addresses" TO "authenticated";
GRANT ALL ON TABLE "public"."customer_addresses" TO "service_role";



GRANT ALL ON SEQUENCE "public"."customer_addresses_id_seq" TO "anon";
GRANT ALL ON SEQUENCE "public"."customer_addresses_id_seq" TO "authenticated";
GRANT ALL ON SEQUENCE "public"."customer_addresses_id_seq" TO "service_role";



GRANT ALL ON TABLE "public"."customers" TO "anon";
GRANT ALL ON TABLE "public"."customers" TO "authenticated";
GRANT ALL ON TABLE "public"."customers" TO "service_role";



GRANT ALL ON SEQUENCE "public"."customers_id_seq" TO "anon";
GRANT ALL ON SEQUENCE "public"."customers_id_seq" TO "authenticated";
GRANT ALL ON SEQUENCE "public"."customers_id_seq" TO "service_role";



GRANT ALL ON TABLE "public"."delivery_zones" TO "anon";
GRANT ALL ON TABLE "public"."delivery_zones" TO "authenticated";
GRANT ALL ON TABLE "public"."delivery_zones" TO "service_role";



GRANT ALL ON SEQUENCE "public"."delivery_zones_id_seq" TO "anon";
GRANT ALL ON SEQUENCE "public"."delivery_zones_id_seq" TO "authenticated";
GRANT ALL ON SEQUENCE "public"."delivery_zones_id_seq" TO "service_role";



GRANT ALL ON TABLE "public"."docs_pages" TO "anon";
GRANT ALL ON TABLE "public"."docs_pages" TO "authenticated";
GRANT ALL ON TABLE "public"."docs_pages" TO "service_role";



GRANT ALL ON SEQUENCE "public"."docs_pages_id_seq" TO "anon";
GRANT ALL ON SEQUENCE "public"."docs_pages_id_seq" TO "authenticated";
GRANT ALL ON SEQUENCE "public"."docs_pages_id_seq" TO "service_role";



GRANT ALL ON TABLE "public"."email_jobs" TO "anon";
GRANT ALL ON TABLE "public"."email_jobs" TO "authenticated";
GRANT ALL ON TABLE "public"."email_jobs" TO "service_role";



GRANT ALL ON SEQUENCE "public"."email_jobs_id_seq" TO "anon";
GRANT ALL ON SEQUENCE "public"."email_jobs_id_seq" TO "authenticated";
GRANT ALL ON SEQUENCE "public"."email_jobs_id_seq" TO "service_role";



GRANT ALL ON TABLE "public"."faqs" TO "anon";
GRANT ALL ON TABLE "public"."faqs" TO "authenticated";
GRANT ALL ON TABLE "public"."faqs" TO "service_role";



GRANT ALL ON TABLE "public"."founders" TO "anon";
GRANT ALL ON TABLE "public"."founders" TO "authenticated";
GRANT ALL ON TABLE "public"."founders" TO "service_role";



GRANT ALL ON SEQUENCE "public"."founders_id_seq" TO "anon";
GRANT ALL ON SEQUENCE "public"."founders_id_seq" TO "authenticated";
GRANT ALL ON SEQUENCE "public"."founders_id_seq" TO "service_role";



GRANT ALL ON TABLE "public"."guest_order_otps" TO "anon";
GRANT ALL ON TABLE "public"."guest_order_otps" TO "authenticated";
GRANT ALL ON TABLE "public"."guest_order_otps" TO "service_role";



GRANT ALL ON SEQUENCE "public"."guest_order_otps_id_seq" TO "anon";
GRANT ALL ON SEQUENCE "public"."guest_order_otps_id_seq" TO "authenticated";
GRANT ALL ON SEQUENCE "public"."guest_order_otps_id_seq" TO "service_role";



GRANT ALL ON TABLE "public"."hero_slides" TO "anon";
GRANT ALL ON TABLE "public"."hero_slides" TO "authenticated";
GRANT ALL ON TABLE "public"."hero_slides" TO "service_role";



GRANT ALL ON SEQUENCE "public"."hero_slides_id_seq" TO "anon";
GRANT ALL ON SEQUENCE "public"."hero_slides_id_seq" TO "authenticated";
GRANT ALL ON SEQUENCE "public"."hero_slides_id_seq" TO "service_role";



GRANT ALL ON TABLE "public"."homepage_section_defs" TO "anon";
GRANT ALL ON TABLE "public"."homepage_section_defs" TO "authenticated";
GRANT ALL ON TABLE "public"."homepage_section_defs" TO "service_role";



GRANT ALL ON SEQUENCE "public"."homepage_section_defs_id_seq" TO "anon";
GRANT ALL ON SEQUENCE "public"."homepage_section_defs_id_seq" TO "authenticated";
GRANT ALL ON SEQUENCE "public"."homepage_section_defs_id_seq" TO "service_role";



GRANT ALL ON TABLE "public"."homepage_sections" TO "anon";
GRANT ALL ON TABLE "public"."homepage_sections" TO "authenticated";
GRANT ALL ON TABLE "public"."homepage_sections" TO "service_role";



GRANT ALL ON SEQUENCE "public"."homepage_sections_id_seq" TO "anon";
GRANT ALL ON SEQUENCE "public"."homepage_sections_id_seq" TO "authenticated";
GRANT ALL ON SEQUENCE "public"."homepage_sections_id_seq" TO "service_role";



GRANT ALL ON TABLE "public"."leadership_team" TO "anon";
GRANT ALL ON TABLE "public"."leadership_team" TO "authenticated";
GRANT ALL ON TABLE "public"."leadership_team" TO "service_role";



GRANT ALL ON SEQUENCE "public"."leadership_team_id_seq" TO "anon";
GRANT ALL ON SEQUENCE "public"."leadership_team_id_seq" TO "authenticated";
GRANT ALL ON SEQUENCE "public"."leadership_team_id_seq" TO "service_role";



GRANT ALL ON TABLE "public"."order_items" TO "anon";
GRANT ALL ON TABLE "public"."order_items" TO "authenticated";
GRANT ALL ON TABLE "public"."order_items" TO "service_role";



GRANT ALL ON SEQUENCE "public"."order_items_id_seq" TO "anon";
GRANT ALL ON SEQUENCE "public"."order_items_id_seq" TO "authenticated";
GRANT ALL ON SEQUENCE "public"."order_items_id_seq" TO "service_role";



GRANT ALL ON TABLE "public"."order_status_history" TO "anon";
GRANT ALL ON TABLE "public"."order_status_history" TO "authenticated";
GRANT ALL ON TABLE "public"."order_status_history" TO "service_role";



GRANT ALL ON SEQUENCE "public"."order_status_history_id_seq" TO "anon";
GRANT ALL ON SEQUENCE "public"."order_status_history_id_seq" TO "authenticated";
GRANT ALL ON SEQUENCE "public"."order_status_history_id_seq" TO "service_role";



GRANT ALL ON TABLE "public"."orders" TO "anon";
GRANT ALL ON TABLE "public"."orders" TO "authenticated";
GRANT ALL ON TABLE "public"."orders" TO "service_role";



GRANT ALL ON SEQUENCE "public"."orders_id_seq" TO "anon";
GRANT ALL ON SEQUENCE "public"."orders_id_seq" TO "authenticated";
GRANT ALL ON SEQUENCE "public"."orders_id_seq" TO "service_role";



GRANT ALL ON TABLE "public"."payments" TO "anon";
GRANT ALL ON TABLE "public"."payments" TO "authenticated";
GRANT ALL ON TABLE "public"."payments" TO "service_role";



GRANT ALL ON SEQUENCE "public"."payments_id_seq" TO "anon";
GRANT ALL ON SEQUENCE "public"."payments_id_seq" TO "authenticated";
GRANT ALL ON SEQUENCE "public"."payments_id_seq" TO "service_role";



GRANT ALL ON TABLE "public"."product_images" TO "anon";
GRANT ALL ON TABLE "public"."product_images" TO "authenticated";
GRANT ALL ON TABLE "public"."product_images" TO "service_role";



GRANT ALL ON SEQUENCE "public"."product_images_id_seq" TO "anon";
GRANT ALL ON SEQUENCE "public"."product_images_id_seq" TO "authenticated";
GRANT ALL ON SEQUENCE "public"."product_images_id_seq" TO "service_role";



GRANT ALL ON TABLE "public"."product_reviews" TO "anon";
GRANT ALL ON TABLE "public"."product_reviews" TO "authenticated";
GRANT ALL ON TABLE "public"."product_reviews" TO "service_role";



GRANT ALL ON TABLE "public"."product_variants" TO "anon";
GRANT ALL ON TABLE "public"."product_variants" TO "authenticated";
GRANT ALL ON TABLE "public"."product_variants" TO "service_role";



GRANT ALL ON SEQUENCE "public"."product_variants_id_seq" TO "anon";
GRANT ALL ON SEQUENCE "public"."product_variants_id_seq" TO "authenticated";
GRANT ALL ON SEQUENCE "public"."product_variants_id_seq" TO "service_role";



GRANT ALL ON TABLE "public"."products" TO "anon";
GRANT ALL ON TABLE "public"."products" TO "authenticated";
GRANT ALL ON TABLE "public"."products" TO "service_role";



GRANT ALL ON SEQUENCE "public"."products_id_seq" TO "anon";
GRANT ALL ON SEQUENCE "public"."products_id_seq" TO "authenticated";
GRANT ALL ON SEQUENCE "public"."products_id_seq" TO "service_role";



GRANT ALL ON TABLE "public"."scheduled_pricing" TO "anon";
GRANT ALL ON TABLE "public"."scheduled_pricing" TO "authenticated";
GRANT ALL ON TABLE "public"."scheduled_pricing" TO "service_role";



GRANT ALL ON SEQUENCE "public"."scheduled_pricing_id_seq" TO "anon";
GRANT ALL ON SEQUENCE "public"."scheduled_pricing_id_seq" TO "authenticated";
GRANT ALL ON SEQUENCE "public"."scheduled_pricing_id_seq" TO "service_role";



GRANT ALL ON TABLE "public"."shipping_rates" TO "anon";
GRANT ALL ON TABLE "public"."shipping_rates" TO "authenticated";
GRANT ALL ON TABLE "public"."shipping_rates" TO "service_role";



GRANT ALL ON SEQUENCE "public"."shipping_rates_id_seq" TO "anon";
GRANT ALL ON SEQUENCE "public"."shipping_rates_id_seq" TO "authenticated";
GRANT ALL ON SEQUENCE "public"."shipping_rates_id_seq" TO "service_role";



GRANT ALL ON TABLE "public"."special_categories" TO "anon";
GRANT ALL ON TABLE "public"."special_categories" TO "authenticated";
GRANT ALL ON TABLE "public"."special_categories" TO "service_role";



GRANT ALL ON SEQUENCE "public"."special_categories_id_seq" TO "anon";
GRANT ALL ON SEQUENCE "public"."special_categories_id_seq" TO "authenticated";
GRANT ALL ON SEQUENCE "public"."special_categories_id_seq" TO "service_role";



GRANT ALL ON TABLE "public"."special_category_labels" TO "anon";
GRANT ALL ON TABLE "public"."special_category_labels" TO "authenticated";
GRANT ALL ON TABLE "public"."special_category_labels" TO "service_role";



GRANT ALL ON SEQUENCE "public"."special_category_labels_id_seq" TO "anon";
GRANT ALL ON SEQUENCE "public"."special_category_labels_id_seq" TO "authenticated";
GRANT ALL ON SEQUENCE "public"."special_category_labels_id_seq" TO "service_role";



GRANT ALL ON TABLE "public"."special_products" TO "anon";
GRANT ALL ON TABLE "public"."special_products" TO "authenticated";
GRANT ALL ON TABLE "public"."special_products" TO "service_role";



GRANT ALL ON SEQUENCE "public"."special_products_id_seq" TO "anon";
GRANT ALL ON SEQUENCE "public"."special_products_id_seq" TO "authenticated";
GRANT ALL ON SEQUENCE "public"."special_products_id_seq" TO "service_role";



GRANT ALL ON TABLE "public"."special_subcategories" TO "anon";
GRANT ALL ON TABLE "public"."special_subcategories" TO "authenticated";
GRANT ALL ON TABLE "public"."special_subcategories" TO "service_role";



GRANT ALL ON SEQUENCE "public"."special_subcategories_id_seq" TO "anon";
GRANT ALL ON SEQUENCE "public"."special_subcategories_id_seq" TO "authenticated";
GRANT ALL ON SEQUENCE "public"."special_subcategories_id_seq" TO "service_role";



GRANT ALL ON TABLE "public"."store_settings" TO "anon";
GRANT ALL ON TABLE "public"."store_settings" TO "authenticated";
GRANT ALL ON TABLE "public"."store_settings" TO "service_role";



GRANT ALL ON TABLE "public"."subcategories" TO "anon";
GRANT ALL ON TABLE "public"."subcategories" TO "authenticated";
GRANT ALL ON TABLE "public"."subcategories" TO "service_role";



GRANT ALL ON SEQUENCE "public"."subcategories_id_seq" TO "anon";
GRANT ALL ON SEQUENCE "public"."subcategories_id_seq" TO "authenticated";
GRANT ALL ON SEQUENCE "public"."subcategories_id_seq" TO "service_role";



GRANT ALL ON TABLE "public"."support_messages" TO "anon";
GRANT ALL ON TABLE "public"."support_messages" TO "authenticated";
GRANT ALL ON TABLE "public"."support_messages" TO "service_role";



GRANT ALL ON TABLE "public"."support_tickets" TO "anon";
GRANT ALL ON TABLE "public"."support_tickets" TO "authenticated";
GRANT ALL ON TABLE "public"."support_tickets" TO "service_role";



GRANT ALL ON TABLE "public"."trends" TO "anon";
GRANT ALL ON TABLE "public"."trends" TO "authenticated";
GRANT ALL ON TABLE "public"."trends" TO "service_role";



GRANT ALL ON SEQUENCE "public"."trends_id_seq" TO "anon";
GRANT ALL ON SEQUENCE "public"."trends_id_seq" TO "authenticated";
GRANT ALL ON SEQUENCE "public"."trends_id_seq" TO "service_role";



ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON SEQUENCES TO "postgres";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON SEQUENCES TO "anon";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON SEQUENCES TO "authenticated";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON SEQUENCES TO "service_role";






ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON FUNCTIONS TO "postgres";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON FUNCTIONS TO "anon";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON FUNCTIONS TO "authenticated";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON FUNCTIONS TO "service_role";






ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON TABLES TO "postgres";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON TABLES TO "anon";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON TABLES TO "authenticated";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON TABLES TO "service_role";







