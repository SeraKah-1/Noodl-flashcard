-- v0.12: revocable owner-controlled live read-only deck links.
-- Store ONLY the SHA-256 of a 256-bit link secret, never the raw share token.
CREATE TABLE IF NOT EXISTS deck_shares (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL,
  deck_id TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  revoked_at TEXT,
  FOREIGN KEY(deck_id) REFERENCES decks(id)
);
CREATE INDEX IF NOT EXISTS deck_shares_owner ON deck_shares(owner_id, deck_id, created_at);
CREATE INDEX IF NOT EXISTS deck_shares_token ON deck_shares(token_hash, revoked_at, expires_at);
