CREATE TABLE IF NOT EXISTS quiz_shares (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL,
  quiz_id TEXT NOT NULL REFERENCES quiz_sets(id),
  token_hash TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  revoked_at TEXT
);
CREATE INDEX IF NOT EXISTS quiz_shares_owner_quiz ON quiz_shares(owner_id, quiz_id, revoked_at);
