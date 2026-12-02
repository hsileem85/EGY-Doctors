-- Development schema alignment for the existing visit-verification feature.
-- Production schema changes are applied through Replit Publish.
ALTER TABLE appointments
  ADD COLUMN IF NOT EXISTS visit_dispute_reason text,
  ADD COLUMN IF NOT EXISTS visit_dispute_explanation text,
  ADD COLUMN IF NOT EXISTS visit_disputed_at timestamptz,
  ADD COLUMN IF NOT EXISTS visit_dispute_resolved_at timestamptz,
  ADD COLUMN IF NOT EXISTS visit_dispute_resolved_by integer,
  ADD COLUMN IF NOT EXISTS visit_dispute_resolution text,
  ADD COLUMN IF NOT EXISTS visit_dispute_resolution_notes text;
