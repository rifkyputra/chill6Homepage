CREATE TABLE moments (id TEXT PRIMARY KEY NOT NULL, owner_id TEXT NOT NULL REFERENCES user(id), text TEXT CHECK (text IS NULL OR length(trim(text)) BETWEEN 1 AND 140), media_id TEXT, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, expires_at INTEGER NOT NULL);
CREATE INDEX moments_owner_created ON moments(owner_id,created_at,id);
