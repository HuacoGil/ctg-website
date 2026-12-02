ALTER TABLE news_posts ADD COLUMN image_data TEXT;
ALTER TABLE news_posts ADD COLUMN status TEXT NOT NULL DEFAULT 'published';
ALTER TABLE news_posts ADD COLUMN updated_at TEXT;

CREATE INDEX IF NOT EXISTS news_posts_status_published_idx
  ON news_posts(status, published_at DESC);
