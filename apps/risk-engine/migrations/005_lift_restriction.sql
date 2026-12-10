-- An account restriction is listed and lifted like a block, so it is recorded as one.
ALTER TABLE engine.blocks DROP CONSTRAINT blocks_kind_check;
ALTER TABLE engine.blocks ADD CONSTRAINT blocks_kind_check CHECK (kind IN ('session', 'ip', 'user'));
