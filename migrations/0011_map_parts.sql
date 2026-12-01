CREATE TABLE visual_map_parts (map_id TEXT NOT NULL REFERENCES visual_maps(id), revision INTEGER NOT NULL, part INTEGER NOT NULL, body TEXT NOT NULL, PRIMARY KEY(map_id,revision,part));
