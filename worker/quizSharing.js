import {digest, newToken, publicUrl, servePublicImage, tokenPattern} from './sharing.js';
import {QUIZ_MAX_QUESTIONS, questionResults} from './quizzes.js';

const PAGE_SIZE = 20;
const now = () => new Date().toISOString();

function fail(message, status = 400) {
  throw Object.assign(new Error(message), {status});
}

async function ownedQuiz(db, owner, quizId) {
  if (typeof quizId !== 'string' || !quizId || quizId.length > 120) fail('Invalid quizId');
  const quiz = await db.prepare('SELECT id,title FROM quiz_sets WHERE owner_id=? AND id=? AND deleted_at IS NULL').bind(owner, quizId).first();
  if (!quiz) fail('Quiz tidak ditemukan.', 404);
  return quiz;
}

export async function listQuizShares(env, owner, {quizId}) {
  await ownedQuiz(env.DB, owner, quizId);
  const {results} = await env.DB.prepare(`SELECT id,expires_at FROM quiz_shares
    WHERE owner_id=? AND quiz_id=? AND revoked_at IS NULL AND expires_at>? ORDER BY created_at DESC`).bind(owner, quizId, now()).all();
  return {shares: results.map(row => ({id: row.id, expiresAt: row.expires_at}))};
}

export async function createQuizShare(env, owner, {quizId}) {
  const db = env.DB;
  const quiz = await ownedQuiz(db, owner, quizId);
  const token = newToken();
  const url = publicUrl(env, token, 'q');
  const hash = await digest(token);
  const shareId = crypto.randomUUID();
  const createdAt = now();
  const expiresAt = new Date(Date.now() + 30 * 86400000).toISOString();
  await db.batch([
    db.prepare('UPDATE quiz_shares SET revoked_at=? WHERE owner_id=? AND quiz_id=? AND revoked_at IS NULL').bind(createdAt, owner, quiz.id),
    db.prepare('INSERT INTO quiz_shares(id,owner_id,quiz_id,token_hash,created_at,expires_at) VALUES(?,?,?,?,?,?)').bind(shareId, owner, quiz.id, hash, createdAt, expiresAt),
  ]);
  return {shareId, url, expiresAt};
}

export async function revokeQuizShare(env, owner, {shareId}) {
  if (typeof shareId !== 'string' || !shareId || shareId.length > 120) fail('Invalid shareId');
  const db = env.DB;
  const share = await db.prepare('SELECT id FROM quiz_shares WHERE owner_id=? AND id=?').bind(owner, shareId).first();
  if (!share) fail('Tautan tidak ditemukan.', 404);
  await db.prepare('UPDATE quiz_shares SET revoked_at=? WHERE owner_id=? AND id=? AND revoked_at IS NULL').bind(now(), owner, shareId).run();
  return {revoked: true};
}

export async function getPublicQuiz(env, token) {
  if (!tokenPattern.test(token)) fail('Tautan kuis tidak tersedia.', 404);
  const quiz = await env.DB.prepare(`SELECT q.id,q.owner_id,q.title,q.description,q.revision,
    (SELECT COUNT(*) FROM quiz_questions p WHERE p.quiz_id=q.id AND p.owner_id=q.owner_id) AS total
    FROM quiz_shares s JOIN quiz_sets q ON q.id=s.quiz_id AND q.owner_id=s.owner_id
    WHERE s.token_hash=? AND s.revoked_at IS NULL AND s.expires_at>? AND q.deleted_at IS NULL`).bind(await digest(token), now()).first();
  if (!quiz) fail('Tautan kuis tidak tersedia.', 404);
  return quiz;
}

function questionPage(db, quiz, offset) {
  const maxOffset = Math.max(0, quiz.total - 1);
  if (!Number.isInteger(offset) || offset < 0 || offset > maxOffset) fail('Halaman soal tidak tersedia.');
  return db.prepare(`SELECT p.content_json FROM quiz_questions p
    JOIN quiz_sets q ON q.id=p.quiz_id AND q.owner_id=p.owner_id
    WHERE p.owner_id=? AND p.quiz_id=? AND q.revision=? AND q.deleted_at IS NULL
    ORDER BY p.position LIMIT ? OFFSET ?`).bind(quiz.owner_id, quiz.id, quiz.revision, PAGE_SIZE, offset);
}

function parsePage(rows, quiz, offset) {
  if (rows.length !== Math.min(PAGE_SIZE, quiz.total - offset)) fail('Soal berubah. Muat ulang kuis untuk lanjut.', 409);
  return rows.map(row => JSON.parse(row.content_json));
}

export async function readPublicQuizPage(env, token, offset, revision) {
  const quiz = await getPublicQuiz(env, token);
  if (revision !== null && revision !== quiz.revision) fail('Soal berubah. Muat ulang kuis untuk lanjut.', 409);
  const {results} = await questionPage(env.DB, quiz, offset).all();
  const questions = parsePage(results, quiz, offset).map(({id, stem, options, clue, imageAssetId, requiresImage}) =>
    ({id, stem, options, clue, imageAssetId, requiresImage}));
  return {title: quiz.title, description: quiz.description, revision: quiz.revision, total: quiz.total, pageSize: PAGE_SIZE, offset, questions};
}

export async function gradePublicQuiz(env, token, {revision, offset, answers}) {
  const quiz = await getPublicQuiz(env, token);
  if (revision !== quiz.revision) fail('Soal berubah. Muat ulang kuis untuk lanjut.', 409);
  const entries = answers && typeof answers === 'object' && !Array.isArray(answers) ? Object.entries(answers) : null;
  if (!entries || entries.length > QUIZ_MAX_QUESTIONS || entries.some(([id, option]) =>
    !id || id.length > 120 || typeof option !== 'string' || !option || option.length > 24)) fail('Pilihan jawaban tidak valid.');
  const db = env.DB;
  const summary = db.prepare(`SELECT COUNT(*) AS total, COUNT(s.key) AS answered,
    COUNT(CASE WHEN s.value=json_extract(p.content_json,'$.correctOptionId') THEN 1 END) AS score,
    COUNT(CASE WHEN s.key IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM json_each(p.content_json,'$.options') opt WHERE json_extract(opt.value,'$.id')=s.value
    ) THEN 1 END) AS invalid
    FROM quiz_questions p JOIN quiz_sets q ON q.id=p.quiz_id AND q.owner_id=p.owner_id
    LEFT JOIN json_each(?) s ON s.key=p.id
    WHERE p.owner_id=? AND p.quiz_id=? AND q.revision=? AND q.deleted_at IS NULL`).bind(JSON.stringify(answers), quiz.owner_id, quiz.id, quiz.revision);
  const [counts, page] = await db.batch([summary, questionPage(db, quiz, offset)]);
  const {total, answered, score, invalid} = counts.results[0];
  if (total !== quiz.total) fail('Soal berubah. Muat ulang kuis untuk lanjut.', 409);
  if (invalid || answered !== entries.length) fail('Pilihan jawaban tidak valid.');
  const responses = Object.fromEntries(entries.map(([id, selectedOptionId]) => [id, {selectedOptionId}]));
  const items = questionResults(parsePage(page.results, quiz, offset), responses).map(
    ({questionId, selectedOptionId, correctOptionId, isCorrect, unanswered, explanation}) =>
      ({questionId, selectedOptionId, correctOptionId, isCorrect, unanswered, explanation}),
  );
  return {score, total, unanswered: total - answered, items};
}

export async function serveSharedQuizImage(env, token, mediaId) {
  const quiz = await getPublicQuiz(env, token);
  const exists = await env.DB.prepare(`SELECT 1 AS found FROM quiz_questions WHERE owner_id=? AND quiz_id=?
    AND json_extract(content_json,'$.imageAssetId')=? LIMIT 1`).bind(quiz.owner_id, quiz.id, mediaId).first();
  if (!exists || !env.MEDIA) fail('Gambar tidak tersedia.', 404);
  return servePublicImage(env, quiz.owner_id, mediaId);
}
