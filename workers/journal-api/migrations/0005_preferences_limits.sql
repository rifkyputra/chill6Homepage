CREATE TABLE user_preferences (user_id TEXT PRIMARY KEY REFERENCES user(id), theme TEXT NOT NULL DEFAULT 'system' CHECK(theme IN ('light','dark','system')), palette TEXT NOT NULL DEFAULT 'neutral' CHECK(palette IN ('neutral','rose','sage')));
CREATE TABLE request_limits (key TEXT PRIMARY KEY, count INTEGER NOT NULL CHECK(count>=0), expires_at INTEGER NOT NULL);
CREATE INDEX request_limits_expiry ON request_limits(expires_at);
