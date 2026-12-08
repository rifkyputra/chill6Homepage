-- Optional map pin for a review: the place's coordinates (WGS84), never the writer's own location.
ALTER TABLE posts ADD COLUMN lat REAL;
ALTER TABLE posts ADD COLUMN lng REAL;
