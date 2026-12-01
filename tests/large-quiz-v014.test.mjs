import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {callTool,TOOLS} from '../worker/index.js';

function fixture(){
 const sqlite=new DatabaseSync(':memory:');
 sqlite.exec('PRAGMA foreign_keys=ON');
 for(const name of ['0001.sql','0002_visual_validation.sql','0003_chunked_media_upload.sql','0004_folders.sql','0005_deep_cards.sql','0006_retire_media_approval.sql','0007_deck_shares.sql','0008_batch_quiz.sql','0009_visual_maps.sql'])sqlite.exec(readFileSync('migrations/'+name,'utf8'));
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

test('long explanations never create an un-submittable 1000-question exam',async()=>{
 const env=fixture();const first=await callTool('create_quiz_set',env,'alice',{title:'Wordy explanations',questions:[{...q(0),explanation:'x'.repeat(7000)}]});
 let rev=first.revision;
 for(let n=1;n<260;n+=50){const res=await callTool('append_quiz_questions',env,'alice',{quizId:first.quizId,expectedRevision:rev,operationId:`long-${n}`,questions:Array.from({length:Math.min(50,260-n)},(_,i)=>({...q(n+i),explanation:'x'.repeat(7000)}))});rev=res.revision;}
 await assert.rejects(callTool('app_start_quiz_attempt',env,'alice',{quizId:first.quizId,shuffleQuestions:false}),/too large for one attempt/i);
 const bounded=await callTool('app_start_quiz_attempt',env,'alice',{quizId:first.quizId,questionLimit:100,shuffleQuestions:false});
 assert.equal(bounded.questions.length,100);
});

test('aggregate D1 row limit is checked, even when each JSON column fits separately',async()=>{
 const env=fixture();const created=await callTool('create_quiz_set',env,'alice',{title:'Combined D1 row guard',questions:Array.from({length:100},(_,i)=>({...q(i),explanation:'e'.repeat(3100)}))});
 let revision=created.revision;
 for(let start=100;start<300;start+=50){const result=await callTool('append_quiz_questions',env,'alice',{quizId:created.quizId,operationId:`combined-${start}`,expectedRevision:revision,questions:Array.from({length:50},(_,i)=>({...q(start+i),explanation:'e'.repeat(3100)}))});revision=result.revision;}
 await assert.rejects(callTool('app_start_quiz_attempt',env,'alice',{quizId:created.quizId}),/too large for one attempt/i);
 assert.equal(env.sqlite.prepare('SELECT COUNT(*) AS n FROM quiz_attempts').get().n,0);
 const small=await callTool('app_start_quiz_attempt',env,'alice',{quizId:created.quizId,questionLimit:100});
 assert.equal(small.questions.length,100);
});
