// Noodl Quiz: isolated from flashcard decks, folders and spaced repetition.
// Scoring happens ONLY server-side from an immutable per-attempt question snapshot.
const uid=()=>crypto.randomUUID(),timestamp=()=>new Date().toISOString();
// Large banks are built in small MCP calls. Keep each D1 batch far below
// Free-plan query limits and keep attempt JSON columns below D1's 2MB limit.
export const QUIZ_MAX_QUESTIONS=1000;
export const QUIZ_APPEND_MAX=50;
function questionInserts(db,owner,quizId,questions,at){
 // Five bound values per INSERT, regardless of the number of questions.
 // json_each() avoids hundreds of D1 queries and the 100-parameter limit.
 const statements=[];
 for(let i=0;i<questions.length;i+=20){
  const payload=JSON.stringify(questions.slice(i,i+20).map(q=>({id:q.id,position:q.position,contentJson:JSON.stringify(q)})));
  statements.push(db.prepare(`INSERT INTO quiz_questions(id,owner_id,quiz_id,position,content_json,created_at,updated_at)
   SELECT json_extract(value,'$.id'), ?, ?, json_extract(value,'$.position'), json_extract(value,'$.contentJson'), ?, ?
   FROM json_each(?)`).bind(owner,quizId,at,at,payload));
 }
 return statements;
}
async function payloadFingerprint(value){const bytes=new TextEncoder().encode(JSON.stringify(value));const digest=await crypto.subtle.digest('SHA-256',bytes);return Array.from(new Uint8Array(digest),x=>x.toString(16).padStart(2,'0')).join('');}

function bad(message,status=400){const e=new Error(message);e.status=status;throw e;}
function text(v,name,max=300,{optional=false}={}){if(optional&&(v===undefined||v===null))return '';if(typeof v!=='string'||(!optional&&!v.trim())||v.length>max)bad(`Invalid ${name}`);return v.trim();}
function integer(v,name,min,max){if(!Number.isInteger(v)||v<min||v>max)bad(`Invalid ${name}`);return v;}
function parent(value){if(value===undefined||value===null||value==='')return null;return text(value,'folderId',120);}
function cleanName(v){const name=text(v,'quiz folder name',72).replace(/\s+/g,' ');if(name==='.'||name==='..'||/[/\\\u0000-\u001f\u007f]/.test(name))bad('Invalid quiz folder name');return name;}
const key=v=>v.normalize('NFKC').toLocaleLowerCase('id');
const first=(db,sql,...args)=>db.prepare(sql).bind(...args).first();
const all=async(db,sql,...args)=>(await db.prepare(sql).bind(...args).all()).results;
async function changed(db,sql,...args){const ret=await db.prepare(sql).bind(...args).run();if(!ret.meta?.changes)bad('Revision changed; refresh and retry',409);return ret;}

// D1 .batch() is atomic. Insert a NOT-NULL revision guard FIRST so a concurrently
// changed quiz/folder forces the entire batch to roll back before child writes.
// A zero-change guarded UPDATE alone is insufficient: subsequent statements
// would otherwise still delete/reparent records after a revision conflict.
function atomicRevisionGuard(db,owner,table,id,revision,at){
 if(table!=='quiz_sets'&&table!=='quiz_folders')bad('Invalid revision guard table');
 return db.prepare(`INSERT INTO operations(owner_id,id,result_json,nonce,created_at) VALUES (?,?,?,CASE WHEN EXISTS (SELECT 1 FROM ${table} WHERE id=? AND owner_id=? AND revision=? AND deleted_at IS NULL) THEN ? ELSE NULL END,?)`).bind(owner,'quiz-guard-'+uid(),'{}',id,owner,revision,uid(),at);
}
function isGuardFailure(e){return /NOT NULL constraint failed: operations\.nonce/i.test(String(e));}

async function requiredFolder(env,owner,id){if(!id)return null;const found=await first(env.DB,'SELECT id,parent_id,revision FROM quiz_folders WHERE owner_id=? AND id=? AND deleted_at IS NULL',owner,id);if(!found)bad('Quiz folder not found',404);return found;}
async function folderDepth(env,owner,id){let depth=0,p=id;const seen=new Set();while(p){if(seen.has(p)||++depth>6)bad('Folder nesting limit or cycle');seen.add(p);const row=await requiredFolder(env,owner,p);p=row.parent_id;}return depth;}
export async function listQuizFolders(env,owner){return (await all(env.DB,'SELECT id,parent_id,name,revision,updated_at FROM quiz_folders WHERE owner_id=? AND deleted_at IS NULL ORDER BY name_key,id LIMIT 1001',owner)).map(r=>({id:r.id,parentId:r.parent_id,name:r.name,revision:r.revision,updatedAt:r.updated_at}));}
export async function createQuizFolder(env,owner,args){const name=cleanName(args.name),parentId=parent(args.parentId);if(parentId&&await folderDepth(env,owner,parentId)>=6)bad('Maximum six quiz folder levels');const id=uid(),at=timestamp();
 try{await env.DB.prepare('INSERT INTO quiz_folders(id,owner_id,parent_id,name,name_key,created_at,updated_at) VALUES(?,?,?,?,?,?,?)').bind(id,owner,parentId,name,key(name),at,at).run();}catch(e){if(/UNIQUE/i.test(String(e)))bad('Quiz folder name already exists here',409);throw e;}return {folderId:id,parentId,name,revision:1};}
export async function moveQuizFolder(env,owner,args){const id=text(args.folderId,'folderId',120),parentId=parent(args.parentId),rev=integer(args.expectedRevision,'expectedRevision',1,1e9);const row=await requiredFolder(env,owner,id);if(row.revision!==rev)bad('Quiz folder revision changed',409);if(row.parent_id===parentId)return {folderId:id,parentId,revision:rev};
 const allFolders=await listQuizFolders(env,owner),children=new Map();for(const f of allFolders){const c=children.get(f.parentId)||[];c.push(f.id);children.set(f.parentId,c);}
 const descendants=new Set();function walk(folder,depth){if(depth>6)bad('Maximum six quiz folder levels');if(descendants.has(folder))bad('Quiz folder cycle');descendants.add(folder);for(const c of children.get(folder)||[])walk(c,depth+1);}
 const d=await folderDepth(env,owner,parentId);walk(id,d+1);if(parentId&&descendants.has(parentId))bad('Cannot move folder into itself or its descendant');
 const collision=await first(env.DB,'SELECT id FROM quiz_folders WHERE owner_id=? AND COALESCE(parent_id,\'\')=? AND name_key=? AND deleted_at IS NULL AND id<>?',owner,parentId??'',key(allFolders.find(f=>f.id===id).name),id);if(collision)bad('Quiz folder name already exists at destination',409);
 await changed(env.DB,'UPDATE quiz_folders SET parent_id=?,revision=revision+1,updated_at=? WHERE id=? AND owner_id=? AND revision=? AND deleted_at IS NULL',parentId,timestamp(),id,owner,rev);return {folderId:id,parentId,revision:rev+1};}
export async function renameQuizFolder(env,owner,args){const id=text(args.folderId,'folderId',120),name=cleanName(args.name),rev=integer(args.expectedRevision,'expectedRevision',1,1e9);await requiredFolder(env,owner,id);try{await changed(env.DB,'UPDATE quiz_folders SET name=?,name_key=?,revision=revision+1,updated_at=? WHERE id=? AND owner_id=? AND revision=? AND deleted_at IS NULL',name,key(name),timestamp(),id,owner,rev);}catch(e){if(/UNIQUE/i.test(String(e)))bad('Quiz folder name already exists here',409);throw e;}return {folderId:id,name,revision:rev+1};}
export async function deleteQuizFolder(env,owner,args){const id=text(args.folderId,'folderId',120),rev=integer(args.expectedRevision,'expectedRevision',1,1e9),folder=await requiredFolder(env,owner,id);
 const children=await all(env.DB,'SELECT name_key FROM quiz_folders WHERE owner_id=? AND parent_id=? AND deleted_at IS NULL',owner,id);
 for(const child of children){const conflicting=await first(env.DB,'SELECT id FROM quiz_folders WHERE owner_id=? AND COALESCE(parent_id,\'\')=? AND name_key=? AND deleted_at IS NULL',owner,folder.parent_id??'',child.name_key);if(conflicting)bad('Rename conflicting child folders before deleting parent',409);}
 const at=timestamp(),db=env.DB;
 const actions=[atomicRevisionGuard(db,owner,'quiz_folders',id,rev,at),db.prepare('UPDATE quiz_folders SET deleted_at=?,revision=revision+1,updated_at=? WHERE id=? AND owner_id=? AND revision=? AND deleted_at IS NULL').bind(at,at,id,owner,rev),db.prepare('UPDATE quiz_folders SET parent_id=?,revision=revision+1,updated_at=? WHERE owner_id=? AND parent_id=? AND deleted_at IS NULL').bind(folder.parent_id,at,owner,id),db.prepare('UPDATE quiz_sets SET folder_id=?,revision=revision+1,updated_at=? WHERE owner_id=? AND folder_id=? AND deleted_at IS NULL').bind(folder.parent_id,at,owner,id)];
 let result;try{result=await db.batch(actions);}catch(e){if(isGuardFailure(e))bad('Quiz folder revision changed',409);throw e;}if(!result[1].meta?.changes)bad('Quiz folder revision changed',409);return {folderId:id,deleted:true,folderIdMovedTo:folder.parent_id};}
export async function moveQuizSet(env,owner,args){const id=text(args.quizId,'quizId',120),folderId=parent(args.folderId),revision=integer(args.expectedRevision,'expectedRevision',1,1e9);if(folderId)await requiredFolder(env,owner,folderId);await changed(env.DB,'UPDATE quiz_sets SET folder_id=?,revision=revision+1,updated_at=? WHERE id=? AND owner_id=? AND revision=? AND deleted_at IS NULL',folderId,timestamp(),id,owner,revision);return {quizId:id,folderId,revision:revision+1};}

function validateQuestion(raw,position){if(!raw||typeof raw!=='object'||Array.isArray(raw))bad(`Question ${position+1} must be an object`);
 const stem=text(raw.stem,'question stem',5000),answers=raw.options;
 if(!Array.isArray(answers)||answers.length<2||answers.length>6)bad(`Question ${position+1} requires 2..6 options`);
 const ids=new Set(),texts=new Set();const options=answers.map((v,i)=>{if(!v||typeof v!=='object')bad('Invalid answer option');const id=v.id===undefined?String.fromCharCode(65+i):text(v.id,'option ID',24);if(ids.has(id))bad('Duplicate option IDs');ids.add(id);const answer=text(v.text,'option text',2000);if(texts.has(answer.toLowerCase()))bad('Duplicate answer text');texts.add(answer.toLowerCase());return {id,text:answer};});
 const correctOptionId=text(raw.correctOptionId,'correctOptionId',24);if(!ids.has(correctOptionId))bad('Correct answer must match exactly one option ID');
 const rationale=text(raw.explanation,'explanation',10000),source=raw.source??null;let sourceData=null;
 if(source!==null){if(!source||typeof source!=='object'||Array.isArray(source))bad('Invalid source');sourceData={document:text(source.document,'source.document',500),page:source.page===undefined||source.page===null?null:integer(source.page,'source.page',1,100000)};}
 const tags=raw.tags===undefined?[]:raw.tags;if(!Array.isArray(tags)||tags.length>12)bad('Invalid question tags');
 const distractorExplanations={};if(raw.distractorExplanations!==undefined){if(!raw.distractorExplanations||typeof raw.distractorExplanations!=='object'||Array.isArray(raw.distractorExplanations))bad('Invalid distractor explanations');for(const [k,v] of Object.entries(raw.distractorExplanations)){if(!ids.has(k)||k===correctOptionId)bad('Invalid distractor target');distractorExplanations[k]=text(v,'distractor explanation',3000);}}
 const imageAssetId=raw.imageAssetId===undefined||raw.imageAssetId===null?null:text(raw.imageAssetId,'imageAssetId',120);const requiresImage=raw.requiresImage===true;
 const clue=text(raw.clue,'quiz clue',500,{optional:true});
 return {...(clue?{clue}:{}),id:raw.id?text(raw.id,'question ID',120):uid(),position,stem,options,correctOptionId,explanation:rationale,distractorExplanations,source:sourceData,tags:tags.map(x=>text(x,'tag',60)),imageAssetId,requiresImage};}
async function validateQuestionMedia(env,owner,questions){
 const ids=[...new Set(questions.map(q=>q.imageAssetId).filter(Boolean))];if(!ids.length)return;
 // One bound JSON array instead of 50 individual D1 queries per MCP append.
 const rows=await all(env.DB,"SELECT id FROM media WHERE owner_id=? AND status='approved' AND id IN (SELECT value FROM json_each(?))",owner,JSON.stringify(ids));
 const allowed=new Set(rows.map(r=>r.id));for(const id of ids)if(!allowed.has(id))bad(`Quiz image ${id} is not an owner-authorized stored image`);
}
async function verifyRequiredQuizImage(env,owner,q){if(!q.requiresImage)return;if(!q.imageAssetId)bad('Required quiz image missing: '+q.id,409);const row=await first(env.DB,"SELECT storage_key FROM media WHERE id=? AND owner_id=? AND status='approved'",q.imageAssetId,owner);if(!row)bad('Required quiz image unavailable',409);if(!env.MEDIA)bad('Required quiz image storage unavailable',503);const blob=env.MEDIA.head?await env.MEDIA.head(row.storage_key):await env.MEDIA.get(row.storage_key);if(!blob)bad('Required quiz image bytes missing',409);}
async function ownedQuiz(env,owner,id){const row=await first(env.DB,'SELECT * FROM quiz_sets WHERE id=? AND owner_id=? AND deleted_at IS NULL',id,owner);if(!row)bad('Quiz not found',404);return row;}
export async function listQuizSets(env,owner){return (await all(env.DB,'SELECT q.id,q.title,q.description,q.folder_id,q.revision,q.updated_at,(SELECT COUNT(*) FROM quiz_questions z WHERE z.quiz_id=q.id AND z.owner_id=?) question_count FROM quiz_sets q WHERE q.owner_id=? AND q.deleted_at IS NULL ORDER BY q.updated_at DESC LIMIT 300',owner,owner)).map(r=>({id:r.id,title:r.title,description:r.description,folderId:r.folder_id,revision:r.revision,updatedAt:r.updated_at,questionCount:r.question_count}));}
export async function listQuizQuestions(env,owner,args){
 const quizId=text(args.quizId,'quizId',120);const quiz=await ownedQuiz(env,owner,quizId);
 const offset=args.offset===undefined?0:integer(args.offset,'offset',0,QUIZ_MAX_QUESTIONS);
 const limit=args.limit===undefined?30:integer(args.limit,'limit',1,50);
 const count=(await first(env.DB,'SELECT COUNT(*) count FROM quiz_questions WHERE owner_id=? AND quiz_id=?',owner,quizId)).count;
 const rows=await all(env.DB,'SELECT content_json FROM quiz_questions WHERE owner_id=? AND quiz_id=? ORDER BY position LIMIT ? OFFSET ?',owner,quizId,limit,offset);
 return {quizId,revision:quiz.revision,total:count,offset,limit,hasMore:offset+rows.length<count,questions:rows.map(r=>JSON.parse(r.content_json))};
}
export async function getQuizQuestionOrder(env,owner,args){
 const quizId=text(args.quizId,'quizId',120),quiz=await ownedQuiz(env,owner,quizId);
 const total=(await first(env.DB,'SELECT COUNT(*) count FROM quiz_questions WHERE owner_id=? AND quiz_id=?',owner,quizId)).count;
 const offset=args.offset===undefined?0:integer(args.offset,'offset',0,QUIZ_MAX_QUESTIONS);
 const limit=args.limit===undefined?100:integer(args.limit,'limit',1,QUIZ_MAX_QUESTIONS);
 const rows=await all(env.DB,'SELECT id,position,content_json FROM quiz_questions WHERE owner_id=? AND quiz_id=? ORDER BY position LIMIT ? OFFSET ?',owner,quizId,limit,offset);
 return {quizId,revision:quiz.revision,total,offset,limit,hasMore:offset+rows.length<total,questions:rows.map(r=>({id:r.id,number:r.position+1,stem:JSON.parse(r.content_json).stem.slice(0,130)}))};
}
export async function getQuizSet(env,owner,args){const id=text(args.quizId,'quizId',120),q=await ownedQuiz(env,owner,id),questions=(await all(env.DB,'SELECT id,position,content_json FROM quiz_questions WHERE owner_id=? AND quiz_id=? ORDER BY position',owner,id)).map(r=>({id:r.id,...JSON.parse(r.content_json)}));return {id:q.id,title:q.title,description:q.description,folderId:q.folder_id,revision:q.revision,questions};}
export async function createQuizSet(env,owner,args){
 const title=text(args.title,'title',160),description=text(args.description??'','description',2000,{optional:true}),folderId=parent(args.folderId);
 if(folderId)await requiredFolder(env,owner,folderId);
 if(!Array.isArray(args.questions)||args.questions.length<1||args.questions.length>100)bad('Create a quiz with 1..100 questions; append more in batches of up to 50 (max 1000 per bank)');
 const questions=args.questions.map(validateQuestion);
 if(new Set(questions.map(q=>q.id)).size!==questions.length)bad('Duplicate question IDs');
 await validateQuestionMedia(env,owner,questions);
 const operationId=args.operationId===undefined?null:text(args.operationId,'operationId',120);
 if(operationId){const old=await first(env.DB,'SELECT result_json FROM operations WHERE owner_id=? AND id=?',owner,operationId);if(old)return JSON.parse(old.result_json);}
 const id=uid(),at=timestamp(),receipt={quizId:id,folderId,revision:1,questionCount:questions.length};
 const operations=[...(operationId?[env.DB.prepare('INSERT INTO operations(owner_id,id,result_json,nonce,created_at) VALUES(?,?,?,?,?)').bind(owner,operationId,JSON.stringify(receipt),uid(),at)]:[]),env.DB.prepare('INSERT INTO quiz_sets(id,owner_id,folder_id,title,description,created_at,updated_at) VALUES(?,?,?,?,?,?,?)').bind(id,owner,folderId,title,description,at,at),...questionInserts(env.DB,owner,id,questions,at)];
 try{await env.DB.batch(operations);}catch(e){if(operationId){const old=await first(env.DB,'SELECT result_json FROM operations WHERE owner_id=? AND id=?',owner,operationId);if(old)return JSON.parse(old.result_json);}throw e;}
 return receipt;
}
export async function appendQuizQuestions(env,owner,args){
 const quizId=text(args.quizId,'quizId',120),expectedRevision=integer(args.expectedRevision,'expectedRevision',1,1e9);
 if(!Array.isArray(args.questions)||args.questions.length<1||args.questions.length>QUIZ_APPEND_MAX)bad(`Append 1..${QUIZ_APPEND_MAX} quiz questions at a time`);
 const fingerprint=await payloadFingerprint({quizId,expectedRevision,questions:args.questions});
 const operationId=text(args.operationId,'operationId',120);
 const prior=await first(env.DB,'SELECT result_json FROM operations WHERE owner_id=? AND id=?',owner,operationId);
 if(prior){const recorded=JSON.parse(prior.result_json);if(recorded.requestHash!==fingerprint)bad('Operation ID already used with different quiz content',409);return recorded;}
 const row=await ownedQuiz(env,owner,quizId);if(row.revision!==expectedRevision)bad('Quiz revision changed',409);
 const existing=(await first(env.DB,'SELECT COUNT(*) count FROM quiz_questions WHERE owner_id=? AND quiz_id=?',owner,quizId)).count;
 if(existing+args.questions.length>QUIZ_MAX_QUESTIONS)bad(`A quiz may contain at most ${QUIZ_MAX_QUESTIONS} questions`,409);
 const questions=args.questions.map((q,i)=>validateQuestion(q,existing+i));
 if(new Set(questions.map(q=>q.id)).size!==questions.length)bad('Duplicate question IDs');
 await validateQuestionMedia(env,owner,questions);
 const at=timestamp(),receipt={quizId,revision:expectedRevision+1,questionCount:existing+questions.length,appended:questions.length,previousAttemptsUnchanged:true,requestHash:fingerprint};
 const db=env.DB;
 const statements=[atomicRevisionGuard(db,owner,'quiz_sets',quizId,expectedRevision,at),db.prepare('INSERT INTO operations(owner_id,id,result_json,nonce,created_at) VALUES(?,?,?,?,?)').bind(owner,operationId,JSON.stringify(receipt),uid(),at),db.prepare('UPDATE quiz_sets SET revision=revision+1,updated_at=? WHERE id=? AND owner_id=? AND revision=? AND deleted_at IS NULL').bind(at,quizId,owner,expectedRevision),...questionInserts(db,owner,quizId,questions,at)];
 try{await db.batch(statements);}catch(e){
  const retry=await first(db,'SELECT result_json FROM operations WHERE owner_id=? AND id=?',owner,operationId);
  if(retry){const saved=JSON.parse(retry.result_json);if(saved.requestHash!==fingerprint)bad('Operation ID already used with different quiz content',409);return saved;}
  if(isGuardFailure(e))bad('Quiz revision changed',409);
  throw e;
 }
 return receipt;
}
export async function updateQuizSet(env,owner,args){
 const quizId=text(args.quizId,'quizId',120),expectedRevision=integer(args.expectedRevision,'expectedRevision',1,1e9),row=await ownedQuiz(env,owner,quizId);
 if(row.revision!==expectedRevision)bad('Quiz revision changed',409);
 const title=args.title===undefined?row.title:text(args.title,'title',160),description=args.description===undefined?row.description:text(args.description,'description',2000,{optional:true});
 if(args.questions!==undefined&&args.questionOrder!==undefined)bad('Provide questions or questionOrder, not both');
 const count=(await first(env.DB,'SELECT COUNT(*) count FROM quiz_questions WHERE owner_id=? AND quiz_id=?',owner,quizId)).count;
 let questions;
 if(args.questions!==undefined){
  if(!Array.isArray(args.questions)||args.questions.length<1||args.questions.length>200)bad('Replace up to 200 questions at a time; use append_quiz_questions for large banks or questionOrder for reordering');
  questions=args.questions.map(validateQuestion);
  if(new Set(questions.map(q=>q.id)).size!==questions.length)bad('Duplicate question IDs');
  await validateQuestionMedia(env,owner,questions);
 }
 let orderedIds;
 if(args.questionOrder!==undefined){
  if(!Array.isArray(args.questionOrder)||args.questionOrder.length!==count||count>QUIZ_MAX_QUESTIONS)bad('questionOrder must include exactly every existing question ID once');
  orderedIds=args.questionOrder.map(id=>text(id,'questionOrder ID',120));
  if(new Set(orderedIds).size!==count)bad('Duplicate questionOrder IDs');
  const known=await all(env.DB,'SELECT id FROM quiz_questions WHERE owner_id=? AND quiz_id=?',owner,quizId);
  if(orderedIds.some(id=>!known.some(x=>x.id===id)))bad('Unknown questionOrder ID');
 }
 const at=timestamp(),db=env.DB;
 const statements=[atomicRevisionGuard(db,owner,'quiz_sets',quizId,expectedRevision,at),db.prepare('UPDATE quiz_sets SET title=?,description=?,revision=revision+1,updated_at=? WHERE id=? AND owner_id=? AND revision=? AND deleted_at IS NULL').bind(title,description,at,quizId,owner,expectedRevision)];
 if(questions){statements.push(db.prepare('DELETE FROM quiz_questions WHERE quiz_id=? AND owner_id=?').bind(quizId,owner),...questionInserts(db,owner,quizId,questions,at));}
 if(orderedIds){
  // Two-phase positions avoid the UNIQUE(quiz_id,position) conflict during swaps.
  // Uses only two D1 statements, not 1000 individual UPDATE requests.
  const mapping=JSON.stringify(orderedIds.map((id,pos)=>({id,pos})));
  statements.push(db.prepare(`UPDATE quiz_questions SET position=position+? WHERE owner_id=? AND quiz_id=?`).bind(QUIZ_MAX_QUESTIONS+1,owner,quizId));
  statements.push(db.prepare(`UPDATE quiz_questions SET position=(SELECT json_extract(value,'$.pos') FROM json_each(?) WHERE json_extract(value,'$.id')=quiz_questions.id),updated_at=? WHERE owner_id=? AND quiz_id=?`).bind(mapping,at,owner,quizId));
 }
 let result;try{result=await db.batch(statements);}catch(e){if(isGuardFailure(e))bad('Quiz revision changed',409);throw e;}
 if(!result[1].meta?.changes)bad('Quiz revision changed',409);
 return {quizId,revision:expectedRevision+1,questionCount:questions?.length??count,previousAttemptsUnchanged:true};
}
export async function quizSnapshot(env,owner){return {quizSets:await listQuizSets(env,owner),quizFolders:await listQuizFolders(env,owner),quizAttempts:await listQuizAttempts(env,owner,{limit:30})};}
function shuffle(array){const copy=[...array];for(let i=copy.length-1;i>0;i--){const random=new Uint32Array(1);crypto.getRandomValues(random);const j=random[0]%(i+1);[copy[i],copy[j]]=[copy[j],copy[i]];}return copy;}
function sanitized(q){const {correctOptionId,explanation,distractorExplanations,...visible}=q;return visible;}
export function questionResults(questions,answers){return questions.map(q=>{const response=answers[q.id]??{},selectedOptionId=response.selectedOptionId??null;return {questionId:q.id,selectedOptionId,correctOptionId:q.correctOptionId,isCorrect:selectedOptionId===q.correctOptionId,unanswered:!selectedOptionId,flagged:!!response.flagged,confidence:response.confidence??null,stem:q.stem,options:q.options,explanation:q.explanation,distractorExplanations:q.distractorExplanations,source:q.source,tags:q.tags};});}
function attemptSummary(row){
 // History list queries return only scalar metadata (no 1MB result_json or snapshot_json).
 let result={};if(row.total_flat===undefined){try{result=JSON.parse(row.result_json??'{}');}catch{}}
 return {attemptId:row.id,quizId:row.quiz_id,quizTitle:row.quiz_title,quizRevision:row.quiz_revision,status:row.status,revision:row.revision,startedAt:row.started_at,submittedAt:row.submitted_at,score:row.score_flat??result.correct??null,total:row.total_flat??result.total??row.item_count??JSON.parse(row.snapshot_json).length,unanswered:row.unanswered_flat??result.unanswered??null,percent:row.percent_flat??result.percent??null};
}
async function ownedAttempt(env,owner,id){const row=await first(env.DB,'SELECT * FROM quiz_attempts WHERE id=? AND owner_id=?',id,owner);if(!row)bad('Quiz attempt not found',404);return row;}
export async function startQuizAttempt(env,owner,args){const operationId=args.operationId===undefined?null:text(args.operationId,'operationId',120);if(operationId){const old=await first(env.DB,'SELECT result_json FROM operations WHERE owner_id=? AND id=?',owner,operationId);if(old){const receipt=JSON.parse(old.result_json);return receipt.questions?receipt:getQuizAttempt(env,owner,{attemptId:receipt.attemptId});}}
 const quiz=await getQuizSet(env,owner,{quizId:args.quizId}),id=uid(),at=timestamp();
 // Range is chosen BEFORE optional shuffling, allowing a 1000-question bank
 // to be studied as four independent 250-question exams.
 const offset=args.questionOffset===undefined?0:integer(args.questionOffset,'questionOffset',0,QUIZ_MAX_QUESTIONS-1);
 const limit=args.questionLimit===undefined?QUIZ_MAX_QUESTIONS:integer(args.questionLimit,'questionLimit',1,QUIZ_MAX_QUESTIONS);
 let questions=quiz.questions.slice(offset,offset+limit);
 if(!questions.length)bad('No quiz questions at the requested range');

 // Optional illustrations may vanish after quiz creation; keep text-only questions usable.
 const imageQuestions=questions.filter(x=>x.requiresImage);
 if(imageQuestions.length<=20){for(const q of imageQuestions)await verifyRequiredQuizImage(env,owner,q);}
 else{
  // Over 20 required images: validate ownership and metadata in one D1 query;
  // check actual R2 bytes when each image loads or when its answer is saved.
  if(imageQuestions.some(q=>!q.imageAssetId))bad('Required quiz image missing',409);
  await validateQuestionMedia(env,owner,imageQuestions);
 }
 const versions=await Promise.all(questions.map(async q=>({qid:q.id,hash:await payloadFingerprint(q),content:q})));
 const hashes=new Map(versions.map(v=>[v.qid,v.hash]));
 if(args.shuffleQuestions===true)questions=shuffle(questions);questions=questions.map(q=>({...q,options:args.shuffleOptions===false?q.options:shuffle(q.options)}));
 const receipt={quizRevision:quiz.revision,score:null,percent:null,submittedAt:null,unanswered:null,total:questions.length,attemptId:id,quizId:quiz.id,quizTitle:quiz.title,revision:1,status:'in_progress',questions:questions.map(sanitized),answers:{},startedAt:at};
 const db=env.DB;
 const statements=[db.prepare("INSERT INTO quiz_attempts(id,owner_id,quiz_id,quiz_title,quiz_revision,status,snapshot_json,answers_json,started_at,item_count) VALUES(?,?,?,?,?,'in_progress','[]','{}',?,?)").bind(id,owner,quiz.id,quiz.title,quiz.revision,at,questions.length)];
 for(let pos=0;pos<questions.length;pos+=25){
  statements.push(db.prepare(`INSERT OR IGNORE INTO quiz_question_versions(owner_id,version_id,question_json)
   SELECT ?,json_extract(value,'$.hash'),json_extract(value,'$.content') FROM json_each(?)`).bind(owner,JSON.stringify(versions.slice(pos,pos+25))));
  const entries=questions.slice(pos,pos+25).map(q=>({id:q.id,version:hashes.get(q.id),order:q.options.map(o=>o.id)}));
  statements.push(db.prepare(`INSERT INTO quiz_attempt_items(attempt_id,position,question_id,version_id,option_order)
   SELECT ?,?+key,json_extract(value,'$.id'),json_extract(value,'$.version'),json_extract(value,'$.order') FROM json_each(?)`).bind(id,pos,JSON.stringify(entries)));
 }
 if(operationId) statements.push(db.prepare('INSERT INTO operations(owner_id,id,result_json,nonce,created_at) VALUES(?,?,?,?,?)').bind(owner,operationId,JSON.stringify({attemptId:id}),uid(),at));
 try{await db.batch(statements);}catch(error){
  if(operationId){
   const prior=await first(db,'SELECT result_json FROM operations WHERE owner_id=? AND id=?',owner,operationId);
   if(prior)return getQuizAttempt(env,owner,{attemptId:JSON.parse(prior.result_json).attemptId});
  }
  throw error;
 }
 return receipt;
}
async function activeItems(env,owner,id){
 const row=await ownedAttempt(env,owner,id);
 if(row.item_count!==null || row.status==='submitted')return row;
 // Move legacy in-progress snapshots on first use, atomically with their answers.
 await env.DB.batch([
  env.DB.prepare(`INSERT INTO quiz_attempt_items(attempt_id,position,question_id,last_revision,question_json,answer_json)
   SELECT a.id,q.key,json_extract(q.value,'$.id'),a.revision,q.value,r.value FROM quiz_attempts a,json_each(a.snapshot_json) q
   LEFT JOIN json_each(a.answers_json) r ON r.key=json_extract(q.value,'$.id')
   WHERE a.id=? AND a.owner_id=? AND a.item_count IS NULL`).bind(id,owner),
  env.DB.prepare("UPDATE quiz_attempts SET item_count=json_array_length(snapshot_json),snapshot_json='[]',answers_json='{}' WHERE id=? AND owner_id=? AND item_count IS NULL").bind(id,owner)
 ]);
 return ownedAttempt(env,owner,id);
}
const itemSource = ` FROM quiz_attempt_items i JOIN quiz_attempts a ON a.id=i.attempt_id
 LEFT JOIN quiz_question_versions v ON v.owner_id=a.owner_id AND v.version_id=i.version_id `;
const contentColumn = 'COALESCE(i.question_json,v.question_json)';
function frozenQuestion(record){
 const question=JSON.parse(record.question_json);
 if(record.option_order){
  const options=new Map(question.options.map(o=>[o.id,o]));
  question.options=JSON.parse(record.option_order).map(id=>options.get(id));
 }
 return question;
}
export async function getQuizAttempt(env,owner,args){
 const row=await activeItems(env,owner,text(args.attemptId,'attemptId',120));
 if(row.item_count===null)return {...attemptSummary(row),questions:JSON.parse(row.snapshot_json),answers:JSON.parse(row.answers_json),results:JSON.parse(row.result_json).items};
 const rows=await all(env.DB,`SELECT ${contentColumn} question_json,option_order,answer_json ${itemSource} WHERE attempt_id=? ORDER BY position`,row.id);
 const questions=rows.map(frozenQuestion);
 const answers=Object.fromEntries(rows.flatMap((r,i)=>r.answer_json?[[questions[i].id,JSON.parse(r.answer_json)]]:[]));
 return {...attemptSummary(row),questions:row.status==='submitted'?questions:questions.map(sanitized),answers,...(row.status==='submitted'?{results:questionResults(questions,answers)}:{})};
}
export async function saveQuizAnswers(env,owner,args){
 const id=text(args.attemptId,'attemptId',120),revision=integer(args.expectedRevision,'expectedRevision',1,1e9);
 const row=await activeItems(env,owner,id),db=env.DB;
 const jobs=args.changes;
 if(!Array.isArray(jobs)||jobs.length<1||jobs.length>20)bad('Expected 1..20 answer changes');
 const op=args.operationId?text(args.operationId,'operationId',120):null;
 const fingerprint=op?await payloadFingerprint(jobs):null;
 async function prior(){
  if(!op)return null;
  const hit=await first(db,'SELECT fingerprint,result_json FROM quiz_answer_receipts WHERE attempt_id=? AND operation_id=?',id,op);
  if(!hit)return null;
  if(hit.fingerprint!==fingerprint)bad('Operation ID already used',409);
  return JSON.parse(hit.result_json);
 }
 const replay=await prior();if(replay)return replay;
 if(row.status!=='in_progress')bad('Submitted quiz cannot be modified',409);
 const records=await all(db,`SELECT question_id,last_revision,${contentColumn} question_json,answer_json ${itemSource} WHERE attempt_id=? AND question_id IN (SELECT value FROM json_each(?))`,id,JSON.stringify(jobs.map(j=>j.questionId)));
 const indexed=new Map(records.map(r=>[r.question_id,r]));
 const changes=[];
 for(const job of jobs){
  const record=indexed.get(job.questionId);if(!record)bad('Question does not belong to this attempt');
  const q=JSON.parse(record.question_json),was=JSON.parse(record.answer_json||'{}');
  if(q.requiresImage)await verifyRequiredQuizImage(env,owner,q);
  const selected=job.selectedOptionId??null;
  if(selected!==null&&!q.options.some(o=>o.id===selected))bad('Invalid answer option');
  const confidence=job.confidence===undefined?was.confidence??null:job.confidence===null?null:integer(job.confidence,'confidence',1,3);
  const answer={selectedOptionId:selected,flagged:job.flagged===undefined?!!was.flagged:!!job.flagged,confidence,answeredAt:timestamp()};
  if(row.revision!==revision && (!op || revision>row.revision || revision<row.reset_revision || record.last_revision>revision)){
   if(!op && jobs.length===1 && row.revision===revision+1 && selected===was.selectedOptionId && job.flagged===was.flagged && job.confidence===was.confidence)
    return {revision:row.revision,answers:[{questionId:q.id,answer:was}]};
   bad('Attempt revision changed; reload your answers',409);
  }
  changes.push({questionId:q.id,answer});
 }
 const receipt={revision:row.revision+1,answers:changes};
 // A NOT NULL constraint aborts the entire batch if another writer won the revision.
 const guard=db.prepare(`UPDATE quiz_attempts SET revision=CASE WHEN revision=? AND status='in_progress' THEN revision+1 ELSE NULL END WHERE id=? AND owner_id=?`).bind(row.revision,id,owner);
 const writes=changes.map(c=>db.prepare('UPDATE quiz_attempt_items SET answer_json=?,last_revision=? WHERE attempt_id=? AND question_id=?').bind(JSON.stringify(c.answer),receipt.revision,id,c.questionId));
 if(op)writes.push(db.prepare('INSERT INTO quiz_answer_receipts VALUES(?,?,?,?)').bind(id,op,fingerprint,JSON.stringify(receipt)));
 try{await db.batch([guard,...writes]);}catch(e){const retry=await prior();if(retry)return retry;if(String(e).includes('quiz_attempts.revision'))bad('Attempt revision changed',409);throw e;}
 return receipt;
}
export async function answerQuizQuestion(env,owner,args){
 const res=await saveQuizAnswers(env,owner,{...args,changes:[args]});
 return {attemptId:args.attemptId,revision:res.revision,...res.answers[0]};
}
export async function resetQuizAttempt(env,owner,args){
 const id=text(args.attemptId,'attemptId',120),revision=integer(args.expectedRevision,'expectedRevision',1,1e9);
 const row=await ownedAttempt(env,owner,id);if(row.status!=='in_progress')bad('Submitted quiz cannot be reset',409);
 if(row.revision===revision+1 && row.answers_json==='{}' && !await first(env.DB,'SELECT 1 AS found FROM quiz_attempt_items WHERE attempt_id=? AND answer_json IS NOT NULL LIMIT 1',id))return {attemptId:id,revision:row.revision,reset:true};
 if(row.revision!==revision)bad('Attempt revision changed; refresh and retry',409);
 await env.DB.batch([
  env.DB.prepare("UPDATE quiz_attempt_items SET answer_json=NULL WHERE attempt_id=? AND EXISTS(SELECT 1 FROM quiz_attempts WHERE id=? AND owner_id=? AND revision=? AND status='in_progress')").bind(id,id,owner,revision),
  env.DB.prepare("UPDATE quiz_attempts SET answers_json='{}',reset_revision=revision+1,revision=CASE WHEN revision=? AND status='in_progress' THEN revision+1 ELSE NULL END WHERE id=? AND owner_id=?").bind(revision,id,owner)
 ]);
 return {attemptId:id,revision:revision+1,reset:true};
}
export async function deleteQuizAttempt(env,owner,args){
 const id=text(args.attemptId,'attemptId',120),revision=integer(args.expectedRevision,'expectedRevision',1,1e9);
 await ownedAttempt(env,owner,id);const db=env.DB;
 const [,removed]=await db.batch([
  db.prepare(`DELETE FROM operations WHERE owner_id=? AND json_extract(result_json,'$.attemptId')=?
   AND EXISTS(SELECT 1 FROM quiz_attempts WHERE owner_id=? AND id=? AND revision=?)`).bind(owner,id,owner,id,revision),
  db.prepare('DELETE FROM quiz_attempts WHERE owner_id=? AND id=? AND revision=?').bind(owner,id,revision)
 ]);
 if(!removed.meta?.changes)bad('Quiz attempt changed; refresh history and retry',409);
 return {attemptId:id,deleted:true};
}
export async function submitQuizAttempt(env,owner,args){const row=await ownedAttempt(env,owner,text(args.attemptId,'attemptId',120));if(row.status==='submitted')return {summary:attemptSummary(row),alreadySubmitted:true};
 const revision=integer(args.expectedRevision,'expectedRevision',1,1e9);if(revision!==row.revision)bad('Attempt revision changed; reload your answers',409);
 await activeItems(env,owner,row.id);
 const counts=await first(env.DB,`SELECT COUNT(*) total,COUNT(CASE WHEN json_extract(answer_json,'$.selectedOptionId')=json_extract(${contentColumn},'$.correctOptionId') THEN 1 END) correct,
 COUNT(CASE WHEN json_extract(answer_json,'$.selectedOptionId') IS NULL THEN 1 END) unanswered ${itemSource} WHERE attempt_id=?`,row.id);
 const result={...counts,percent:Math.round(counts.correct/counts.total*100)},at=timestamp();
 await changed(env.DB,"UPDATE quiz_attempts SET status='submitted',result_json=?,submitted_at=?,revision=revision+1 WHERE id=? AND owner_id=? AND status='in_progress' AND revision=?",JSON.stringify(result),at,row.id,owner,revision);return {summary:{...attemptSummary({...row,status:'submitted',revision:revision+1,submitted_at:at,result_json:JSON.stringify(result)})},alreadySubmitted:false};}
export async function listQuizAttempts(env,owner,args={}){
 const limit=args.limit===undefined?60:integer(args.limit,'limit',1,200),offset=args.offset===undefined?0:integer(args.offset,'offset',0,100000);
 const cols=`id,quiz_id,quiz_title,quiz_revision,status,revision,started_at,submitted_at,
  json_extract(result_json,'$.correct') score_flat,
  COALESCE(json_extract(result_json,'$.total'),item_count,json_array_length(snapshot_json)) total_flat,
  json_extract(result_json,'$.unanswered') unanswered_flat,
  json_extract(result_json,'$.percent') percent_flat`;
 const rows=args.quizId
  ?await all(env.DB,`SELECT ${cols} FROM quiz_attempts WHERE owner_id=? AND quiz_id=? ORDER BY started_at DESC,id DESC LIMIT ? OFFSET ?`,owner,text(args.quizId,'quizId',120),limit,offset)
  :await all(env.DB,`SELECT ${cols} FROM quiz_attempts WHERE owner_id=? ORDER BY started_at DESC,id DESC LIMIT ? OFFSET ?`,owner,limit,offset);
 return rows.map(attemptSummary);
}
export async function getQuizAttemptAnalysis(env,owner,args){
 const row=await ownedAttempt(env,owner,text(args.attemptId,'attemptId',120));
 if(row.status!=='submitted')bad('Finish the quiz before requesting answers and analysis',409);
 const result=JSON.parse(row.result_json),onlyMistakes=args.onlyMistakes===true;
 const offset=args.offset===undefined?0:integer(args.offset,'offset',0,QUIZ_MAX_QUESTIONS);
 const limit=args.limit===undefined?50:integer(args.limit,'limit',1,QUIZ_MAX_QUESTIONS);
 if(row.item_count!==null){
  const filter=onlyMistakes?` AND json_extract(answer_json,'$.selectedOptionId') IS NOT json_extract(${contentColumn},'$.correctOptionId')`:"";
  const rows=await all(env.DB,`SELECT ${contentColumn} question_json,option_order,answer_json ${itemSource} WHERE attempt_id=?`+filter+' ORDER BY position LIMIT ? OFFSET ?',row.id,limit,offset);
  const items=rows.map(r=>{const q=frozenQuestion(r);return questionResults([q],{[q.id]:JSON.parse(r.answer_json||'{}')})[0];});
  const totalItems=onlyMistakes?result.total-result.correct:result.total;
  return {summary:attemptSummary(row),items,totalItems,offset,limit,hasMore:offset+items.length<totalItems};
 }
 const items=onlyMistakes?result.items.filter(x=>!x.isCorrect):result.items;
 return {summary:attemptSummary(row),items:items.slice(offset,offset+limit),totalItems:items.length,offset,limit,hasMore:offset+limit<items.length,note:'Answers and keys are frozen at the attempt start. Score is not silently rescored after question edits.'};
}
