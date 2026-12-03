-- +goose Up
-- Drop everything that belonged to removed features: people, shopping, mail,
-- feeds, links, public sharing, webhooks, filters and external integrations.
ALTER TABLE files DROP COLUMN IF EXISTS person_id, DROP COLUMN IF EXISTS share_token;

DROP TABLE IF EXISTS person_reminder_log, person_timeline, person_links, people,
  shopping_items, shopping_sections, shopping_lists,
  mail_accounts, password_resets, saved_filters, webhooks, feeds,
  carddav_accounts, google_tokens CASCADE;

ALTER TABLE boards DROP COLUMN IF EXISTS share_token, DROP COLUMN IF EXISTS share_edit;

ALTER TABLE settings
  DROP COLUMN IF EXISTS city,
  DROP COLUMN IF EXISTS github_token,
  DROP COLUMN IF EXISTS api_token,
  DROP COLUMN IF EXISTS nameday_country,
  DROP COLUMN IF EXISTS invidious_url,
  DROP COLUMN IF EXISTS people_share_token;

DELETE FROM entries WHERE type = 'link';
ALTER TABLE entries
  DROP CONSTRAINT IF EXISTS entries_type_check,
  ADD CONSTRAINT entries_type_check CHECK (type IN ('task', 'note', 'event')),
  DROP COLUMN IF EXISTS watched,
  DROP COLUMN IF EXISTS link_image,
  DROP COLUMN IF EXISTS link_desc,
  DROP COLUMN IF EXISTS link_favicon,
  DROP COLUMN IF EXISTS link_video_id,
  DROP COLUMN IF EXISTS link_meta_at;

-- +goose Down
-- Removed features cannot be restored.
SELECT 1;
