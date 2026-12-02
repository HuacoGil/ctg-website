ALTER TABLE forum_threads ADD COLUMN created_day TEXT;
UPDATE forum_threads SET created_day = date(created_at, '-5 hours') WHERE created_day IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS forum_threads_daily_limit_idx
  ON forum_threads(author_id, created_day)
  WHERE created_at >= '2026-12-02 00:00:00';
