-- v0.15: independent Visual Maps library. Existing decks, quiz, media and reviews untouched.
CREATE TABLE IF NOT EXISTS visual_map_folders (
 id TEXT PRIMARY KEY,
 owner_id TEXT NOT NULL,
 parent_id TEXT REFERENCES visual_map_folders(id),
 name TEXT NOT NULL,
 name_key TEXT NOT NULL,
 revision INTEGER NOT NULL DEFAULT 1,
 created_at TEXT NOT NULL,
 updated_at TEXT NOT NULL,
 deleted_at TEXT,
 CHECK(parent_id IS NULL OR parent_id <> id)
);
CREATE INDEX IF NOT EXISTS visual_map_folders_owner ON visual_map_folders(owner_id,parent_id,deleted_at);
CREATE UNIQUE INDEX IF NOT EXISTS visual_map_folder_siblings ON visual_map_folders(owner_id,COALESCE(parent_id,''),name_key) WHERE deleted_at IS NULL;
CREATE TABLE IF NOT EXISTS visual_maps (
 id TEXT PRIMARY KEY,
 owner_id TEXT NOT NULL,
 folder_id TEXT REFERENCES visual_map_folders(id),
 title TEXT NOT NULL,
 layout TEXT NOT NULL CHECK(layout IN ('mindmap','flowchart','comparison')),
 content_json TEXT NOT NULL,
 revision INTEGER NOT NULL DEFAULT 1,
 created_at TEXT NOT NULL,
 updated_at TEXT NOT NULL,
 deleted_at TEXT
);
CREATE INDEX IF NOT EXISTS visual_maps_owner ON visual_maps(owner_id,folder_id,updated_at DESC);
