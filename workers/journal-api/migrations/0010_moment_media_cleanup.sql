ALTER TABLE moment_media ADD COLUMN cleanup_after INTEGER NOT NULL DEFAULT 0;
CREATE INDEX moment_media_cleanup ON moment_media(cleanup_after,expires_at,id);
CREATE TRIGGER moments_media_detach AFTER UPDATE OF media_id ON moments WHEN OLD.media_id IS NOT NULL AND OLD.media_id IS NOT NEW.media_id BEGIN UPDATE moment_media SET expires_at=0,cleanup_after=0 WHERE id=OLD.media_id AND NOT EXISTS (SELECT 1 FROM moments WHERE media_id=OLD.media_id); END;
CREATE TRIGGER moments_media_delete AFTER DELETE ON moments WHEN OLD.media_id IS NOT NULL BEGIN UPDATE moment_media SET expires_at=0,cleanup_after=0 WHERE id=OLD.media_id AND NOT EXISTS (SELECT 1 FROM moments WHERE media_id=OLD.media_id); END;
