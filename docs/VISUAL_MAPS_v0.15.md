# Noodl v0.15 — Visual Maps (implemented source)

**Status:** implemented and tested locally; **NOT** automatically deployed to the live ChatGPT Site, not automatically pushed to GitHub.

This is the implementation of `docs/VISUAL_MAPS_PLAN_v0.15.md` in GitHub. This source bundle was based on the **v0.14 Large Quiz Banks** source (including quiz ordering, attempt reset/deletion, and interrupted-save fixes already merged there). Do **not** blindly overwrite a different GitHub or production branch. Verify the head commit and merge changes through review.

## What was implemented

- Separate **Maps** navigation and **Visual Maps** folder library (independent of Flashcards, Quiz, SRS and their review history).
- Three layout renderers with Noodl's existing violet/cream look: `mindmap` (expand/collapse tree), `flowchart` (steps with **explicit** labeled outgoing relationships, not invented sequential arrows), and `comparison` (comparison cards).
- **Learn** mode reveals selected-node summary/detail/source/image, while **Quick Review** hides it until requested; no scoring or timer.
- Phone-responsive views at 320 px and 390 px and desktop at 1366 px, with pan/scroll and manual zoom (75–150%).
- Optional images by `imageAssetId`, referencing already-owned, approved Noodl R2 media. **Text-only maps require no media**. Missing optional images leave text intact; explicitly required images mark only the affected node as incomplete.
- Links to child maps by owner-authorized `childMapId`; reject cycles on edit.
- Web API and MCP CRUD plus folder creation, owner isolation, revision guard, and idempotency for mutations.
- Local demo map when the app is opened without a connected cloud account; **demo data is not uploaded to production**.

## Data and migrations

`migrations/0009_visual_maps.sql` creates `visual_maps` and `visual_map_folders` only. Existing tables, deck cards, quizzes, review histories, and deck sharing are untouched. Back up the **same** D1 and retain the **same** R2 bucket. Apply the migration **once** before releasing code. Do not run or reset the complete migrations directory against populated production.

Map content is JSON with stable node IDs and explicit connections. Node and edge counts, hierarchy depth and document size have no map-level cap. Migration 0011 stores large documents in parts. Node fields: `id`, `parentId?`, `label`, `summary?`, `detail?`, `source?`, `imageAssetId?`, `imageRequirement?`, `childMapId?`. Three layouts: mindmap, flowchart, comparison. The validator requires an existing referenced owner image **when an imageAssetId is supplied**; if none is supplied, the map remains valid. `required_for_node` without an image is allowed as an incomplete draft, not a global error.

All UI text, link labels, summaries and source labels are HTML-escaped. No model-provided JavaScript is executed. Native Mermaid source is rendered as an isolated SVG image. The renderer is controlled by application code.

## MCP contract

Tools present in source after deployment (they **do not exist** in the older live connector yet):

| Tool | Required inputs | Result |
|---|---|---|
| `list_visual_maps` | none | Paginated summaries, no full map JSON |
| `get_visual_map` | `mapId` | Full owner map with `revision` |
| `create_visual_map` | `operationId,title,layout,nodes` | New map ID and revision 1; `edges` and `folderId` optional |
| `patch_visual_map` | `operationId,mapId,expectedRevision,changes` | Atomic targeted edit, updated revision |
| `delete_visual_map` | `operationId,mapId,expectedRevision` | Soft-deletion of the selected map only |
| `list_visual_map_folders` | none | Owner folders, independently of deck/quiz folders |
| `create_visual_map_folder` | `operationId,name` | New folder ID; `parentId` optional |

`app_visual_map_snapshot` is app-only. Existing `app_snapshot` now includes `visualMaps` and `visualMapFolders`, and HTTP endpoints expose `/api/visual-maps` and owner-authorized `/api/visual-maps/:id`.

Example:

```json
{
  "operationId": "unique-uuid-for-this-exact-call",
  "title": "Asma — ringkasan",
  "layout": "mindmap",
  "nodes": [
    {"id":"asma","label":"Asma","parentId":null,"summary":"Gambaran umum berdasarkan modul."},
    {"id":"mekanisme","label":"Mekanisme","parentId":"asma","summary":"Peradangan dan perubahan aliran udara.","detail":"Penjelasan lebih lengkap sesuai sumber.","source":{"document":"modul.pdf","page":8}}
  ],
  "edges": [{"from":"asma","to":"mekanisme","label":"memiliki mekanisme"}]
}
```

A targeted MCP revision:

```json
{
  "operationId": "a-new-uuid",
  "mapId": "map-id-from-create-or-list",
  "expectedRevision": 1,
  "changes": [{"op":"update_node","nodeId":"mekanisme","fields":{"summary":"Ringkasan yang telah diverifikasi ulang."}}]
}
```

Supported patch ops: `add_node`, `update_node`, `remove_node` (`cascade:true` must be explicit to remove children), `add_edge`, `remove_edge`, `set_layout`, `set_title`, `set_folder`. Each call is all-or-nothing. Reusing an `operationId` with different arguments returns an error, rather than silently accepting it. Stale `expectedRevision` fails without partial writes. These are backend rules, not merely model instructions.

To attach an original image, use the existing deployed media tools to import its **real bytes**, check stored pixels/source, obtain a valid `imageAssetId`, then patch the exact node. Do not invent image IDs or claim a source was read if not accessible. The map itself remains usable before media attaches.

## Testing

```bash
npm run check
npm test
python scripts/smoke_visual_maps_v015.py
python scripts/smoke_deep_cards.py
```

- New node tests: 10 checks for text-only maps, read/write, duplicate retries, optimistic edit conflicts, folder isolation, source media ownership, submap cycles, soft deletion, and HTML-escape/Quick Review.
- Full regression suite: 123/123 node tests at packaging time.
- Chromium smoke tests for Learn/Quick Review, expand/collapse, node selection, zoom and back on 1366×900, 390×844 and 320×568.
- This is a local test; it **cannot** prove production deployment, real authenticated Site behavior, or cloud R2 byte availability.

## Deployment, release boundaries, and troubleshooting

1. Back up production D1; retain trusted owner identity and R2 configuration.
2. Verify the live source branch and current GitHub changes, especially v0.14 Quiz changes. Merge v0.15 on top, not the reverse.
3. Apply `0009_visual_maps.sql` only to the existing D1 binding.
4. Deploy Worker, public assets including `visualMapsView.js` and `visual-maps.css`, and `public/sw.js` together. Do not use an old cached frontend or an old Worker registry.
5. Refresh ChatGPT's MCP registration. Verify `get_capabilities.version === "0.15.0"` AND actual availability of `create_visual_map`, `get_visual_map`, and `patch_visual_map` in `tools/list`.
6. Run authenticated smoke: create text-only map → open in the app → patch one node → refresh → attach an actually stored image → Quick Review → cross-account read must fail.
7. If `Tool not found` occurs, inspect the **live** `tools/list`: a code release alone is insufficient. If `/api/visual-maps` reports `no such table`, apply the migration to the **correct** existing DB.

**Not implemented in this MVP:** manual freeform diagram editor, Mermaid import/export, timeline, public map sharing, auto-creation of Flashcards/Quiz from a map, automatic wrong-question-to-concept recommendations. These are future features and should not be presented as live.
