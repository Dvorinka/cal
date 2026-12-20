-- +goose Up
ALTER TABLE settings ADD COLUMN IF NOT EXISTS calendar_density text NOT NULL DEFAULT 'standard';

-- +goose Down
ALTER TABLE settings DROP COLUMN IF EXISTS calendar_density;
