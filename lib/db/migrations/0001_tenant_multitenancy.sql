-- Additive production migration. Safe to run more than once.
ALTER TABLE medical_centers ADD COLUMN IF NOT EXISTS slug text;
ALTER TABLE medical_centers ADD COLUMN IF NOT EXISTS custom_domain text;
ALTER TABLE medical_centers ADD COLUMN IF NOT EXISTS custom_domain_verified boolean NOT NULL DEFAULT false;
ALTER TABLE medical_centers ADD COLUMN IF NOT EXISTS custom_domain_verification_token text;
ALTER TABLE medical_centers ADD COLUMN IF NOT EXISTS tenant_settings jsonb NOT NULL DEFAULT '{}'::jsonb;
UPDATE medical_centers SET slug = CASE WHEN id = (SELECT min(id) FROM medical_centers)
  THEN 'egy-doctors' ELSE 'medical-center-' || id::text END WHERE slug IS NULL OR slug = '';
-- Keep nullable during staged rollout: creation inserts first, then assigns a
-- collision-safe slug in the same request.
CREATE UNIQUE INDEX IF NOT EXISTS medical_centers_slug_unique ON medical_centers(slug);
CREATE UNIQUE INDEX IF NOT EXISTS medical_centers_custom_domain_unique ON medical_centers(custom_domain) WHERE custom_domain IS NOT NULL;
CREATE INDEX IF NOT EXISTS medical_centers_custom_domain_lookup_idx ON medical_centers(custom_domain, custom_domain_verified);
CREATE TABLE IF NOT EXISTS tenant_uploads (
 id serial PRIMARY KEY, medical_center_id integer NOT NULL REFERENCES medical_centers(id) ON DELETE CASCADE,
 object_path text NOT NULL UNIQUE, kind text NOT NULL CHECK (kind IN ('logo','favicon','font')),
 content_type text NOT NULL, size integer NOT NULL,
 status text NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','ACTIVE','REJECTED')),
 created_at timestamptz NOT NULL DEFAULT now()
);