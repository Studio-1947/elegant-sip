ALTER TYPE "public"."user_role" ADD VALUE 'manager';--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "staff_deactivated_at" timestamp with time zone;