-- Keep one privacy-safe admin alert row for each review reminder delivery.
ALTER TABLE admin_notifications ADD COLUMN IF NOT EXISTS alert_key text;
CREATE UNIQUE INDEX IF NOT EXISTS admin_notifications_alert_key_unique
  ON admin_notifications(alert_key);
