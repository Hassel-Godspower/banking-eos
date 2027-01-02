-- Worker leases allow abandoned claims to be recovered after process/node failure.
-- A worker may only complete a step while it still owns the active lease.
ALTER TABLE customer_provisioning.provisioning_steps
  ADD COLUMN IF NOT EXISTS lease_owner text,
  ADD COLUMN IF NOT EXISTS lease_expires_at timestamptz,
  ADD COLUMN IF NOT EXISTS heartbeat_at timestamptz;

DO $block$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname='provisioning_steps_lease_pair_check'
      AND conrelid='customer_provisioning.provisioning_steps'::regclass
  ) THEN
    ALTER TABLE customer_provisioning.provisioning_steps
      ADD CONSTRAINT provisioning_steps_lease_pair_check
      CHECK ((lease_owner IS NULL) = (lease_expires_at IS NULL));
  END IF;
END $block$;

CREATE INDEX IF NOT EXISTS provisioning_steps_expired_lease_idx
  ON customer_provisioning.provisioning_steps (lease_expires_at)
  WHERE state='running' AND lease_expires_at IS NOT NULL;
