-- Free-form tags (normalised lowercase) and per-device emoji reactions.
CREATE TABLE post_tags (
  post_id INTEGER NOT NULL,
  tag TEXT NOT NULL,
  PRIMARY KEY (post_id, tag)
);
CREATE INDEX post_tags_tag ON post_tags (tag, post_id);

CREATE TABLE reactions (
  post_id INTEGER NOT NULL,
  kind TEXT NOT NULL,
  author TEXT NOT NULL,      -- device hash: one of each kind per device
  ip_hash TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (post_id, kind, author)
);
CREATE INDEX reactions_ip ON reactions (ip_hash, created_at);
