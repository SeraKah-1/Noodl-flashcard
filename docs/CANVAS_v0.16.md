# Noodl Canvas v0.16 — development candidate

Native Mermaid diagrams (vendored 10.9.6), image blocks from approved existing R2 media, notes and groups. Independent coordinates, pan/zoom, fit, jump, focus and ordered review. Source edits validate by rendering in the browser. Old Visual Maps storage is untouched, but its tools/UI are replaced. No automatic migration of old content. Apply 0012 only to the existing database. No production deployment implied.

## MCP authoring
Use create_canvas with operationId, title, blocks (0–50), optional folderId and edges. Each block: id,type,title,code,text,source,imageAssetId,groupId,x,y,width,height,order,locked,placement. placement mode auto, absolute, right_of, below, inside_group; anchorId is an earlier block ID. Use small diagrams; overview then detail; order is review order. Use get_canvas (paginated metadata), get_canvas_block (full source), patch_canvas (expectedRevision and operationId, up to 100 changes). Use add_block, update_block, move_block, remove_block, add_edge/remove_edge, auto_layout, set_title and set_folder. Retry same operation ID only with exact payload. Image blocks use approved owner media; inline Mermaid image syntax unsupported by this version. No external AI API.

Limits: 2000 blocks, 4000 edges, 1.8 MB serialized canvas, 24k Mermaid characters per block. The server validates source size and disallows risky directives but does not perform full Mermaid syntax parsing. Automatic layout uses stored block bounds. Browser renders visible blocks and reduces detail when zoomed out. 

## Release gate
Run npm run check, npm test, npm run build. Run authenticated web and embedded browser smoke tests, D1 migration and concurrency tests, image fallback, mobile input, and existing deck/quiz regression tests. Current implementation is a development candidate, not a tested release.

Added a minimap, block size and lock controls. Two-finger pinch is not yet implemented; buttons and wheel zoom are available.
