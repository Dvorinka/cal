-- +goose Up
ALTER TABLE settings DROP COLUMN IF EXISTS modules;

-- +goose Down
ALTER TABLE settings ADD COLUMN IF NOT EXISTS modules JSONB NOT NULL DEFAULT '{}';
