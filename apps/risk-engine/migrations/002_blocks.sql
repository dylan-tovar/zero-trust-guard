-- Blocks the console can list and lift, and a way back for a session the engine revoked.

-- A revoked session can be released by an operator, who answers for it in the audit log. The revocation
-- (`revoked_at`, `revoke_reason`) stays as history; only `active` is unreachable again.
ALTER TABLE engine.sessions DROP CONSTRAINT sessions_status_check;
ALTER TABLE engine.sessions ADD CONSTRAINT sessions_status_check CHECK (status IN ('active', 'revoked', 'released'));
ALTER TABLE engine.sessions DROP CONSTRAINT revoked_has_time;
ALTER TABLE engine.sessions ADD COLUMN released_at timestamptz;
ALTER TABLE engine.sessions ADD COLUMN released_by text;
ALTER TABLE engine.sessions ADD COLUMN release_reason text;
ALTER TABLE engine.sessions ADD CONSTRAINT sessions_history_consistent CHECK (
  (status = 'active') = (revoked_at IS NULL) AND (status <> 'released' OR released_at IS NOT NULL)
);

CREATE OR REPLACE FUNCTION engine.sessions_no_unrevoke() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.status IN ('revoked', 'released') AND NEW.status = 'active' THEN
    RAISE EXCEPTION 'session % was revoked and cannot be restored', OLD.sid;
  END IF;
  RETURN NEW;
END;
$$;

-- Every block the engine or an operator applied. Redis is what the SDK enforces; this is the record with the why.
CREATE TABLE engine.blocks (
  id             bigint      GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  kind           text        NOT NULL CHECK (kind IN ('session', 'ip')),
  value          text        NOT NULL,
  source         text        NOT NULL CHECK (source IN ('engine', 'manual')),
  reason         text        NOT NULL,
  -- Who asked for a manual block; empty when the engine decided.
  operator       text,
  incident_id    bigint      REFERENCES engine.incidents (id),
  created_at     timestamptz NOT NULL DEFAULT now(),
  expires_at     timestamptz NOT NULL,
  released_at    timestamptz,
  released_by    text,
  release_reason text,
  CONSTRAINT manual_has_operator CHECK (source = 'engine' OR operator IS NOT NULL),
  CONSTRAINT release_complete CHECK ((released_at IS NULL) = (released_by IS NULL))
);
CREATE INDEX blocks_active_idx ON engine.blocks (kind, value) WHERE released_at IS NULL;
CREATE INDEX blocks_created_idx ON engine.blocks (id DESC);
