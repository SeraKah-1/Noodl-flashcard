# Noodl v0.13.1 — Batch Scroll Quiz

This release is a **presentation and client synchronization change**. It does not change quiz database tables, answers, score computation, ownership, MCP review history, flashcard decks or media contracts. Use the **existing D1 and R2 bindings**; do not reinitialize databases.

## Why

The previous player rendered only one multiple-choice question at a time. This adds unnecessary navigation overhead for large exams. The new player displays 20 questions per scrollable page by default, with an optional 10- or 50-question size. A 100-question quiz therefore takes five pages by default, without rendering all images at once.

## User experience

- Batch page contains independent question panels with stem, optional validated image, 2–6 options, confidence (Menebak/Ragu/Yakin), optional on-demand clue and flag.
- Answers are selected directly in place. The page does **not** rerender every time an option changes, avoiding jumping to the top of a long page.
- Progress and answered/flagged totals update instantly; question-number drawer is collapsed by default, and jumps directly to any question/page.
- “Soal belum dijawab” moves to the next unanswered question, wrapping once through the attempt.
- Back/Next operate on *groups* of questions. Exit and resume restore current index and selected page size.
- Server-side answer key and rationale remain hidden until submission. Submitted attempt snapshots and error-analysis MCP tools are unaffected.
- Text-only questions need no media; missing **optional** images still permit response. Existing image-dependent blocking is unchanged.

## Save pipeline and error handling

- The UI records the user's intent immediately and queues each answer/flag/confidence change with its question ID and attempt ID.
- Queue writes are **serial** against the revision-protected `app_answer_quiz_question` API, so quick consecutive taps never silently vanish while one request is in flight.
- The pending queue is persisted in IndexedDB. It is retained if the backend fails; a visible retry action resends the same intended values in order.
- Submission waits for the pending queue to drain. If any change failed, submission is blocked rather than silently grading an outdated state.
- If another device modifies the same attempt, the revision check fails safely. The user must reconcile or reload instead of silently overwriting somebody else's answer.
- The queue is per active attempt. Starting a different quiz while answers for the current attempt remain pending is blocked.
- Persistence is local best-effort until the backend acknowledges a write; do not claim that unsent answers are saved to the cloud.

## Compatibility with 2026-12-01 GitHub change

The source bundle includes the later `Add optional on-demand clues to batch quiz questions` functionality. `clue` is an optional field (`<=500` characters), retained in frozen attempt snapshots and revealed only through an expandable *Butuh petunjuk?* section. Questions without clues render normally.

## Acceptance tests

```
npm run check
npm test
python scripts/smoke_batch_scroll_v0131.py
python scripts/smoke_batch_retry_v0131.py
```

The browser script creates a **local demo attempt with 61 questions** and verifies 20→10 per page, navigation, click-through saving, exit/resume, submission, explanations, history and UI at 1366×900, 390×844 and 320×568. The retry smoke test injects one save failure, checks submission is disabled and confirms a successful retry. Node tests cover real SQLite server-side grading and optional clue snapshot preservation.

## Deployment checklist

1. Back up existing D1, preserve trusted user identity routing, and keep the same R2 bucket.
2. Deploy the v0.13.1 Worker and static web bundle together; do **not** run new SQL migrations.
3. Clear or update the old `public/sw.js` cache version so the new app JS/CSS appears.
4. Verify `get_capabilities().version` matches the deployed release and that the Quiz tools remain present; confirm client and MCP tool catalogs match.
5. Test a real authenticated 25+ question set: answer quickly, leave/resume, check selections from a second reload, then submit and inspect the exact recorded answer history.

**Local tests are not proof of a live deployment.** This release contains no automatic background deploy, and the running ChatGPT site must be updated separately.

## Ordering questions from ChatGPT

Read `get_quiz_question_order({quizId})` for numbered previews, IDs and the revision. Call `update_quiz_set` with `quizId`, `expectedRevision` and `questionOrder` containing every existing question ID once in the desired sequence. New attempts use that sequence by default. Earlier attempts retain their snapshot.

## Managing an attempt through MCP

Use `list_quiz_attempts` to locate an attempt by quiz, start time and status. Pass its `attemptId` and current `revision` (as `expectedRevision`) to `reset_quiz_attempt` to clear progress in an active session, or to `delete_quiz_attempt` to permanently remove that session and its analysis. Both operations preserve the question bank.
