CREATE TABLE lounge_guests (owner_id TEXT NOT NULL REFERENCES user(id), guest_id TEXT NOT NULL REFERENCES user(id), added_at INTEGER NOT NULL, PRIMARY KEY (owner_id,guest_id), CHECK (owner_id <> guest_id));
CREATE INDEX lounge_guests_guest ON lounge_guests(guest_id,added_at DESC);
CREATE INDEX lounge_guests_order ON lounge_guests(owner_id,added_at DESC);
CREATE TABLE lounge_islands (owner_id TEXT PRIMARY KEY NOT NULL REFERENCES user(id), byte_size INTEGER NOT NULL CHECK (byte_size > 0 AND byte_size <= 1048576), updated_at INTEGER NOT NULL);
