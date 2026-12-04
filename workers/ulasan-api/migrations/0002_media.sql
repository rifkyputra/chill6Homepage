-- Photo and video attachments, stored in R2 under m/<id>.
CREATE TABLE media (
  id TEXT PRIMARY KEY,           -- random UUID, also the R2 key suffix
  author TEXT NOT NULL,          -- uploader's device hash; only they can attach it
  ip_hash TEXT NOT NULL,
  kind TEXT NOT NULL,            -- 'image' | 'video'
  mime TEXT NOT NULL,
  size INTEGER NOT NULL,
  width INTEGER NOT NULL,
  height INTEGER NOT NULL,
  duration REAL,                 -- seconds, videos only
  post_id INTEGER,               -- NULL until attached; unattached rows are deleted daily
  position INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE INDEX media_post ON media (post_id, position);
CREATE INDEX media_ip ON media (ip_hash, created_at);
CREATE INDEX media_orphans ON media (post_id, created_at);
