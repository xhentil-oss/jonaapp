-- Hyrja me Google dhe Apple: llogaritë sociale nuk kanë fjalëkalim,
-- ndaj password_hash bëhet opsional dhe ruajmë ID-në e ofruesit.
ALTER TABLE users
  MODIFY COLUMN password_hash TEXT NULL,
  ADD COLUMN google_id VARCHAR(255) NULL,
  ADD COLUMN apple_id VARCHAR(255) NULL,
  ADD UNIQUE KEY uq_users_google_id (google_id),
  ADD UNIQUE KEY uq_users_apple_id (apple_id);
