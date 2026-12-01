import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {callTool,TOOLS} from '../worker/index.js';

function fixture(){
 const sqlite=new DatabaseSync(':memory:');
 sqlite.exec('PRAGMA foreign_keys=ON');
 for(const name of ['0001.sql','0002_visual_validation.sql','0003_chunked_media_upload.sql','0004_folders.sql','0005_deep_cards.sql','0006_retire_media_approval.sql','0007_deck_shares.sql','0008_batch_quiz.sql','0009_visual_maps.sql','0010_quiz_items.sql'])sqlite.exec(readFileSync('migrations/'+name,'utf8'));
 const DB={prepare(sql){return {bind(...args){return {sql,args,first:async()=>sqlite.prepare(sql).get(...args),all:async()=>({results:sqlite.prepare(sql).all(...args)}),run:async()=>({meta:{changes:sqlite.prepare(sql).run(...args).changes}})}}}},async batch(queries){sqlite.exec('BEGIN');try{const data=queries.map(q=>({meta:{changes:sqlite.prepare(q.sql).run(...q.args).changes}}));sqlite.exec('COMMIT');return data;}catch(e){sqlite.exec('ROLLBACK');throw e;}}};
 return {DB,sqlite};
}
const q=n=>({stem:`Soal ke-${n}: pilih jawaban terbaik`,options:[{id:'A',text:'Salah'},{id:'B',text:'Benar'},{id:'C',text:'Pengecoh'}],correctOptionId:'B',explanation:'Jawaban B benar berdasarkan definisi latihan.',clue:n%3===0?'Pertimbangkan definisi.':undefined,requiresImage:false});
async function largeBank(env,total=1000){
 const created=await callTool('create_quiz_set',env,'alice',{operationId:'large-create',title:'Bank Besar',questions:Array.from({length:100},(_,i)=>q(i))});
 let revision=created.revision;
 for(let start=100;start<total;start+=50){const response=await callTool('append_quiz_questions',env,'alice',{quizId:created.quizId,expectedRevision:revision,operationId:`chunk-${start}`,questions:Array.from({length:Math.min(50,total-start)},(_,i)=>q(start+i))});revision=response.revision;}
 return {quizId:created.quizId,revision};
}

test('MCP advertises scale and safe append',()=>{
 for(const name of ['append_quiz_questions','list_quiz_questions','get_quiz_question_order'])assert(TOOLS.some(t=>t.name===name),name);
 const create=TOOLS.find(t=>t.name==='create_quiz_set'),append=TOOLS.find(t=>t.name==='append_quiz_questions');
 assert.equal(create.inputSchema.properties.questions.maxItems,100);
 assert.equal(append.inputSchema.properties.questions.maxItems,50);
 assert.equal(TOOLS.find(t=>t.name==='app_start_quiz_attempt').inputSchema.properties.questionLimit.maximum,1000);
});

test('a 1000-question bank can be created in 19 bounded batches, paginated, and examined',async()=>{
 const env=fixture(),bank=await largeBank(env);
 const cap=await callTool('get_capabilities',env,'alice',{});assert.equal(cap.quiz.maxQuestionsPerBank,1000);
 const sets=(await callTool('list_quiz_sets',env,'alice',{})).quizSets;assert.equal(sets[0].questionCount,1000);
 const page=await callTool('list_quiz_questions',env,'alice',{quizId:bank.quizId,offset:980,limit:50});
 assert.equal(page.questions.length,20);assert.equal(page.total,1000);assert.equal(page.hasMore,false);
 assert.equal(page.questions.at(-1).stem,q(999).stem);
 const order=await callTool('get_quiz_question_order',env,'alice',{quizId:bank.quizId,limit:1000});
 assert.equal(order.questions.length,1000);assert.equal(order.questions[900].number,901);
 const attempt=await callTool('app_start_quiz_attempt',env,'alice',{quizId:bank.quizId,shuffleQuestions:false,shuffleOptions:false});
 assert.equal(attempt.questions.length,1000);assert.equal(attempt.questions[999].stem,q(999).stem);
 assert.equal(attempt.questions[0].correctOptionId,undefined);
 const answer=await callTool('app_answer_quiz_question',env,'alice',{attemptId:attempt.attemptId,expectedRevision:1,questionId:attempt.questions[999].id,selectedOptionId:'B'});
 await callTool('app_submit_quiz_attempt',env,'alice',{attemptId:attempt.attemptId,expectedRevision:answer.revision});
 const analysis=await callTool('get_quiz_attempt_analysis',env,'alice',{attemptId:attempt.attemptId,onlyMistakes:true,limit:1000});
 assert.equal(analysis.summary.total,1000);assert.equal(analysis.summary.score,1);assert.equal(analysis.items.length,999);
});

test('500-question subset and later range share bank but not review history',async()=>{
 const env=fixture(),bank=await largeBank(env,550);
 const a=await callTool('app_start_quiz_attempt',env,'alice',{quizId:bank.quizId,questionOffset:0,questionLimit:250,shuffleQuestions:false});
 const b=await callTool('app_start_quiz_attempt',env,'alice',{quizId:bank.quizId,questionOffset:250,questionLimit:250,shuffleQuestions:false});
 assert.equal(a.questions.length,250);assert.equal(b.questions.length,250);
 assert.equal(a.questions[0].stem,q(0).stem);assert.equal(b.questions[0].stem,q(250).stem);
 const change=await callTool('update_quiz_set',env,'alice',{quizId:bank.quizId,expectedRevision:bank.revision,title:'Bank Besar Baru'});
 assert.equal(change.questionCount,550);
 assert.equal((await callTool('app_get_quiz_attempt',env,'alice',{attemptId:a.attemptId})).questions[0].stem,q(0).stem);
 await assert.rejects(callTool('app_start_quiz_attempt',env,'alice',{quizId:bank.quizId,questionOffset:999,questionLimit:1}),/No quiz questions/);
});

test('append retries are idempotent; stale revision, excessive size and ownership are protected',async()=>{
 const env=fixture(),bank=await largeBank(env,950);
 const request={quizId:bank.quizId,expectedRevision:bank.revision,operationId:'remaining-50',questions:Array.from({length:50},(_,i)=>q(950+i))};
 const first=await callTool('append_quiz_questions',env,'alice',request);
 const again=await callTool('append_quiz_questions',env,'alice',request);
 assert.deepEqual(again,first);assert.equal(first.questionCount,1000);
 await assert.rejects(callTool('append_quiz_questions',env,'alice',{...request,questions:[q(2000)]}),/Operation ID already used/);
 await assert.rejects(callTool('append_quiz_questions',env,'alice',{...request,operationId:'overflow',expectedRevision:first.revision,questions:[q(1000)]}),/at most 1000/);
 await assert.rejects(callTool('append_quiz_questions',env,'bob',{...request,operationId:'bob-append'}),/Quiz not found/);
 await assert.rejects(callTool('append_quiz_questions',env,'alice',{...request,operationId:'stale-append'}),/revision changed/i);
 assert.equal(env.sqlite.prepare('SELECT count(*) n FROM quiz_questions').get().n,1000);
});

test('bulk reorder does not change old snapshot or lose questions',async()=>{
 const env=fixture(),bank=await largeBank(env,300);
 const a=await callTool('app_start_quiz_attempt',env,'alice',{quizId:bank.quizId,shuffleQuestions:false});
 const ord=(await callTool('get_quiz_question_order',env,'alice',{quizId:bank.quizId,limit:1000})).questions;
 const ordered=ord.map(q=>q.id).reverse();
 await callTool('update_quiz_set',env,'alice',{quizId:bank.quizId,expectedRevision:bank.revision,questionOrder:ordered});
 const after=await callTool('list_quiz_questions',env,'alice',{quizId:bank.quizId,limit:2});
 assert.equal(after.questions[0].id,ord.at(-1).id);
 assert.equal((await callTool('app_get_quiz_attempt',env,'alice',{attemptId:a.attemptId})).questions[0].id,ord[0].id);
});

for(const size of [400,1000])test('all answers survive reconnect and double submit at '+size,async()=>{
 const env=fixture();
 const questions=Array.from({length:size},(_,i)=>({...q(i),explanation:'Pembahasan. '.repeat(400)}));
 const bank=await callTool('create_quiz_set',env,'alice',{title:'Long bank',questions:questions.slice(0,100)});
 let revision=1;
 for(let i=100;i<size;i+=50){
  const appended=await callTool('append_quiz_questions',env,'alice',{quizId:bank.quizId,expectedRevision:revision,operationId:'append-'+i,questions:questions.slice(i,i+50)});
  revision=appended.revision;
 }
 const attempt=await callTool('app_start_quiz_attempt',env,'alice',{quizId:bank.quizId});
 const attemptId=attempt.attemptId;
 revision=1;
 for(let i=0;i<size;i+=20){
  const args={attemptId,expectedRevision:revision,operationId:'batch-'+i,changes:attempt.questions.slice(i,i+20).map(q=>({questionId:q.id,selectedOptionId:'B',flagged:false,confidence:2}))};
  const saved=await callTool('app_save_quiz_answers',env,'alice',args);
  assert.deepEqual(await callTool('app_save_quiz_answers',env,'alice',args),saved);
  revision=saved.revision;
 }
 const restored=await callTool('app_get_quiz_attempt',env,'alice',{attemptId});
 assert.equal(Object.keys(restored.answers).length,size);
 assert.equal(restored.answers[attempt.questions.at(-1).id].selectedOptionId,'B');
 const args={attemptId,expectedRevision:revision};
 const result=await callTool('app_submit_quiz_attempt',env,'alice',args);
 assert.equal(result.summary.score,size);
 assert.deepEqual((await callTool('app_submit_quiz_attempt',env,'alice',args)).summary,result.summary);
 const page=await callTool('get_quiz_attempt_analysis',env,'alice',{attemptId,offset:size-20,limit:20});
 assert.equal(page.items.length,20);
 assert.equal(page.items[19].explanation,questions[size-1].explanation.trim());
});

test('legacy answers migrate and disjoint changes from two tabs can merge',async()=>{
 const env=fixture(),call=(name,args)=>callTool(name,env,'alice',args);
 const bank=await call('create_quiz_set',{title:'Legacy',questions:[q(1),q(2)]});
 const a=await call('app_start_quiz_attempt',{quizId:bank.quizId});
 const [x,y]=a.questions;
 const contents=a.questions.map(item=>({...item,correctOptionId:'B',explanation:'Detail'}));
 const answers={[x.id]:{selectedOptionId:'A',flagged:true,answeredAt:'2026-01-01T00:00:00Z'}};
 env.sqlite.prepare('DELETE FROM quiz_attempt_items WHERE attempt_id=?').run(a.attemptId);
 env.sqlite.prepare('UPDATE quiz_attempts SET snapshot_json=?,answers_json=?,item_count=NULL WHERE id=?').run(JSON.stringify(contents),JSON.stringify(answers),a.attemptId);
 const read=()=>call('app_get_quiz_attempt',{attemptId:a.attemptId});
 assert.deepEqual((await read()).answers,answers);
 const write=(qid,op)=>call('app_save_quiz_answers',{attemptId:a.attemptId,expectedRevision:1,operationId:op,changes:[{questionId:qid,selectedOptionId:'B'}]});
 await write(x.id,'first');
 await write(y.id,'second');
 await assert.rejects(write(x.id,'older'),/revision changed/i);
 const saved=await read();assert.equal(saved.answers[x.id].flagged,true);assert.equal(saved.answers[y.id].selectedOptionId,'B');
 await call('app_reset_quiz_attempt',{attemptId:a.attemptId,expectedRevision:saved.revision});
 await assert.rejects(write(y.id,'after-reset'),/revision changed/i);
 assert.deepEqual((await read()).answers,{});
});
