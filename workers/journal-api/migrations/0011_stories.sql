ALTER TABLE moments ADD COLUMN sticker TEXT CHECK (sticker IS NULL OR sticker IN ('palm','sun','cloud'));
ALTER TABLE moments ADD COLUMN background TEXT CHECK (background IS NULL OR background IN ('mint','peach','lilac'));
