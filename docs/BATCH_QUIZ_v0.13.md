# Noodl v0.13 — Batch Quiz, separated from Flashcards

**Status:** complete source-code implementation and local/SQLite/Chromium verification; **NOT** a claim of deployment to the connected ChatGPT Noodl plugin.

## What is actually delivered

- A new **Quiz** destination in the existing Noodl pastel/violet floating dock and home page. The original Flashcard Deck and its folders, SRS review, OSCE ordered decks and Deep Cards remain separate.
- Quiz-only nested folders and quiz banks with independently named sets. Renaming, moving or deleting a Quiz folder shell never deletes flashcards or prior quiz attempts. Sibling names are unique; nesting limited to six levels.
- **Single-best-answer multiple choice**, 2–6 distinct choices per question, one server-defined correct option, and mandatory rationale. Optional explanation for each wrong option, source document/page, tags, and optional image.
- Question images are **NOT globally mandatory**. A text-only question needs no media at all. An optional image can fail without blocking an otherwise text-answerable quiz. Only `requiresImage:true` makes an image a prerequisite for answering, in which case missing R2 bytes block attempt start or answering.
- Session player shows one question at a time; question number navigation, previous/next, flag-for-review, unanswered submit confirmation, optional **Menebak / Ragu / Yakin** confidence. Answer keys and explanation are hidden until submission.
- Answers are stored per click, guarded by attempt revision and resumable. A quiz attempt freezes an immutable **snapshot of the question text, options, answer key, explanations and sources** at start. Editing a question bank later does **not** silently recalculate old scores.
- Server grades on submission, and a permanent per-question analysis contains: original prompt, selected option, correct option, correct/incorrect/unanswered, confidence, flagged state, primary explanation, distractor explanation, source, and tags.
- Independent Quiz History with paginated results. A single button **Bahas kesalahan dengan ChatGPT** requests the connected MCP's `get_quiz_attempt_analysis` for the exact attempt; the UI does not guess a score from screenshots.
- `create_quiz_set`, `update_quiz_set`, `get_quiz_set`, `list_quiz_sets`, Quiz folder tools, `list_quiz_attempts`, and `get_quiz_attempt_analysis` are MCP-model tools. The sensitive in-progress attempt tools are **app-only** so answer keys are not sent in player payloads. (A ChatGPT model with owner access may intentionally inspect a quiz bank through `get_quiz_set`, which includes answer keys for authoring.)
- Server has optimistic revision checking on quiz and attempt updates, idempotency keys for bank/attempt creation, owner-scoped SQL, and **atomic revision gates** for destructive replacement of quiz questions or safe deletion of Quiz folder shells.

## Typical ChatGPT workflow

1. User: "Buat 30 soal pilihan ganda klinis dari file kuliah ini, satu jawaban terbaik, dengan pembahasan dan sumber slide. Simpan di folder Quiz/Blok Gastro." Extract actual content and page refs; do not invent sources or diagnoses. Call `list_quiz_folders`, `create_quiz_folder` if needed, `create_quiz_set` with one stable `operationId` and 1–100 questions.
2. User opens **Quiz → Quiz folder → Quiz bank → Mulai quiz**, answers in the Noodl player, and submits. Unanswered questions are explicitly confirmed.
3. At any later date: "Cek riwayat quiz Gastro terakhir, bahas soal yang salah, terutama jawaban salah yang kupilih dengan yakin." Call `list_quiz_attempts` to get the **real `attemptId`**, then `get_quiz_attempt_analysis({attemptId,onlyMistakes:true})`. Explain each actual choice, concept and mechanism; do not invent attempted answers or claim an incorrect MCQ has exactly one medically valid answer without checking evidence.
4. For revising questions, call `get_quiz_set` to get the current `revision`; pass `expectedRevision` to `update_quiz_set`. Existing attempt snapshots are immutable.

### Authoring schema (example; intentionally NOT a medical claim)

```json
{
  "operationId": "quiz-create-unique-retry-id-001",
  "title": "DEMO — Hitung sederhana",
  "description": "Contoh untuk memeriksa kontrak, bukan bank soal klinis",
  "questions": [
    {
      "stem": "Berapa 2 + 3?",
      "options": [
        {"id": "A", "text": "4"},
        {"id": "B", "text": "5"},
        {"id": "C", "text": "6"}
      ],
      "correctOptionId": "B",
      "explanation": "Penjumlahan dua dan tiga menghasilkan lima.",
      "distractorExplanations": {"A": "Satu lebih kecil.", "C": "Satu lebih besar."},
      "tags": ["DEMO"],
      "requiresImage": false
    }
  ]
}
```

`folderId` is optional and may be omitted for Quiz root. `source` is optional, `{ "document":"nama-yang-benar-benar-ada.pdf", "page":3 }`. `imageAssetId` is optional and must refer to owner-authorized Noodl media if provided. `requiresImage:true` is **only** for questions impossible to answer without that media. A quiz image uses the v0.10+ direct MCP media pipeline and remains subject to integrity and two source/visual checks when attached; no manual media-approval click.

### Tool separation

| Tool | Who calls | Returns |
| --- | --- | --- |
| `create_quiz_set` | ChatGPT model | Quiz ID, revision |
| `get_quiz_set` | ChatGPT model | Full questions **including keys**, only for authorized authoring/discussion |
| `update_quiz_set` | ChatGPT model | New revision; stale edits rejected |
| `list_quiz_attempts` | ChatGPT model | Authorized owner attempt summaries, pages |
| `get_quiz_attempt_analysis` | ChatGPT model | Immutable submitted attempt details; can filter mistakes |
| `app_start_quiz_attempt` | Noodl embedded UI | Frozen questions **without keys/rationales** |
| `app_answer_quiz_question` | Noodl embedded UI | Saved answer + new revision, no key |
| `app_submit_quiz_attempt` | Noodl embedded UI | Server-calculated score |
| `app_get_quiz_attempt` | Noodl embedded UI | Hidden keys pre-submit; analysis post-submit |

## Data, sync and privacy

Additive migration: `migrations/0008_batch_quiz.sql` creates `quiz_folders`, `quiz_sets`, `quiz_questions`, and `quiz_attempts`. Existing D1 `decks`, `cards`, `reviews`, `folders`, `media`, and share tables are not altered. **Use the same D1 and R2 bindings** after backup; **do not deploy to a fresh database** if preserving existing cards. Review history remains per flashcard; Quiz History remains per attempt.

Old flashcards, including 17 SKILL LAB decks and 351 cards previously reported by the connected app, are **not migrated, deleted, or rewritten by these source changes**. Their exact live state must still be checked on the production connection.

Keys are omitted from the player responses until the attempt has been submitted. The owner-authorized model-facing `get_quiz_set` intentionally includes keys so ChatGPT can compose, correct and explain questions. The server validates ownership on every read/write; private Quiz History is **not** part of the existing public deck-sharing URLs.

Local `npm run dev` runs a self-contained **DEMO** bank in IndexedDB. This does not prove owner-authenticated cloud sync. Production sync requires authenticated ChatGPT Sites/Worker routes with D1; if online actions fail, the UI should not claim they reached the cloud.

## Edge cases and acceptance tests

- **Text-only quiz:** no image dependency, no placeholder, no R2 call.
- **Illustrative image removed after authoring:** question remains answerable if `requiresImage` is false.
- **Image-dependent question without intact image bytes:** fail closed; do not allow a misleading clinical interpretation from a blank image.
- **Multiple attempts, edits after submission:** old attempt text, choices, keys, explanations and score remain frozen.
- **Owner B guessed owner A's quiz/attempt IDs:** no access.
- **Answer choices shuffled:** score by option IDs, not display letters.
- **Duplicate/retried start:** same idempotency key prevents a duplicate attempt.
- **Concurrent edit or folder delete:** atomic revision guard prevents a stale edit from deleting questions or reparenting other records.
- **Partial/unanswered quiz:** explicit confirmation to submit; unanswered reported and scored as unanswered.
- **Very long stems/options:** text wraps and remains scrollable; 320 px mobile acceptance test.
- **No access to ChatGPT MCP:** local demo remains functional, but cloud persistence and ChatGPT discussion must not be claimed.
- **Clinical ambiguity:** application can technically store/score a single-best-answer key; quality of that medical key must be checked against a trusted source, and conflicting interpretations cannot be resolved by a scoring algorithm.

```sh
npm run check
npm test
python scripts/smoke_batch_quiz_v013.py
```

Browser smoke includes 1366×900, 390×844 and 320×568, click flow create folder → start → save → leave/resume → flag → submit → result/analysis → history. The browser run deliberately disables remote Google Fonts **only in the test harness** so a network-blocked environment does not hang the local test; production design retains the existing font/style.

## Deployment

1. Back up the **existing** D1 account database; verify R2 bucket and auth identity configuration.
2. Run only `migrations/0008_batch_quiz.sql` for an already migrated v0.12 instance.
3. Deploy the v0.13 Worker, `/public` UI and shared scripts to the same origin.
4. Ensure `/api/*` is authenticated through a trusted proxy; do not enable `TRUSTED_SITES_PROXY` on an arbitrary public worker accepting spoofable identity headers. The public `/s/*` sharing route remains separate and read-only.
5. Refresh the MCP tool registry and Noodl app assets; check `get_capabilities.version === '0.13.0'` and presence of `create_quiz_set`, `list_quiz_attempts`, `get_quiz_attempt_analysis`.
6. Make a **small real test bank**, complete it, reopen its History, call analysis via ChatGPT, and verify the actual choices and score match the server.
7. Confirm existing flashcard decks, folders, ratings, optional media and public share links remain intact.

No live deployment has been performed by this source package.
