import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import worker,{callTool,TOOLS} from '../worker/index.js';
import {createDeckShare,listDeckShares,revokeDeckShare,getSharedDeck,serveSharedImage} from '../worker/sharing.js';

function fixture(){
 const sqlite=new DatabaseSync(':memory:');sqlite.exec('PRAGMA foreign_keys=ON');
 for(const migration of ['0001.sql','0002_visual_validation.sql','0003_chunked_media_upload.sql','0004_folders.sql','0005_deep_cards.sql','0006_retire_media_approval.sql','0007_deck_shares.sql'])sqlite.exec(readFileSync('migrations/'+migration,'utf8'));
 const DB={prepare(sql){return {bind(...args){return {sql,args,first:async()=>sqlite.prepare(sql).get(...args),all:async()=>({results:sqlite.prepare(sql).all(...args)}),run:async()=>sqlite.prepare(sql).run(...args)}}}},async batch(statements){sqlite.exec('BEGIN');try{const result=statements.map(s=>sqlite.prepare(s.sql).run(...s.args));sqlite.exec('COMMIT');return result;}catch(e){sqlite.exec('ROLLBACK');throw e;}}};
 const storage=new Map(),MEDIA={async get(key){const value=storage.get(key);return value?{body:new Blob([value]).stream()}:null;}};
 return {DB,MEDIA,sqlite,storage,PUBLIC_SITE_URL:'https://noodl.example.org'};
}
const card=(name='Question')=>({front:[{type:'text',text:name}],back:[{type:'text',text:'Only the owner controls ratings.'}],clues:[{atSecond:5,text:'A'},{atSecond:10,text:'B'},{atSecond:15,text:'C'}],tags:[],timerSeconds:20});
async function deck(env,owner='alice'){
 const result=await callTool('create_deck',env,owner,{operationId:'deck-'+owner,title:'OSCE Demonstration',cards:[card()]});
 return await callTool('get_deck',env,owner,{deckId:result.deckId});
}
const tokenFrom=url=>url.split('/').at(-1);

test('new migration preserves all old decks and reviews; server lists share tools',async()=>{
 const env=fixture();const d=await deck(env);
 await callTool('record_review',env,'alice',{operationId:'review-1',deckId:d.id,cardId:d.cards[0].id,rating:3,answerRevealed:true,cluesSeen:[],elapsedMs:500,timedOut:false});
 assert.equal(env.sqlite.prepare('SELECT count(*) n FROM cards').get().n,1);
 assert.equal(env.sqlite.prepare('SELECT count(*) n FROM reviews').get().n,1);
 for(const name of ['create_deck_share','list_deck_shares','revoke_deck_share'])assert(TOOLS.some(t=>t.name===name));
 const caps=await callTool('get_capabilities',env,'alice',{});assert.equal(caps.sharing.liveReadOnlyLinks,true);
});

test('live read-only link protects owner, review history and folder metadata',async()=>{
 const env=fixture(),owned=await deck(env);
 await callTool('record_review',env,'alice',{operationId:'review-2',deckId:owned.id,cardId:owned.cards[0].id,rating:1,answerRevealed:true,cluesSeen:[],elapsedMs:700,timedOut:false});
 const shared=await callTool('create_deck_share',env,'alice',{deckId:owned.id,expiresDays:14}),token=tokenFrom(shared.url);
 assert.match(token,/^[a-f0-9]{64}$/);assert.equal(shared.readOnly,true);
 assert.equal(env.sqlite.prepare('SELECT token_hash FROM deck_shares').get().token_hash!==token,true);
 const publicDeck=await getSharedDeck(env,token);
 assert.equal(publicDeck.deck.title,owned.title);assert.equal(publicDeck.deck.cards.length,1);
 for(const sensitive of ['ownerId','owner_id','reviews','folders','operations','token_hash'])assert.equal(sensitive in publicDeck,false,sensitive);
 assert.equal(JSON.stringify(publicDeck).includes('review-2'),false);
 assert.equal((await listDeckShares(env,'bob')).shares.length,0);
 await assert.rejects(callTool('create_deck_share',env,'bob',{deckId:owned.id}),/Deck not found/);
 await assert.rejects(callTool('revoke_deck_share',env,'bob',{shareId:shared.shareId}),/Share not found/);
 const d=await callTool('get_deck',env,'alice',{deckId:owned.id});
 await callTool('update_card',env,'alice',{operationId:'change1',deckId:d.id,cardId:d.cards[0].id,expectedRevision:d.revision,card:{...card('Updated question')}});
 const newer=await getSharedDeck(env,token);assert.equal(newer.deck.cards[0].front[0].text,'Updated question');
 assert.equal(env.sqlite.prepare('SELECT count(*) n FROM reviews').get().n,1);
});

test('creating new link rotates old link, revocation and expiration are enforced',async()=>{
 const env=fixture(),d=await deck(env);
 const a=await createDeckShare(env,'alice',{deckId:d.id}),b=await createDeckShare(env,'alice',{deckId:d.id,expiresDays:1});
 await assert.rejects(getSharedDeck(env,tokenFrom(a.url)),/invalid or expired/);
 assert.equal((await getSharedDeck(env,tokenFrom(b.url))).deck.title,d.title);
 assert.equal((await listDeckShares(env,'alice')).shares.filter(x=>x.active).length,1);
 await revokeDeckShare(env,'alice',{shareId:b.shareId});
 await assert.rejects(getSharedDeck(env,tokenFrom(b.url)),/invalid or expired/);
 await assert.rejects(getSharedDeck(env,'malformed-token'),/invalid or expired/);
 const c=await createDeckShare(env,'alice',{deckId:d.id});
 env.sqlite.prepare('UPDATE deck_shares SET expires_at=? WHERE id=?').run('2000-01-01T00:00:00.000Z',c.shareId);
 await assert.rejects(getSharedDeck(env,tokenFrom(c.url)),/invalid or expired/);
 await assert.rejects(createDeckShare(env,'alice',{deckId:d.id,expiresDays:91}),/expiresDays/);
});

test('public image route returns only approved images referenced by this deck and share',async()=>{
 const env=fixture(),d=await deck(env),img='00000000-0000-4000-8000-000000000123',other='00000000-0000-4000-8000-000000000124',now='2026-11-25T00:00:00.000Z';
 for(const id of [img,other]){
  const key='private/alice/'+id;env.storage.set(key,new Uint8Array([137,80,78,71]));
  env.sqlite.prepare('INSERT INTO media(id,owner_id,storage_key,mime,width,height,bytes,hash,status,provenance_json,visual_review_json,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)').run(id,'alice',key,'image/png',100,100,4,'hash','approved','{"kind":"manual","origin":"source.png"}','{}',now);
 }
 // Historical approved image is already attached; the public route checks actual card references.
 const content={...card(),front:[{type:'text',text:'Identify image'},{type:'image',assetId:img,alt:'Diagnostic image'}]};
 env.sqlite.prepare('UPDATE cards SET content_json=? WHERE id=?').run(JSON.stringify(content),d.cards[0].id);
 const link=await createDeckShare(env,'alice',{deckId:d.id}),token=tokenFrom(link.url);
 const response=await serveSharedImage(env,token,img);
 assert.equal(response.status,200);assert.equal(response.headers.get('Content-Type'),'image/png');
 assert.deepEqual([...new Uint8Array(await response.arrayBuffer())],[137,80,78,71]);
 await assert.rejects(serveSharedImage(env,token,other),/not found in shared deck/);
 env.sqlite.prepare("UPDATE media SET status='rejected' WHERE id=?").run(img);
 await assert.rejects(serveSharedImage(env,token,img),/unavailable/);
 await revokeDeckShare(env,'alice',{shareId:link.shareId});
 await assert.rejects(serveSharedImage(env,token,img),/invalid or expired/);
});

test('client navigation controls and share UI are present without forcing any media',()=>{
 const html=readFileSync('public/index.html','utf8'),app=readFileSync('public/app.js','utf8'),sw=readFileSync('public/sw.js','utf8');
 for(const control of ['id="headerBack"','id="headerRefresh"'])assert(html.includes(control));
 for(const contract of ['function previousCard()','id="playerPrevious"','data-share-deck','function backInApp()','list_deck_shares','create_deck_share'])assert(app.includes(contract),contract);
 assert(sw.includes("url.pathname.startsWith('/s/')"));
 const config=readFileSync('wrangler.jsonc.example','utf8');assert(config.includes('"/s/*"'),'Public sharing route must run Worker before static assets');
 const viewer=readFileSync('public/shared.js','utf8');assert(viewer.includes('textContent'));assert(!viewer.includes('innerHTML'));
});

test('Worker HTTP exposes only token-gated public GET; private API still requires trusted identity',async()=>{
 const env=fixture(),owned=await deck(env),link=await createDeckShare(env,'alice',{deckId:owned.id});
 env.ASSETS={async fetch(){return new Response('<html>Public preview</html>',{headers:{'Content-Type':'text/html'}})}};
 const viewer=await worker.fetch(new Request(link.url),env,{});
 assert.equal(viewer.status,200);assert.match(await viewer.text(),/Public preview/);
 assert.match(viewer.headers.get('Content-Security-Policy'),/frame-ancestors 'none'/);
 assert.equal(viewer.headers.get('Referrer-Policy'),'no-referrer');
 const publicDeck=await worker.fetch(new Request(link.url+'/deck'),env,{});assert.equal(publicDeck.status,200);assert.equal((await publicDeck.json()).deck.cards.length,1);
 const guestWrite=await worker.fetch(new Request(link.url+'/deck',{method:'POST'}),env,{});assert.equal(guestWrite.status,405);
 const privateApi=await worker.fetch(new Request('https://noodl.example.org/api/snapshot'),env,{});assert.notEqual(privateApi.status,200);
 await revokeDeckShare(env,'alice',{shareId:link.shareId});
 const revoked=await worker.fetch(new Request(link.url+'/deck'),env,{});assert.equal(revoked.status,404);
});
