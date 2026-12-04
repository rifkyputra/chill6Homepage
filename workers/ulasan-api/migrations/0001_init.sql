-- Anonymous place reviews.
CREATE TABLE posts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  author TEXT NOT NULL,      -- salted hash of the device token
  handle TEXT NOT NULL,      -- public pseudonym derived from author
  place TEXT NOT NULL,
  body TEXT NOT NULL,
  ip_hash TEXT NOT NULL,     -- salted hash, only for rate limits and reports
  created_at INTEGER NOT NULL,
  reports INTEGER NOT NULL DEFAULT 0,
  hidden INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX posts_feed ON posts (hidden, id DESC);
CREATE INDEX posts_ip ON posts (ip_hash, created_at);

CREATE TABLE reports (
  post_id INTEGER NOT NULL,
  ip_hash TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (post_id, ip_hash)
);
