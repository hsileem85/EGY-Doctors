ALTER TABLE users
  ADD COLUMN IF NOT EXISTS push_new_posts boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS push_appointment_reminders boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS push_review_requests boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS push_wallet_alerts boolean NOT NULL DEFAULT true;
