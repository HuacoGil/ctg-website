ALTER TABLE forum_threads ADD COLUMN created_day TEXT;
WITH ranked AS (
  SELECT id, date(created_at, '-5 hours') AS lima_day,
    ROW_NUMBER() OVER (PARTITION BY author_id, date(created_at, '-5 hours') ORDER BY created_at DESC, id DESC) AS row_number
  FROM forum_threads
)
UPDATE forum_threads SET created_day = (SELECT lima_day FROM ranked WHERE ranked.id = forum_threads.id)
WHERE id IN (SELECT id FROM ranked WHERE row_number = 1);
CREATE UNIQUE INDEX IF NOT EXISTS forum_threads_daily_limit_idx
  ON forum_threads(author_id, created_day)
  WHERE created_day IS NOT NULL;
