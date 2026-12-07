ALTER TABLE user ADD COLUMN username TEXT CHECK (username IS NULL OR (length(username) BETWEEN 3 AND 30 AND username = lower(username) AND username NOT GLOB '*[^a-z0-9_]*'));
CREATE UNIQUE INDEX user_username_unique ON user(username);
CREATE TRIGGER user_username_immutable BEFORE UPDATE OF username ON user WHEN OLD.username IS NOT NULL AND NEW.username IS NOT OLD.username BEGIN SELECT RAISE(ABORT, 'username is immutable'); END;
UPDATE journal_invites SET revoked_at = unixepoch() * 1000 WHERE accepted_at IS NULL AND revoked_at IS NULL;
ALTER TABLE journal_invites RENAME COLUMN invited_email_normalized TO invited_username;
