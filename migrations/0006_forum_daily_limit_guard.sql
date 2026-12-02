WITH ranked AS (
  SELECT id,
    ROW_NUMBER() OVER (PARTITION BY author_id, created_day ORDER BY created_at DESC, id DESC) AS row_number
  FROM forum_threads
  WHERE created_day IS NOT NULL
)
UPDATE forum_threads SET created_day = NULL
WHERE id IN (SELECT id FROM ranked WHERE row_number > 1);
DROP INDEX IF EXISTS forum_threads_daily_limit_idx;
CREATE UNIQUE INDEX forum_threads_daily_limit_idx
  ON forum_threads(author_id, created_day)
  WHERE created_day IS NOT NULL;
