-- Why a version was published. The author is the operator who made the change; the engine's own first version has none.
ALTER TABLE engine.policies ADD COLUMN reason text;
