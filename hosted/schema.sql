CREATE TABLE api_settings (
  user_id TEXT PRIMARY KEY,
  cipher TEXT NOT NULL,
  iv TEXT NOT NULL,
  model TEXT NOT NULL
);
