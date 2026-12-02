import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync, readdirSync} from 'node:fs';
import worker, {callTool} from '../worker/index.js';

const base = 'https://noodl.example.com';
const question = (index, extra = {}) => ({
  id: `q-${index}`, stem: `Question ${index}`,
  options: [{id: 'A', text: 'First'}, {id: 'B', text: 'Second'}],
  correctOptionId: 'B', explanation: 'The second option is correct.',
  source: {document: 'Private source reference'}, ...extra,
});

function fixture() {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec('PRAGMA foreign_keys=ON');
  for (const migration of readdirSync('migrations').sort()) sqlite.exec(readFileSync(`migrations/${migration}`, 'utf8'));
  const DB = {
    prepare(sql) {
      return {bind(...args) {
        return {sql, args, first: async () => sqlite.prepare(sql).get(...args),
          all: async () => ({results: sqlite.prepare(sql).all(...args)}),
          run: async () => ({meta: sqlite.prepare(sql).run(...args)})};
      }};
    },
    async batch(statements) {
      sqlite.exec('BEGIN');
      try {
        const results = statements.map(({sql, args}) => sql.startsWith('SELECT')
          ? {results: sqlite.prepare(sql).all(...args)} : {meta: sqlite.prepare(sql).run(...args)});
        sqlite.exec('COMMIT');
        return results;
      } catch (error) {
        sqlite.exec('ROLLBACK');
        throw error;
      }
    },
  };
  const env = {DB, TRUSTED_SITES_PROXY: 'true', PUBLIC_SITE_URL: base,
    ASSETS: {fetch: async request => new Response(readFileSync(`public${new URL(request.url).pathname}`, 'utf8'))},
    MEDIA: {get: async key => ({body: key})}};
  const tool = (name, args, owner = 'alice') => callTool(name, env, owner, args);
  const request = (path, {method = 'GET', body, owner} = {}) => worker.fetch(new Request(new URL(path, base), {
    method, headers: {'Content-Type': 'application/json', ...(owner ? {'oai-authenticated-user-id': owner} : {})},
    body: body === undefined ? undefined : JSON.stringify(body),
  }), env, {});
  return {sqlite, tool, request};
}

test('public quiz is pageable, withholds solutions until grading, and writes no attempts', async () => {
  const {sqlite, tool, request} = fixture();
  const {quizId} = await tool('create_quiz_set', {title: 'Shared bank', questions: Array.from({length: 21}, (_, i) => question(i))});
  const create = await request('/api/quizzes/shares', {method: 'POST', body: {quizId}, owner: 'alice'});
  assert.equal(create.status, 201);
  const {url} = await create.json();
  const path = new URL(url).pathname;
  const shell = await request(path);
  assert.equal(shell.status, 200);
  assert.equal(shell.headers.get('x-robots-tag'), 'noindex, nofollow');
  assert.match(await shell.text(), /shared-quiz\.js/);
  const page = await (await request(`${path}/questions`)).json();
  assert.equal(page.total, 21);
  assert.equal(page.questions.length, 20);
  assert.deepEqual(Object.keys(page.questions[0]).sort(), ['id','imageAssetId','options','requiresImage','stem']);
  assert.equal(page.owner_id, undefined);
  assert.equal(page.quizId, undefined);
  const second = await (await request(`${path}/questions?offset=20&revision=1`)).json();
  assert.equal(second.questions[0].id, 'q-20');
  const grade = await request(`${path}/grade`, {method: 'POST', body: {revision: 1, offset: 20, answers: {'q-0': 'A', 'q-20': 'B'}}});
  assert.equal(grade.status, 200);
  const result = await grade.json();
  assert.deepEqual([result.score, result.total, result.unanswered], [1, 21, 19]);
  assert.equal(result.items[0].correctOptionId, 'B');
  assert.match(result.items[0].explanation, /correct/);
  assert.equal(result.items[0].source, undefined);
  assert.equal(sqlite.prepare('SELECT count(*) n FROM quiz_attempts').get().n, 0);
  assert.equal((await request(`${path}/grade`, {method: 'POST', body: {revision: 1, offset: 0, answers: {'q-0': 'Z'}}})).status, 400);
  await tool('append_quiz_questions', {quizId, expectedRevision: 1, operationId: 'append', questions: [question(21)]});
  assert.equal((await request(`${path}/questions?revision=1`)).status, 409);
  assert.equal((await request(`${path}/grade`, {method: 'POST', body: {revision: 1, offset: 0, answers: {}}})).status, 409);
});

test('publishing is opt-in, owner scoped, revocable, and expires', async () => {
  const {sqlite, tool, request} = fixture();
  const {quizId} = await tool('create_quiz_set', {title: 'Private until shared', questions: [question(0)]});
  assert.equal((await request('/api/quizzes/shares', {method: 'POST', body: {quizId}})).status, 401);
  assert.equal((await request('/api/quizzes/shares', {method: 'POST', body: {quizId}, owner: 'bob'})).status, 404);
  assert.deepEqual(await tool('app_list_quiz_shares', {quizId}), {shares: []});
  const first = await tool('app_create_quiz_share', {quizId});
  assert.notEqual(sqlite.prepare('SELECT token_hash FROM quiz_shares').get().token_hash, new URL(first.url).pathname.split('/').at(-1));
  const second = await tool('app_create_quiz_share', {quizId});
  assert.equal((await request(first.url)).status, 404);
  assert.equal((await request(second.url)).status, 200);
  assert.equal((await request('/api/quizzes/shares/revoke', {method: 'POST', body: {shareId: second.shareId}, owner: 'bob'})).status, 404);
  await tool('app_revoke_quiz_share', {shareId: second.shareId});
  assert.equal((await request(`${second.url}/questions`)).status, 404);
  const third = await tool('app_create_quiz_share', {quizId});
  sqlite.prepare('UPDATE quiz_shares SET expires_at=? WHERE id=?').run('2020-01-01', third.shareId);
  assert.equal((await request(third.url)).status, 404);
});

test('shared quiz token serves only the approved images used by that quiz', async () => {
  const {sqlite, tool, request} = fixture();
  const image = '00000000-0000-4000-8000-000000000001';
  const privateImage = '00000000-0000-4000-8000-000000000002';
  const insert = sqlite.prepare(`INSERT INTO media(id,owner_id,storage_key,mime,width,height,bytes,hash,status,provenance_json,visual_review_json,created_at)
    VALUES(?,'alice',?,'image/png',1,1,1,'hash','approved','{}','{}','2026-01-01')`);
  insert.run(image, 'referenced bytes');
  insert.run(privateImage, 'private bytes');
  const {quizId} = await tool('create_quiz_set', {title: 'Image quiz', questions: [question(0, {imageAssetId: image})]});
  const {url, shareId} = await tool('app_create_quiz_share', {quizId});
  const response = await request(`${url}/media/${image}`);
  assert.equal(await response.text(), 'referenced bytes');
  assert.equal(response.headers.get('content-type'), 'image/png');
  assert.equal((await request(`${url}/media/${privateImage}`)).status, 404);
  await tool('app_revoke_quiz_share', {shareId});
  assert.equal((await request(`${url}/media/${image}`)).status, 404);
});
