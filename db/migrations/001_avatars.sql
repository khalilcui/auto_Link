-- Migration 001: profile pictures.
-- Only ADDS a table (IF NOT EXISTS). It never drops, deletes or changes existing data, so it is safe to run again.
-- The picture is stored in PostgreSQL because Vercel does not keep uploaded files on disk.
CREATE TABLE IF NOT EXISTS avatars ( -- one small picture per user
  user_id    INT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, -- whose picture; deleting the user deletes it
  mime       VARCHAR(20) NOT NULL CHECK (mime IN ('image/jpeg', 'image/png', 'image/webp')), -- only these three types (no SVG)
  data       BYTEA       NOT NULL CHECK (octet_length(data) BETWEEN 1 AND 1048576), -- the image bytes, at most 1 MB
  updated_at TIMESTAMP   NOT NULL DEFAULT NOW() -- changes on every upload (used as a version in picture links)
);
