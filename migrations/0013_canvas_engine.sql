CREATE TABLE IF NOT EXISTS canvas_blocks(canvas_id TEXT NOT NULL REFERENCES canvases(id),block_id TEXT NOT NULL,body TEXT NOT NULL,ordinal INTEGER NOT NULL,PRIMARY KEY(canvas_id,block_id));
CREATE INDEX IF NOT EXISTS canvas_blocks_order ON canvas_blocks(canvas_id,ordinal);
CREATE TABLE IF NOT EXISTS canvas_edges(canvas_id TEXT NOT NULL REFERENCES canvases(id),edge_key TEXT NOT NULL,body TEXT NOT NULL,ordinal INTEGER NOT NULL,PRIMARY KEY(canvas_id,edge_key));
CREATE TABLE IF NOT EXISTS canvas_render_reports(canvas_id TEXT NOT NULL REFERENCES canvases(id),block_id TEXT NOT NULL,source_hash TEXT NOT NULL,status TEXT NOT NULL,width REAL,height REAL,error TEXT,reported_at TEXT NOT NULL,PRIMARY KEY(canvas_id,block_id));
