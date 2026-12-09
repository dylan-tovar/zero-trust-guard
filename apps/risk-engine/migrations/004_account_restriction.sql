-- An account with repeatedly blocked sessions is restricted: a new kind of incident, with the user it applies to.
ALTER TABLE engine.incidents ADD COLUMN user_id text;
ALTER TABLE engine.incidents DROP CONSTRAINT incidents_action_check;
ALTER TABLE engine.incidents ADD CONSTRAINT incidents_action_check
  CHECK (action IN ('penalize', 'block_session', 'block_ip', 'restrict_user'));
