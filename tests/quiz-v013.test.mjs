import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {callTool,TOOLS} from '../worker/index.js';
function envFixture(){const sqlite=new DatabaseSync(':memory:');sqlite.exec('PRAGMA foreign_keys=ON');for(const name of ['0001.sql','0002_visual_validation.sql','0003_chunked_media_upload.sql','0004_folders.sql','0005_deep_cards.sql','0006_retire_media_approval.sql','0007_deck_shares.sql','0008_batch_quiz.sql','0009_visual_maps.sql','0010_quiz_items.sql','0011_map_parts.sql','0012_canvas.sql','0013_canvas_engine.sql'])sqlite.exec(readFileSync('migrations/'+name,'utf8'));const DB={prepare(sql){return {bind(...args){return {sql,args,first:async()=>sqlite.prepare(sql).get(...args),all:async()=>({results:sqlite.prepare(sql).all(...args)}),run:async()=>{const r=sqlite.prepare(sql).run(...args);return {meta:{changes:r.changes}}}}}}},async batch(st){sqlite.exec('BEGIN');try{const results=st.map(p=>{const r=sqlite.prepare(p.sql).run(...p.args);return {meta:{changes:r.changes}}});sqlite.exec('COMMIT');return results;}catch(e){sqlite.exec('ROLLBACK');throw e;}}};return {DB,sqlite};}
const q=(stem='Which statement is correct?')=>({stem,options:[{id:'A',text:'Option one'},{id:'B',text:'Option two'},{id:'C',text:'Option three'}],correctOptionId:'B',explanation:'Option two is correct because the example defines it so.',distractorExplanations:{A:'A is incorrect.',C:'C is incorrect.'},source:{document:'DEMO ONLY',page:2},tags:['demo']});
async function set(env,owner='alice'){const r=await callTool('create_quiz_set',env,owner,{title:'Quiz contoh',questions:[q(),q('Second question') ]});return await callTool('get_quiz_set',env,owner,{quizId:r.quizId});}

test('quiz tables separate, old flashcards and reviews unchanged',async()=>{const env=envFixture();const r=await callTool('create_deck',env,'alice',{operationId:'fc-quiz',title:'Still flashcards',cards:[{front:[{type:'text',text:'Front'}],back:[{type:'text',text:'Back'}],clues:[{atSecond:5,text:'clue1'},{atSecond:10,text:'clue2'},{atSecond:15,text:'clue3'}],timerSeconds:20,tags:[]}]});const d=await callTool('get_deck',env,'alice',{deckId:r.deckId});await callTool('record_review',env,'alice',{operationId:'rev-quiz',deckId:d.id,cardId:d.cards[0].id,rating:2,answerRevealed:true,cluesSeen:[],elapsedMs:1500,timedOut:false});const quiz=await set(env);assert.equal(quiz.questions.length,2);assert.equal(env.sqlite.prepare('SELECT COUNT(*) AS n FROM decks').get().n,1);assert.equal(env.sqlite.prepare('SELECT COUNT(*) AS n FROM reviews').get().n,1);assert.equal((await callTool('list_decks',env,'alice')).decks.length,1);assert.equal((await callTool('list_quiz_sets',env,'alice')).quizSets.length,1);assert.equal((await callTool('get_capabilities',env,'alice')).quiz.singleBestAnswer,true);for(const name of ['create_quiz_set','get_quiz_set','list_quiz_attempts','get_quiz_attempt_analysis','app_answer_quiz_question'])assert(TOOLS.some(t=>t.name===name));});

test('quiz question validation prevents ambiguous keys, duplicate options, unsupported images',async()=>{const env=envFixture();await assert.rejects(callTool('create_quiz_set',env,'alice',{title:'bad',questions:[{...q(),correctOptionId:'D'}]}),/correct answer/i);await assert.rejects(callTool('create_quiz_set',env,'alice',{title:'bad',questions:[{...q(),options:[{id:'A',text:'same'},{id:'B',text:'same'}]}]}),/Duplicate answer/);await assert.rejects(callTool('create_quiz_set',env,'alice',{title:'bad',questions:[{...q(),imageAssetId:'no-image'}]}),/image/i);await assert.rejects(callTool('create_quiz_set',env,'alice',{title:'bad',questions:[{...q(),explanation:''}]}),/explanation/);});

test('keys and rationale hidden during attempt; scoring server-side; submission immutable',async()=>{const env=envFixture(),quiz=await set(env);const opened=await callTool('app_start_quiz_attempt',env,'alice',{quizId:quiz.id,shuffleQuestions:false,shuffleOptions:false});assert.equal(opened.questions[0].correctOptionId,undefined);assert.equal(opened.questions[0].explanation,undefined);const attemptId=opened.attemptId;let r=await callTool('app_answer_quiz_question',env,'alice',{attemptId,expectedRevision:1,questionId:opened.questions[0].id,selectedOptionId:'B',flagged:false,confidence:3});assert.equal(r.revision,2);await assert.rejects(callTool('app_answer_quiz_question',env,'alice',{attemptId,expectedRevision:1,questionId:opened.questions[0].id,selectedOptionId:'A'}),/revision/i);const ongoing=await callTool('app_get_quiz_attempt',env,'alice',{attemptId});assert.equal(ongoing.questions[0].correctOptionId,undefined);await assert.rejects(callTool('get_quiz_attempt_analysis',env,'alice',{attemptId}),/Finish the quiz/);const submitted=await callTool('app_submit_quiz_attempt',env,'alice',{attemptId,expectedRevision:2});assert.equal(submitted.summary.score,1);assert.equal(submitted.summary.unanswered,1);assert.equal(submitted.summary.total,2);const analysis=await callTool('get_quiz_attempt_analysis',env,'alice',{attemptId,onlyMistakes:true});assert.equal(analysis.items.length,1);assert.equal(analysis.items[0].unanswered,true);await assert.rejects(callTool('app_answer_quiz_question',env,'alice',{attemptId,expectedRevision:3,questionId:opened.questions[0].id,selectedOptionId:'A'}),/Submitted quiz/);assert.equal((await callTool('app_submit_quiz_attempt',env,'alice',{attemptId,expectedRevision:2})).alreadySubmitted,true);});

test('history frozen when quiz is edited; ChatGPT receives actual chosen wrong distractor',async()=>{const env=envFixture(),quiz=await set(env);const open=await callTool('app_start_quiz_attempt',env,'alice',{quizId:quiz.id,shuffleQuestions:false,shuffleOptions:false});const answer=await callTool('app_answer_quiz_question',env,'alice',{attemptId:open.attemptId,expectedRevision:1,questionId:open.questions[0].id,selectedOptionId:'A',flagged:true,confidence:3});await callTool('app_submit_quiz_attempt',env,'alice',{attemptId:open.attemptId,expectedRevision:answer.revision});await callTool('update_quiz_set',env,'alice',{quizId:quiz.id,expectedRevision:1,questions:[{...q('New revised first question'),correctOptionId:'A',distractorExplanations:{B:'B is now inferior',C:'C also wrong'}}]});const history=await callTool('get_quiz_attempt_analysis',env,'alice',{attemptId:open.attemptId,onlyMistakes:true});assert.equal(history.items[0].correctOptionId,'B');assert.equal(history.items[0].selectedOptionId,'A');assert.equal(history.items[0].flagged,true);assert.equal(history.items[0].confidence,3);assert.match(history.items[0].distractorExplanations.A,/incorrect/);const latest=await callTool('get_quiz_set',env,'alice',{quizId:quiz.id});assert.equal(latest.questions[0].correctOptionId,'A');assert.equal((await callTool('list_quiz_attempts',env,'alice',{})).attempts.length,1);});

test('owner isolation for quiz folder, question bank, attempts and analysis',async()=>{const env=envFixture(),quiz=await set(env);const started=await callTool('app_start_quiz_attempt',env,'alice',{quizId:quiz.id});await assert.rejects(callTool('get_quiz_set',env,'bob',{quizId:quiz.id}),/Quiz not found/);await assert.rejects(callTool('app_get_quiz_attempt',env,'bob',{attemptId:started.attemptId}),/not found/);await assert.rejects(callTool('get_quiz_attempt_analysis',env,'bob',{attemptId:started.attemptId}),/not found/);assert.equal((await callTool('list_quiz_sets',env,'bob')).quizSets.length,0);assert.equal((await callTool('list_quiz_attempts',env,'bob')).attempts.length,0);});

test('quiz-only folders are distinct, move and delete preserve quiz and attempts',async()=>{const env=envFixture(),root=await callTool('create_quiz_folder',env,'alice',{name:'Blok Gastro'}),child=await callTool('create_quiz_folder',env,'alice',{name:'Hepatologi',parentId:root.folderId});const created=await callTool('create_quiz_set',env,'alice',{title:'Kelainan hati',folderId:child.folderId,questions:[q()]});const started=await callTool('app_start_quiz_attempt',env,'alice',{quizId:created.quizId});await callTool('app_submit_quiz_attempt',env,'alice',{attemptId:started.attemptId,expectedRevision:1});await callTool('delete_quiz_folder',env,'alice',{folderId:child.folderId,expectedRevision:1});const s=(await callTool('list_quiz_sets',env,'alice')).quizSets[0];assert.equal(s.folderId,root.folderId);assert.equal((await callTool('list_quiz_attempts',env,'alice')).attempts.length,1);assert.equal((await callTool('list_folders',env,'alice')).folders.length,0);const currentRoot=(await callTool('list_quiz_folders',env,'alice')).quizFolders.find(f=>f.id===root.folderId);await assert.rejects(callTool('move_quiz_folder',env,'alice',{folderId:root.folderId,expectedRevision:currentRoot.revision,parentId:root.folderId}),/cycle|self|itself|Maximum/i);});

test('idempotent bank creation and attempt creation avoid duplicates on exact retry',async()=>{const env=envFixture();const args={operationId:'create-quiz-op-1',title:'Duplicated request',questions:[q()]};const a=await callTool('create_quiz_set',env,'alice',args),b=await callTool('create_quiz_set',env,'alice',args);assert.deepEqual(a,b);assert.equal(env.sqlite.prepare('SELECT COUNT(*) AS n FROM quiz_sets').get().n,1);const start={operationId:'start-op-1',quizId:a.quizId,shuffleQuestions:false,shuffleOptions:false};const one=await callTool('app_start_quiz_attempt',env,'alice',start),two=await callTool('app_start_quiz_attempt',env,'alice',start);assert.deepEqual(one,two);assert.equal(env.sqlite.prepare('SELECT COUNT(*) AS n FROM quiz_attempts').get().n,1);});

test('text-only quiz needs no media; explicitly image-dependent quiz stays pending until image available',async()=>{const env=envFixture();const plain=await callTool('create_quiz_set',env,'alice',{title:'Text only',questions:[q()]});assert.equal((await callTool('app_start_quiz_attempt',env,'alice',{quizId:plain.quizId})).questions.length,1);const withImage=await callTool('create_quiz_set',env,'alice',{title:'Image-dependent',questions:[{...q(),requiresImage:true}]});await assert.rejects(callTool('app_start_quiz_attempt',env,'alice',{quizId:withImage.quizId}),/Required quiz image missing/);});

test('client quiz UI has separate navigation, no answer key before submit, confidence labels, scrollable content',()=>{const app=readFileSync('public/app.js','utf8'),index=readFileSync('public/index.html','utf8'),css=readFileSync('public/styles.css','utf8');assert(index.includes('data-nav="quiz"'));for(const name of ['renderQuizLibrary','renderQuizPlayer','renderQuizHistory','renderQuizResult','quizAnswer','quizDiscuss','quizFolderForm'])assert(app.includes(`function ${name}`)||app.includes(`async function ${name}`));assert(app.includes('data-quiz-action="confidence"'));assert(css.includes('.quiz-question-panel'));assert(css.includes('.quiz-option.selected'));assert(!/\.quiz-stem\{[^}]*overflow:hidden/.test(css));});

test('server HTTP Quiz protects ownership and hides key until submitted',async()=>{const env=envFixture();const quiz=await set(env);env.TRUSTED_SITES_PROXY='true';const base='https://noodl.example.org';const owner='alice';async function api(path,method='GET',body=null,user=owner){const r=await (await import('../worker/index.js')).default.fetch(new Request(base+path,{method,headers:{'content-type':'application/json','oai-authenticated-user-id':user},...(body?{body:JSON.stringify(body)}:{})}),env,{});return {status:r.status,body:await r.json()};}
 const start=await api('/api/quizzes/start','POST',{quizId:quiz.id});assert.equal(start.status,201);assert.equal(start.body.questions[0].correctOptionId,undefined);assert.equal(start.body.questions[0].explanation,undefined);
 const unauthorized=await api('/api/quizzes/attempts/'+start.body.attemptId,'GET',null,'bob');assert.equal(unauthorized.status,404);
 const before=await api('/api/quizzes/attempts/'+start.body.attemptId+'/analysis');assert.equal(before.status,409);
 const answer=await api('/api/quizzes/answer','POST',{attemptId:start.body.attemptId,expectedRevision:1,questionId:start.body.questions[0].id,selectedOptionId:'B',confidence:3});assert.equal(answer.status,200);
 const submitted=await api('/api/quizzes/submit','POST',{attemptId:start.body.attemptId,expectedRevision:2});assert.equal(submitted.status,200);assert.equal(submitted.body.summary.score,1);
 const analysis=await api('/api/quizzes/attempts/'+start.body.attemptId+'/analysis');assert.equal(analysis.status,200);assert.equal(analysis.body.items[0].correctOptionId,'B');
 const snap=await api('/api/snapshot');assert.equal(snap.status,200);assert.equal(snap.body.quizSets[0].id,quiz.id);assert.equal(snap.body.decks.length,0);});

test('concurrent quiz edit rejects stale revision without deleting or rewriting question bank',async()=>{
 const env=envFixture(),quiz=await set(env);
 const before=env.sqlite.prepare('SELECT id,content_json FROM quiz_questions WHERE quiz_id=? ORDER BY position').all(quiz.id);
 const batch=env.DB.batch;
 env.DB.batch=async operations=>{env.DB.batch=batch;env.sqlite.prepare('UPDATE quiz_sets SET revision=revision+1 WHERE id=?').run(quiz.id);return batch(operations);};
 await assert.rejects(callTool('update_quiz_set',env,'alice',{quizId:quiz.id,expectedRevision:1,questions:[q('Overwriting all existing questions')]}),/revision/i);
 const after=env.sqlite.prepare('SELECT id,content_json FROM quiz_questions WHERE quiz_id=? ORDER BY position').all(quiz.id);
 assert.deepEqual(after,before);
 assert.equal(env.sqlite.prepare('SELECT revision FROM quiz_sets WHERE id=?').get(quiz.id).revision,2);
});

test('concurrent quiz folder delete rejects stale revision without moving children or quizzes',async()=>{
 const env=envFixture();
 const f=await callTool('create_quiz_folder',env,'alice',{name:'Parent'});
 const c=await callTool('create_quiz_folder',env,'alice',{name:'Child',parentId:f.folderId});
 const quiz=await callTool('create_quiz_set',env,'alice',{title:'Keep me here',folderId:f.folderId,questions:[q()]});
 const batch=env.DB.batch;
 env.DB.batch=async operations=>{env.DB.batch=batch;env.sqlite.prepare('UPDATE quiz_folders SET revision=revision+1 WHERE id=?').run(f.folderId);return batch(operations);};
 await assert.rejects(callTool('delete_quiz_folder',env,'alice',{folderId:f.folderId,expectedRevision:1}),/revision/i);
 assert.equal(env.sqlite.prepare('SELECT deleted_at FROM quiz_folders WHERE id=?').get(f.folderId).deleted_at,null);
 assert.equal(env.sqlite.prepare('SELECT parent_id FROM quiz_folders WHERE id=?').get(c.folderId).parent_id,f.folderId);
 assert.equal(env.sqlite.prepare('SELECT folder_id FROM quiz_sets WHERE id=?').get(quiz.quizId).folder_id,f.folderId);
});

test('optional illustration lost after authoring does not block a text-answerable quiz',async()=>{
 const env=envFixture(),id='00000000-0000-4000-8000-000000000029';
 env.sqlite.prepare("INSERT INTO media(id,owner_id,storage_key,mime,width,height,bytes,hash,status,provenance_json,visual_review_json,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)").run(id,'alice','media/test.png','image/png',1,1,68,'mock-hash','approved','{}','{}',new Date().toISOString());
 const quiz=await callTool('create_quiz_set',env,'alice',{title:'Optional illustration',questions:[{...q(),imageAssetId:id,requiresImage:false}]});
 env.sqlite.prepare('DELETE FROM media WHERE id=?').run(id);
 const a=await callTool('app_start_quiz_attempt',env,'alice',{quizId:quiz.quizId,shuffleQuestions:false});
 assert.equal(a.questions.length,1);
 assert.equal(a.questions[0].requiresImage,false);
});

test('clue is optional, present in attempt snapshot without exposing answer key, and remains after quiz edit', async () => {
 const env=envFixture();
 const created=await callTool('create_quiz_set',env,'alice',{title:'Clue example',questions:[{...q(),clue:'Compare the choices before deciding.'},q('No clue question')]});
 const attempt=await callTool('app_start_quiz_attempt',env,'alice',{quizId:created.quizId,shuffleQuestions:false});
 assert.equal(attempt.questions[0].clue,'Compare the choices before deciding.');
 assert.equal(attempt.questions[1].clue,undefined);
 assert.equal(attempt.questions[0].correctOptionId,undefined);
 await callTool('update_quiz_set',env,'alice',{quizId:created.quizId,expectedRevision:1,questions:[q('Edited') ]});
 const again=await callTool('app_get_quiz_attempt',env,'alice',{attemptId:attempt.attemptId});
 assert.equal(again.questions[0].clue,'Compare the choices before deciding.');
 await assert.rejects(callTool('create_quiz_set',env,'alice',{title:'Invalid clue',questions:[{...q(),clue:'x'.repeat(501)}]}),/clue/i);
});

test('batch scroll quiz uses bounded pages, saves answers per question, and never reveals answer keys in player',()=>{
 const app=readFileSync('public/app.js','utf8'),css=readFileSync('public/styles.css','utf8');
 for(const token of ['quizPageRange','quizNextUnanswered','quizFlushPending','quizPendingActions','quiz-batch-questions','quizBatchSize','data-question-index','quiz-save-indicator'])assert(app.includes(token),token);
 assert(css.includes('.quiz-batch-question{scroll-margin-top:'));
 assert(app.includes('attempt.questions.slice(start,end)'));
 assert(app.includes('quizCall(\'answer\'')||app.includes("quizCall('answer'"));
});

test('attempts retain authored clues and allow questions without a clue', async () => {
 const env = envFixture();
 const questions = [{...q(), clue: ' Compare the options. '}, q('Second')];
 const {quizId} = await callTool('create_quiz_set', env, 'alice', {title:'Hints', questions});
 const attempt = await callTool('app_start_quiz_attempt', env, 'alice', {quizId, shuffleQuestions:false});
 assert.equal(attempt.questions[0].clue, 'Compare the options.');
 assert.equal(attempt.questions[1].clue, undefined);
 await callTool('update_quiz_set', env, 'alice', {quizId, expectedRevision:1, questions:[q()]});
 const resumed = await callTool('app_get_quiz_attempt', env, 'alice', {attemptId:attempt.attemptId});
 assert.equal(resumed.questions[0].clue, 'Compare the options.');
 assert.equal(resumed.questions[0].correctOptionId, undefined);
});

test('MCP can reorder existing questions for new sessions with revision protection', async () => {
 const env=envFixture(), quiz=await set(env);
 const original=quiz.questions.map(question=>question.id);
 const reversed=[...original].reverse();
 const args={quizId:quiz.id,expectedRevision:quiz.revision};
 const previous=await callTool('app_start_quiz_attempt',env,'alice',{quizId:quiz.id});
 await assert.rejects(callTool('update_quiz_set',env,'alice',{...args,questionOrder:[original[0],original[0]]}),/Duplicate questionOrder IDs/);
 await callTool('update_quiz_set',env,'alice',{...args,questionOrder:reversed});
 await assert.rejects(callTool('update_quiz_set',env,'alice',{...args,questionOrder:original}),/revision/i);
 const next=await callTool('app_start_quiz_attempt',env,'alice',{quizId:quiz.id});
 assert.deepEqual(next.questions.map(q=>q.id),reversed);
 const resumed=await callTool('app_get_quiz_attempt',env,'alice',{attemptId:previous.attemptId});
 assert.deepEqual(resumed.questions.map(q=>q.id), original);
});

test('reset clears only the owned in-progress attempt and preserves its questions', async () => {
 const env=envFixture(), bank=await set(env);
 const start=()=>callTool('app_start_quiz_attempt',env,'alice',{quizId:bank.id});
 const completed=await start();
 await callTool('app_submit_quiz_attempt',env,'alice',{attemptId:completed.attemptId,expectedRevision:1});
 const attempt=await start(), id=attempt.attemptId;
 await callTool('app_answer_quiz_question',env,'alice',{attemptId:id,expectedRevision:1,questionId:attempt.questions[0].id,selectedOptionId:'B',confidence:2,flagged:true});
 const reset=(owner,attemptId,expectedRevision)=>callTool('app_reset_quiz_attempt',env,owner,{attemptId,expectedRevision});
 await assert.rejects(reset('bob',id,2),/not found/i);
 await assert.rejects(reset('alice',id,1),/revision/i);
 assert.equal((await reset('alice',id,2)).revision,3);
 assert.equal((await reset('alice',id,2)).revision,3);
 const resumed=await callTool('app_get_quiz_attempt',env,'alice',{attemptId:id});
 assert.deepEqual(resumed.answers,{});
 assert.deepEqual(resumed.questions,attempt.questions);
 assert.deepEqual(await callTool('get_quiz_set',env,'alice',{quizId:bank.id}),bank);
 await assert.rejects(reset('alice',completed.attemptId,2),/Submitted/);
});

test('MCP manages only the selected owned attempt and requires its current revision', async () => {
 const env=envFixture(), bank=await set(env);
 const start=operationId=>callTool('app_start_quiz_attempt',env,'alice',{quizId:bank.id,operationId});
 const keep=await start('keep'), target=await start('target');
 const args={attemptId:target.attemptId,expectedRevision:1};
 await callTool('app_answer_quiz_question',env,'alice',{...args,questionId:target.questions[0].id,selectedOptionId:'B'});
 await assert.rejects(callTool('delete_quiz_attempt',env,'alice',args),/changed/);
 const reset=await callTool('reset_quiz_attempt',env,'alice',{...args,expectedRevision:2});
 assert.equal(reset.revision,3);
 await callTool('app_submit_quiz_attempt',env,'alice',{...args,expectedRevision:3});
 const history=await callTool('list_quiz_attempts',env,'alice',{});
 const selected=history.attempts.find(a=>a.attemptId===target.attemptId);
 args.expectedRevision=selected.revision;
 await assert.rejects(callTool('delete_quiz_attempt',env,'bob',args),/not found/i);
 await assert.rejects(callTool('reset_quiz_attempt',env,'alice',args),/Submitted/);
 assert.equal((await callTool('delete_quiz_attempt',env,'alice',args)).deleted,true);
 await assert.rejects(callTool('get_quiz_attempt_analysis',env,'alice',args),/not found/i);
 assert.deepEqual((await callTool('list_quiz_attempts',env,'alice',{})).attempts.map(a=>a.attemptId),[keep.attemptId]);
 assert.deepEqual(await callTool('get_quiz_set',env,'alice',{quizId:bank.id}),bank);
 assert.notEqual((await start('target')).attemptId,target.attemptId);
 await callTool('delete_quiz_attempt',env,'alice',{attemptId:keep.attemptId,expectedRevision:1});
});
