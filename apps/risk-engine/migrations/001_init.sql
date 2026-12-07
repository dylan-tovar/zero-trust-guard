-- Risk engine storage. The schema `engine` is created by the migrator; the demo uses `demo`.

-- Append-only guard shared by policies and the audit log: history is never edited in place.
CREATE FUNCTION engine.forbid_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION '% on engine.% is not allowed: the table is append-only', TG_OP, TG_TABLE_NAME;
END;
$$;

-- Each change to the rules is a new version; the active one is the highest.
CREATE TABLE engine.policies (
  version    integer     GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  rules      jsonb       NOT NULL,
  thresholds jsonb       NOT NULL,
  allowlist  jsonb       NOT NULL DEFAULT '{"ips":[]}',
  author     text        NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TRIGGER policies_append_only BEFORE UPDATE OR DELETE ON engine.policies
  FOR EACH ROW EXECUTE FUNCTION engine.forbid_change();
CREATE TRIGGER policies_no_truncate BEFORE TRUNCATE ON engine.policies
  FOR EACH STATEMENT EXECUTE FUNCTION engine.forbid_change();

-- `user_id` stays empty until a source for it exists: events carry the session, not the user.
CREATE TABLE engine.sessions (
  sid           text        PRIMARY KEY,
  user_id       text,
  status        text        NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'revoked')),
  first_seen_at timestamptz NOT NULL DEFAULT now(),
  revoked_at    timestamptz,
  revoke_reason text,
  CONSTRAINT revoked_has_time CHECK ((status = 'revoked') = (revoked_at IS NOT NULL))
);
CREATE INDEX sessions_status_idx ON engine.sessions (status);

-- A revoked session never comes back.
CREATE FUNCTION engine.sessions_no_unrevoke() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.status = 'revoked' AND NEW.status <> 'revoked' THEN
    RAISE EXCEPTION 'session % is revoked and cannot be restored', OLD.sid;
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER sessions_no_unrevoke BEFORE UPDATE ON engine.sessions
  FOR EACH ROW EXECUTE FUNCTION engine.sessions_no_unrevoke();

-- One row per action the engine took: a penalty, a session block or an IP block.
CREATE TABLE engine.incidents (
  id             bigint      GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  sid            text,
  ip             text,
  score          integer     NOT NULL CHECK (score BETWEEN 0 AND 100),
  -- [{ "rule": "replay", "points": 50, "at": "<ISO time>", "detail": { ... } }]
  rules          jsonb       NOT NULL,
  action         text        NOT NULL CHECK (action IN ('penalize', 'block_session', 'block_ip')),
  policy_version integer     NOT NULL REFERENCES engine.policies (version),
  created_at     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX incidents_sid_idx ON engine.incidents (sid, created_at DESC);
CREATE INDEX incidents_created_idx ON engine.incidents (created_at DESC);

-- Hash chain: hash = SHA-256(prev_hash + canonical content). `seq` is assigned by the single writer, without gaps.
CREATE TABLE engine.audit_log (
  seq       bigint      PRIMARY KEY CHECK (seq >= 1),
  ts        timestamptz NOT NULL,
  actor     text        NOT NULL,
  action    text        NOT NULL,
  content   jsonb       NOT NULL,
  prev_hash char(64)    NOT NULL,
  hash      char(64)    NOT NULL UNIQUE
);
CREATE TRIGGER audit_log_append_only BEFORE UPDATE OR DELETE ON engine.audit_log
  FOR EACH ROW EXECUTE FUNCTION engine.forbid_change();
CREATE TRIGGER audit_log_no_truncate BEFORE TRUNCATE ON engine.audit_log
  FOR EACH STATEMENT EXECUTE FUNCTION engine.forbid_change();
