# Noodl v0.12 — In-app navigation, manual refresh, revocable live deck sharing

## What ships

- Global **← Back**: closes an open modal first; in a nested folder returns to its parent; from a player returns to the preceding in-app route. Browser history Back is also supported through `pushState`/`popstate`. Never requires closing the ChatGPT app.
- Global **↻ Refresh**: reads the latest owner-scoped cloud snapshot, flushes the pending review queue where possible, and preserves the active card by its stable ID. Offline/failed refresh keeps existing cached data intact. Refresh deduplicates locally queued reviews that are already acknowledged by cloud.
- **← Previous Card**: navigates within the currently opened session without creating or undoing a review. Already-reviewed cards in the same session are read-only on revisit, preventing a second accidental rating. **Berikutnya** returns forward; Undo remains the deliberate action to retract the last recorded rating. OSCE procedure order, Deep Card page swipe and timer behavior are retained.
- **Bagikan** per deck: generates a 256-bit random HTTPS bearer link, valid 30 days by default (1–90 days through MCP); creating a new link immediately revokes previous active links. Owner can revoke immediately in the UI or MCP.
- **Public read-only viewer**: anyone with a live link can read that deck's current cards and images, one card at a time, flip to answer, navigate previous/next, and manually Refresh to see owner updates. No account review, personal stats or folder data is returned. Recipients cannot modify the owner's deck. This is **not** collaborative editing or recipient SRS and does **not** share the entire account database.

## Back-end migration, do not switch databases

Apply `migrations/0007_deck_shares.sql` to the **SAME D1** used by v0.11 after a backup. Keep the **SAME R2 bucket**, Worker identity proxy and account ID mapping. Previous migrations 0001–0006 must already be applied. The migration only adds `deck_shares` and its indexes; it does not mutate existing decks, cards, reviews, folders, or media.

Set `assets.run_worker_first` to include `"/s/*"` (in addition to private `"/api/*"` and `"/mcp"`) so that public share routes execute the Worker ahead of static-asset routing; this is included in `wrangler.jsonc.example`. The route still needs to be reachable anonymously at the hosting edge.

Deploy the new Worker, `public/app.js`, `public/index.html`, `public/styles.css`, `public/shared.html`, `public/shared.js`, `public/shared.css` and service worker. Do not forget `worker/sharing.js`, otherwise the routes fail.

Recommended environment:

```text
PUBLIC_SITE_URL=https://<your-public-noodl-worker-or-site-origin>
```

Use the real HTTPS origin without a trailing path; links are `{PUBLIC_SITE_URL}/s/{secret}`. A fallback site URL exists for the original Noodl host, but set this explicitly if hosting elsewhere.

**Public routing requirement**: GET `/s/<token>`, `/s/<token>/deck`, `/s/<token>/media/<mediaId>` must reach this Worker **without the account identity proxy's login requirement**. The Worker validates the secret and deck ownership internally. Other `/api/*` and `/mcp` routes MUST remain private under trusted identity (`TRUSTED_SITES_PROXY=true` and spoof-resistant `x-openai-user-id` at ingress). Do not expose `/api/snapshot` or R2 storage publicly. If the hosting platform prevents anonymous access entirely, links are not publicly usable there; publish the public `/s/*` routes on an appropriate authenticated-at-origin Worker domain and set `PUBLIC_SITE_URL` correctly.

## MCP tools

`create_deck_share({deckId,expiresDays?})`: returns one new URL and revokes older active URLs for this deck. This operation is **not idempotent**: repeated calls rotate links. `list_deck_shares({})` returns owner-only metadata without secret tokens. `revoke_deck_share({shareId})` revokes access. Refresh MCP discovery after publishing v0.12. Embedded UI uses these tools directly; standalone authenticated browser uses `GET/POST /api/shares` and `POST /api/shares/revoke`.

## Public-link privacy and edge cases

- An owner must explicitly press **Bagikan** or call the create-share tool; links are never generated just by opening a deck.
- Anyone in possession of the link can read **all the shared deck's current card content**, including descriptions and source references. Do not publish sensitive patient data or copyrighted material you lack rights to redistribute.
- The random 32-byte token is delivered **once**; only its SHA-256 digest is stored in `deck_shares`. Refreshing the owner page cannot recover the old URL. Create a replacement link if lost (which revokes the old one).
- A link expires or can be revoked at any time; revoked or expired links produce HTTP 404.
- Owners and recipients have no shared review state. A recipient sees a **read-only flashcard viewer**, not a copy in their own deck library. Cloning, collaborative editing and multi-account SRS are deferred deliberately until explicit permissions and identity handling are designed.
- Images are served only if currently referenced by that shared deck, belong to the owner, are in the approved state, and exist in R2. Other private images remain inaccessible even if an attacker guesses a media ID. Removing image references or revoking the link cuts off image access.
- Shared decks update **live on the server**; viewers press Refresh to fetch current revision. No background polling/websocket was added. This avoids unexpected bandwidth and prevents in-progress reading from being replaced without consent.
- Public HTML uses strict Content-Security-Policy, `no-store`, `no-referrer`, `noindex`, and DOM `textContent` rather than rendering card content as raw HTML. External embeds and scripts in cards are not executed.
- Text-only decks share normally, without a media requirement. Missing images are shown as unavailable by the browser rather than silently becoming another owner's assets.

## Acceptance checks

```bash
npm run check
npm test
python scripts/smoke_navigation_share_v012.py
python scripts/smoke_shared_viewer_v012.py
python scripts/smoke_visual_front_v011.py
python scripts/smoke_osce.py
```

Tests use real SQLite via Node and Chromium browser fixtures. These are local integration/simulation tests; a real public link through the hosting platform and multi-account authorization still need production verification. Required production gate: verify `get_capabilities.version == 0.12.0`, create a test share, open it in a **private browser without login**, confirm one revised card and its image, confirm unrelated private decks/reviews do not leak, revoke it, then confirm HTTP 404 from the same link. Verify refresh and previous-card review count in the actual embedded ChatGPT UI.

## Deployment reminder

Releasing a ZIP does **not** update the connected plugin or deploy the Worker. Backup D1 before migration, deploy against the **existing identity and storage**, refresh the app's MCP catalog, and check real version plus test share before telling people the feature is live. Existing 17 SKILL LAB decks / 351 cards should remain untouched by this migration.
