ALTER TABLE quiz_attempts ADD COLUMN item_count INTEGER;
ALTER TABLE quiz_attempts ADD COLUMN reset_revision INTEGER NOT NULL DEFAULT 0;
CREATE TABLE quiz_question_versions (
 owner_id TEXT NOT NULL, version_id TEXT NOT NULL, question_json TEXT NOT NULL, PRIMARY KEY(owner_id,version_id)
);
CREATE TABLE quiz_attempt_items (
 attempt_id TEXT NOT NULL REFERENCES quiz_attempts(id) ON DELETE CASCADE,
 question_id TEXT NOT NULL, position INTEGER NOT NULL,
 last_revision INTEGER NOT NULL DEFAULT 1, question_json TEXT, version_id TEXT, option_order TEXT, answer_json TEXT,
 PRIMARY KEY(attempt_id,question_id), UNIQUE(attempt_id,position)
);
CREATE TABLE quiz_answer_receipts (
 attempt_id TEXT NOT NULL REFERENCES quiz_attempts(id) ON DELETE CASCADE,
 operation_id TEXT NOT NULL, fingerprint TEXT NOT NULL, result_json TEXT NOT NULL,
 PRIMARY KEY(attempt_id,operation_id)
);
