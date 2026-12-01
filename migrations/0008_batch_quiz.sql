-- Noodl v0.13: completely separate Quiz library; existing flashcard tables untouched.
CREATE TABLE IF NOT EXISTS quiz_folders (
 id TEXT PRIMARY KEY, owner_id TEXT NOT NULL,
 parent_id TEXT REFERENCES quiz_folders(id), name TEXT NOT NULL, name_key TEXT NOT NULL,
 revision INTEGER NOT NULL DEFAULT 1, deleted_at TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
 CHECK(parent_id IS NULL OR parent_id<>id)
);
CREATE INDEX IF NOT EXISTS quiz_folders_owner ON quiz_folders(owner_id,parent_id,deleted_at);
CREATE UNIQUE INDEX IF NOT EXISTS quiz_folders_sibling ON quiz_folders(owner_id,COALESCE(parent_id,''),name_key) WHERE deleted_at IS NULL;
CREATE TABLE IF NOT EXISTS quiz_sets (
 id TEXT PRIMARY KEY, owner_id TEXT NOT NULL, folder_id TEXT REFERENCES quiz_folders(id),
 title TEXT NOT NULL, description TEXT NOT NULL DEFAULT '', revision INTEGER NOT NULL DEFAULT 1,
 created_at TEXT NOT NULL, updated_at TEXT NOT NULL, deleted_at TEXT
);
CREATE INDEX IF NOT EXISTS quiz_sets_owner ON quiz_sets(owner_id,folder_id,deleted_at);
CREATE TABLE IF NOT EXISTS quiz_questions (
 id TEXT PRIMARY KEY, owner_id TEXT NOT NULL, quiz_id TEXT NOT NULL REFERENCES quiz_sets(id),
 position INTEGER NOT NULL, content_json TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
 UNIQUE(quiz_id,position)
);
CREATE INDEX IF NOT EXISTS quiz_questions_set ON quiz_questions(owner_id,quiz_id,position);
CREATE TABLE IF NOT EXISTS quiz_attempts (
 id TEXT PRIMARY KEY, owner_id TEXT NOT NULL, quiz_id TEXT NOT NULL,
 quiz_title TEXT NOT NULL, quiz_revision INTEGER NOT NULL,
 status TEXT NOT NULL CHECK(status IN ('in_progress','submitted')),
 revision INTEGER NOT NULL DEFAULT 1, snapshot_json TEXT NOT NULL, answers_json TEXT NOT NULL,
 result_json TEXT, started_at TEXT NOT NULL, submitted_at TEXT
);
CREATE INDEX IF NOT EXISTS quiz_attempts_owner ON quiz_attempts(owner_id,started_at DESC);
CREATE INDEX IF NOT EXISTS quiz_attempts_quiz ON quiz_attempts(owner_id,quiz_id,started_at DESC);
