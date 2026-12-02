import {canvasLibrary,canvasShell,mountCanvas} from '/canvasView.js';
import {createJournal} from '/canvasJournal.js';
import {CardClock,dueClues,dragRating,replayReviews,isProcedureDeck,orderedProcedureCards,backPagesFor,nextBackPage} from '/shared/logic.js';
import {mediaRequirementOf,frontImageIds,knownFrontMediaReady} from '/shared/mediaPolicy.js';
// For static hosting, shared logic is copied at /shared/logic.js by build/deployment.
const $=s=>document.querySelector(s), $$=s=>[...document.querySelectorAll(s)];
const main=$('#main'),modalRoot=$('#modalRoot');
const quizSaveDialog=$('#quizSaveDialog'),quizSaveRetry=$('#quizSaveRetry');
const uuid=()=>crypto.randomUUID();
const safe=s=>String(s??'').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
const defaults={sound:true,haptics:true,timer:true,clues:true,reducedMotion:false,showSource:true};
const state={route:'home',visualMaps:[],visualMapFolders:[],visualMapFolderId:null,visualMapSearch:'',visualMap:null,visualMapStack:[],visualMode:'learn',visualSelectedId:null,visualOpenNodes:new Set(),visualRevealed:new Set(),visualZoom:1,quizzes:[],quizFolders:[],quizAttempts:[],quizFolderId:null,quizAttempt:null,quizIndex:0,quizResultPage:0,quizPageSize:20,quizPendingActions:[],quizSyncError:null,quizResult:null,quizHistoryExhausted:false,quizBrokenImages:new Set(),quizBusy:false,backend:'local',ownerId:'local',decks:[],folders:[],activeFolderId:null,reviews:[],media:[],visualBindings:[],queue:[],settings:{...defaults},session:null,modal:null,search:'',busy:false,prevReview:null,initialized:false,navTrail:[],syncing:false};
let store=null,toastTimer=null,rafId=null;
const mediaFallbackPending=new Map(),mediaFallbackFailed=new Set();
function toast(message){const el=$('#toast');el.textContent=message;el.classList.add('show');clearTimeout(toastTimer);toastTimer=setTimeout(()=>el.classList.remove('show'),3400);}
function clockMs(){return performance.now()}
function renderStatus(){const n=$('#syncStatus');n.textContent=state.backend==='embedded'?'ChatGPT MCP':state.backend==='web'?'Cloud sync':'Mode lokal';}
async function openStore(owner){
 const req=indexedDB.open('noodl-fc:'+encodeURIComponent(owner),1);
 return await new Promise((resolve,reject)=>{req.onupgradeneeded=()=>req.result.createObjectStore('kv');req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error)});
}
async function dbGet(key){if(!store)return undefined;return new Promise((resolve,reject)=>{const tx=store.transaction('kv','readonly'),q=tx.objectStore('kv').get(key);q.onsuccess=()=>resolve(q.result);q.onerror=()=>reject(q.error);});}
async function dbSet(key,value){if(!store)return;return new Promise((resolve,reject)=>{const tx=store.transaction('kv','readwrite');tx.objectStore('kv').put(value,key);tx.oncomplete=()=>resolve();tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error??new Error('Penyimpanan lokal dibatalkan'));});}
async function persist(){await dbSet('state',{decks:state.decks,folders:state.folders,quizzes:state.quizzes,quizFolders:state.quizFolders,quizAttempts:state.quizAttempts,quizHistoryRecords:state.backend==='local'?state.quizHistoryRecords:undefined,quizAttempt:state.quizAttempt,quizIndex:state.quizIndex,quizPageSize:state.quizPageSize,quizPendingActions:state.quizPendingActions,visualMaps:state.visualMaps,visualMapFolders:state.visualMapFolders,visualMap:state.backend==='local'?state.visualMap:undefined,reviews:state.reviews,media:state.backend==='local'?state.media:state.media.map(({dataUrl,...meta})=>meta),visualBindings:state.visualBindings,queue:state.queue,settings:state.settings});}
function demoDeck(){return {id:'demo-noodl',title:'Sistem Saraf — Demo',description:'Kartu contoh untuk menguji swipe, timer, clue, dan review.',revision:1,updatedAt:new Date().toISOString(),cards:[
 {id:'demo-1',front:[{type:'text',text:'Apa fungsi utama mielin pada akson neuron?'}],back:[{type:'text',text:'Meningkatkan kecepatan hantaran impuls melalui konduksi saltatori.'}],backPages:[{id:'mekanisme',kind:'explanation',title:'Mekanisme konduksi',blocks:[{type:'text',text:'Lapisan mielin mengisolasi sebagian besar membran akson. Potensial aksi dihasilkan ulang terutama pada nodus Ranvier, sehingga transmisi impuls menjadi lebih efisien.\n\nContoh ini hanya untuk demonstrasi halaman jawaban Noodl, bukan kutipan dari berkas kuliah.'}]},{id:'normal',kind:'normal',title:'Keadaan normal',blocks:[{type:'text',text:'Pada akson bermielin yang sehat, propagasi impuls terjadi lebih cepat dibandingkan banyak akson tak bermielin dengan diameter sebanding.'}]},{id:'abnormal',kind:'abnormal',title:'Jika mielin rusak',blocks:[{type:'text',text:'Kerusakan mielin dapat memperlambat atau menghambat penghantaran impuls. Konsekuensi klinis bergantung pada lokasi dan tingkat kerusakan.'}]},{id:'visual',kind:'visual',title:'Visual terverifikasi',blocks:[{type:'text',text:'Gambar slide asli atau ilustrasi tambahan baru boleh ditempel di sini setelah proses pemeriksaan sumber, pemeriksaan visual final, dan persetujuan pengguna untuk halaman ini.'}]}],clues:[{atSecond:5,text:'Berhubungan dengan lapisan pembungkus akson.'},{atSecond:10,text:'Fokus pada kecepatan rambat sinyal.'},{atSecond:15,text:'Impuls melompat antar nodus Ranvier.'}],timerSeconds:20,tags:['Neuroanatomi']},
 {id:'demo-2',front:[{type:'text',text:'Bagian neuron apa yang biasanya menerima sinyal dari sel lain?'}],back:[{type:'text',text:'Dendrit; sinyal kemudian diintegrasikan menuju badan sel.'}],clues:[{atSecond:5,text:'Struktur berbentuk cabang.'},{atSecond:10,text:'Letaknya di sekitar soma.'},{atSecond:15,text:'Namanya dimulai dengan huruf D.'}],timerSeconds:20,tags:['Neuroanatomi']},
 {id:'demo-3',front:[{type:'text',text:'Neurotransmiter utama di sambungan neuromuskular adalah?'}],back:[{type:'text',text:'Asetilkolin (acetylcholine).'}],clues:[{atSecond:5,text:'Molekul pengantar sinyal ke otot.'},{atSecond:10,text:'Berikatan dengan reseptor nikotinik.'},{atSecond:15,text:'Disingkat ACh.'}],timerSeconds:20,tags:['Fisiologi']},
 {id:'demo-4',front:[{type:'text',text:'Di mana impuls saraf mulai dipicu pada sebagian besar neuron?'}],back:[{type:'text',text:'Segmen awal akson, dekat axon hillock.'}],clues:[{atSecond:5,text:'Bukan di ujung dendrit.'},{atSecond:10,text:'Berdekatan dengan badan sel.'},{atSecond:15,text:'Daerah pemicu potensial aksi di awal akson.'}],timerSeconds:20,tags:['Fisiologi']},
 {id:'demo-5',front:[{type:'text',text:'Apa fungsi sel Schwann pada sistem saraf perifer?'}],back:[{type:'text',text:'Membentuk mielin pada akson sistem saraf perifer dan membantu regenerasi.'}],clues:[{atSecond:5,text:'Termasuk sel glia.'},{atSecond:10,text:'Berkaitan dengan mielin di saraf perifer.'},{atSecond:15,text:'Bukan oligodendrosit.'}],timerSeconds:20,tags:['Neuroanatomi']}
 ]};}
function procedureDemoDeck(){return {"title":"DEMO — Format Tilik OSCE (bukan tilik resmi)","description":"Contoh struktur metadata, bukan checklist lengkap untuk praktik klinis atau ujian. Ganti SELURUH teks dan sumber dengan tilik fakultas yang kamu pakai.","cards":[{"front":[{"type":"text","text":"Apa yang perlu dilakukan pada langkah 1 menurut tilik?"}],"back":[{"type":"text","text":"Sapa pasien dan perkenalkan diri sesuai standar komunikasi pada tilik resmi."}],"clues":[],"timerSeconds":20,"tags":["DEMO","Tilik"],"procedureStep":{"order":1,"checklistItem":"Contoh butir 1","phase":"Pembukaan","critical":false,"sourceDocument":"DEMO SAJA - ganti dengan PDF tilik resmi","sourcePage":null},"id":"demo-tilik-1","position":0},{"front":[{"type":"text","text":"Apa yang perlu dilakukan pada langkah 2 menurut tilik?"}],"back":[{"type":"text","text":"Konfirmasi identitas pasien menurut prosedur lembaga sebelum tindakan."}],"clues":[],"timerSeconds":20,"tags":["DEMO","Tilik"],"procedureStep":{"order":2,"checklistItem":"Contoh butir 2","phase":"Pembukaan","critical":false,"sourceDocument":"DEMO SAJA - ganti dengan PDF tilik resmi","sourcePage":null},"id":"demo-tilik-2","position":1},{"front":[{"type":"text","text":"Apa yang perlu dilakukan pada langkah 3 menurut tilik?"}],"back":[{"type":"text","text":"Jelaskan tujuan dan langkah umum tindakan dengan bahasa yang dipahami pasien."}],"clues":[],"timerSeconds":20,"tags":["DEMO","Tilik"],"procedureStep":{"order":3,"checklistItem":"Contoh butir 3","phase":"Penjelasan","critical":false,"sourceDocument":"DEMO SAJA - ganti dengan PDF tilik resmi","sourcePage":null},"id":"demo-tilik-3","position":2},{"front":[{"type":"text","text":"Apa yang perlu dilakukan pada langkah 4 menurut tilik?"}],"back":[{"type":"text","text":"Minta persetujuan tindakan sesuai kebijakan setempat, sebelum memulai pemeriksaan."}],"clues":[],"timerSeconds":20,"tags":["DEMO","Tilik"],"procedureStep":{"order":4,"checklistItem":"Contoh butir 4","phase":"Persetujuan","critical":false,"sourceDocument":"DEMO SAJA - ganti dengan PDF tilik resmi","sourcePage":null},"id":"demo-tilik-4","position":3},{"front":[{"type":"text","text":"Apa yang perlu dilakukan pada langkah 5 menurut tilik?"}],"back":[{"type":"text","text":"Beri kesempatan bertanya, sampaikan langkah berikutnya, dan tutup interaksi dengan sopan."}],"clues":[],"timerSeconds":20,"tags":["DEMO","Tilik"],"procedureStep":{"order":5,"checklistItem":"Contoh butir 5","phase":"Penutupan","critical":false,"sourceDocument":"DEMO SAJA - ganti dengan PDF tilik resmi","sourcePage":null},"id":"demo-tilik-5","position":4}],"id":"demo-osce-tilik","revision":1};}
function looksEmbedded(){return window.parent!==window||new URLSearchParams(location.search).get('embedded')==='1'}
function normalizeToolResult(result){if(result?.isError)throw Error(result?.content?.map?.(x=>x.text).join('\n')||'MCP tool failed');return result?.structuredContent??result?.result?.structuredContent??result;}
async function hostCall(name,args={}){if(window.openai?.callTool)return normalizeToolResult(await window.openai.callTool(name,args));throw Error('Embedded host tool API not available');}
async function fetchCloud(){
 if(looksEmbedded()&&window.openai?.callTool){const data=await hostCall('app_snapshot');return {data,backend:'embedded'};}
 const resp=await fetch('/api/snapshot',{credentials:'same-origin',cache:'no-store'});if(!resp.ok)throw Error('Cloud API unavailable');return {data:await resp.json(),backend:'web'};
}
async function initialize(){
 try{
  let cloud=null;try{cloud=await fetchCloud();}catch{}
  const owner=cloud?.data?.ownerId||'local';state.ownerId=owner;
  store=await openStore(owner);
  const cached=await dbGet('state')||{};
  state.queue=cached.queue||[];state.quizPageSize=[10,20,50].includes(cached.quizPageSize)?cached.quizPageSize:20;state.quizPendingActions=cached.quizPendingActions||[];state.settings={...defaults,...cached.settings};
  if(cloud){state.backend=cloud.backend;const pending=state.queue.filter(q=>q.kind==='review').map(q=>q.payload);
   state.decks=cloud.data.decks||[];state.folders=cloud.data.folders||[];state.reviews=[...(cloud.data.reviews||[]),...pending.filter(p=>!(cloud.data.reviews||[]).some(x=>x.id===p.operationId)).map(p=>({...p,id:p.operationId,reviewedAt:p.reviewedAt||new Date().toISOString()}))];state.media=cloud.data.media||[];state.visualBindings=cloud.data.visualBindings||[];state.quizzes=cloud.data.quizSets||[];state.quizFolders=cloud.data.quizFolders||[];state.quizAttempts=cloud.data.quizAttempts||[];state.quizAttempt=cached.quizAttempt||null;state.quizIndex=cached.quizIndex||0;state.visualMaps=cloud.data.canvases||[];state.visualMapFolders=cloud.data.canvasFolders||[];
  }else{state.backend='local';state.visualMaps=[];state.visualMapFolders=[];state.visualMap=null;state.decks=cached.decks||[demoDeck(),procedureDemoDeck()];state.folders=cached.folders||[];state.reviews=cached.reviews||[];state.media=cached.media||[];state.visualBindings=cached.visualBindings||[];state.quizzes=cached.quizzes||[demoQuiz()];state.quizFolders=cached.quizFolders||[];state.quizAttempts=cached.quizAttempts||[];state.quizHistoryRecords=cached.quizHistoryRecords||[];state.quizAttempt=cached.quizAttempt||null;state.quizIndex=cached.quizIndex||0;}
  state.initialized=true;await persist();renderStatus();applySettings();navigate(location.hash.slice(1)==='player'?'review':location.hash.slice(1)||'home',{historyMode:'replace'});
  if(state.route==='quiz-player'&&state.quizAttempt){state.quizIndex=lastSavedQuizIndex(state.quizAttempt);render();quizScrollTo(state.quizIndex,'instant');}
  if(state.backend!=='local'){void flushQueue();if(state.quizPendingActions.length)void quizFlushPending();}
 }catch(e){main.innerHTML=`<div class="empty"><h2>Data lokal tidak tersedia</h2><p>${safe(e.message)}</p><button class="button secondary" id="retryInit">Coba lagi</button></div>`;$('#retryInit')?.addEventListener('click',initialize);}
}
function applySettings(){document.documentElement.dataset.reducedMotion=state.settings.reducedMotion?'true':'false'}
function summary(){const cards=state.decks.flatMap(d=>d.cards||[]),now=new Date().toISOString();let due=0,studied=0;
 for(const card of cards){const r=replayReviews(state.reviews,card.id,now);if(r.due)due++;if(r.reviewCount)studied++;}
 return {decks:state.decks.length,cards:cards.length,due,studied};}
function navigate(to,{historyMode='push'}={}){
 const valid=['home','library','review','settings','player','quiz','quiz-player','quiz-history','quiz-result','visual-maps','visual-map'];if(!valid.includes(to))to='home';
 if(to==='visual-map'&&!state.visualMap)to='visual-maps';if(to==='player'&&!state.session)to='review';if(to==='quiz-player'&&!state.quizAttempt)to='quiz';if(to==='quiz-result'&&!state.quizResult)to='quiz-history';
 if(to!==state.route&&historyMode==='push')state.navTrail.push(state.route);
 if(state.session&&to!=='player')stopSession();
 state.route=to;document.body.classList.toggle('in-player',to==='player'||to==='quiz-player');
 if(historyMode==='push'&&location.hash!=='#'+to)history.pushState({noodl:true,route:to},'','#'+to);
 else if(historyMode==='replace')history.replaceState({noodl:true,route:to},'','#'+to);
 $$('.nav-btn').forEach(b=>b.classList.toggle('active',b.dataset.nav===to));
 updateBackButton();render();updateQuizSaveDialog();
}
function updateBackButton(){const back=$('#headerBack');if(!back)return;back.disabled=state.route==='home'&&!state.activeFolderId&&!state.modal&&!state.navTrail.length;}
function backInApp(){
 if(state.modal){closeModal();updateBackButton();return;}
 if(state.route==='visual-map'&&state.visualMapStack.length){const prior=state.visualMapStack.pop();state.visualMap=prior.map;state.visualSelectedId=prior.selectedId;state.visualOpenNodes=prior.openNodes;state.visualRevealed=prior.revealed;state.visualMode=prior.mode;render();return;}
 if(state.route==='visual-maps'&&state.visualMapFolderId){const folders=state.visualMapFolders;const f=folders.find(x=>x.id===state.visualMapFolderId);state.visualMapFolderId=f?.parentId||null;render();return;}
 if(state.route==='quiz'&&state.quizFolderId){const path=quizFolderPath(state.quizFolderId);state.quizFolderId=path.at(-2)?.id||null;render();return;}
 if(state.route==='library'&&state.activeFolderId){const path=folderPath(state.activeFolderId);state.activeFolderId=path.at(-2)?.id||null;render();return;}
 if(state.route==='player'&&state.session){const ret=state.session.returnRoute||'review';if(state.navTrail.at(-1)===ret)state.navTrail.pop();navigate(ret,{historyMode:'replace'});return;}
 let previous=state.navTrail.pop();while((previous==='player'||previous===state.route)&&state.navTrail.length)previous=state.navTrail.pop();navigate(previous&&previous!=='player'&&previous!==state.route?previous:'home',{historyMode:'replace'});
}
function deckTile(deck){return `<button class="deck-tile" data-open-deck="${safe(deck.id)}"><span class="deck-icon">▧</span><div><h3>${safe(deck.title)}${isProcedureDeck(deck.cards)?' <span class="mini-procedure">TILIK · URUT</span>':''}</h3><p>${safe(deck.description||'Kumpulan flashcard untuk belajar aktif.')}</p></div><div class="tile-foot"><span>${(deck.cards||[]).length} kartu</span><span>Buka ↗</span></div></button>`}
function renderHome(){const m=summary(),recent=state.decks.slice(0,3);
 return `<div class="screen"><section class="hero"><div><span class="kicker">✦ YOUR LITTLE STUDY SPACE</span><h1>Belajar dikit.<br><span>Ingat lama.</span></h1><p>Satu kartu, satu ide. Geser kapan saja, intip petunjuk bertahap, lalu ulangi yang belum menempel di kepala.</p><div class="hero-actions"><button class="button primary" data-nav="review">◈ Mulai review</button><button class="button secondary" data-chat="1">✧ Buat dengan ChatGPT</button><button class="button secondary" data-nav="quiz">✎ Batch Quiz</button><button class="button secondary" data-nav="visual-maps">◇ Canvas</button></div></div><div class="hero-card"><div class="hero-mascot">( ◕ ‿ ◕ )</div><small>YOU'VE GOT THIS ✦</small><p>Jangan buru-buru membaliknya. Biar otak mencoba dulu.</p></div></section><section class="stats"><div class="stat"><div class="number">${m.decks}</div><div class="label">Deck tersimpan</div></div><div class="stat"><div class="number">${m.cards}</div><div class="label">Total flashcard</div></div><div class="stat"><div class="number">${m.due}</div><div class="label">Siap direview</div></div></section><div class="split-head"><div><h2 class="section-heading">Kartu yang menemanimu</h2><p class="section-sub">Deck terbaru di perpustakaanmu.</p></div><button class="muted-link" data-nav="library">Lihat semua →</button></div>${recent.length?`<div class="deck-grid">${recent.map(deckTile).join('')}</div>`:`<div class="empty"><div class="empty-face">(・_・;)</div><h3>Belum ada deck</h3><p>Minta ChatGPT membuat flashcard dan menyimpannya melalui MCP.</p><button class="button primary" data-chat="1">Buat deck baru ✧</button></div>`}<p class="tagline">NOODL FLASHCARDS · CREATED WITH CHATGPT, REMEMBERED BY YOU</p></div>`;
}
function folderPath(folderId){
 const parts=[],seen=new Set();let cursor=folderId;
 while(cursor){if(seen.has(cursor)||parts.length>8)break;seen.add(cursor);const folder=state.folders.find(f=>f.id===cursor);if(!folder)break;parts.unshift(folder);cursor=folder.parentId;}
 return parts;
}
function folderList(){return state.folders.slice().sort((a,b)=>a.name.localeCompare(b.name,'id'));}
function folderOptions(selected=null,forFolderId=null){
 const blocked=new Set();if(forFolderId){blocked.add(forFolderId);for(const f of state.folders)if(folderPath(f.id).some(p=>p.id===forFolderId))blocked.add(f.id);}
 return `<option value="" ${selected==null?'selected':''}>⌂ Tanpa folder (root)</option>`+folderList().filter(f=>!blocked.has(f.id)).map(f=>{
 const chain=folderPath(f.id);return `<option value="${safe(f.id)}" ${selected===f.id?'selected':''}>${safe('　'.repeat(Math.max(0,chain.length-1))+'📁 '+chain.map(x=>x.name).join(' / '))}</option>`;
 }).join('');
}
function folderTile(f){
 const deckCount=state.decks.filter(d=>d.folderId===f.id).length,subCount=state.folders.filter(d=>d.parentId===f.id).length;
 return `<div class="folder-tile"><button class="folder-open" type="button" data-open-folder="${safe(f.id)}"><span class="folder-symbol">📁</span><span class="folder-info"><strong>${safe(f.name)}</strong><small>${deckCount} deck · ${subCount} subfolder</small></span><span class="folder-arrow">›</span></button><div class="folder-actions"><button type="button" data-folder-action="rename" data-folder-id="${safe(f.id)}" aria-label="Ganti nama folder ${safe(f.name)}">Rename</button><button type="button" data-folder-action="move" data-folder-id="${safe(f.id)}" aria-label="Pindahkan folder ${safe(f.name)}">Pindah</button><button type="button" data-folder-action="delete" data-folder-id="${safe(f.id)}" aria-label="Hapus folder ${safe(f.name)}">Hapus</button></div></div>`;
}
function deckTileWithMove(d){return `<div class="deck-wrapper">${deckTile(d)}<div class="deck-extra-actions"><button type="button" class="deck-move-action" data-move-deck="${safe(d.id)}" aria-label="Pindahkan deck ${safe(d.title)}">↗ Pindahkan</button><button type="button" class="deck-move-action" data-share-deck="${safe(d.id)}" aria-label="Bagikan deck ${safe(d.title)}" ${state.backend==='local'?'disabled title="Perlu koneksi cloud"':''}>↗ Bagikan</button></div></div>`;}
function renderLibraryContents(){
 const query=state.search.trim().toLowerCase();
 const folders=query?state.folders.filter(f=>f.name.toLowerCase().includes(query)):state.folders.filter(f=>f.parentId===state.activeFolderId);
 const decks=state.decks.filter(d=>query?(d.title+' '+d.description).toLowerCase().includes(query):(d.folderId??null)===state.activeFolderId);
 return `<section class="folder-section"><div class="folder-section-head"><h2 class="section-heading">Folder <span class="chip">${folders.length}</span></h2>${!query?`<span class="note">Klik folder untuk membuka</span>`:''}</div>${folders.length?`<div class="folder-grid">${folders.map(folderTile).join('')}</div>`:'<p class="folder-empty">Belum ada folder di lokasi ini.</p>'}</section><section class="folder-section"><div class="folder-section-head"><h2 class="section-heading">Flashcard deck <span class="chip">${decks.length}</span></h2></div>${decks.length?`<div class="deck-grid">${decks.map(deckTileWithMove).join('')}</div>`:'<div class="empty"><p>Belum ada deck di lokasi ini. Deck yang dipindahkan tetap mempertahankan seluruh kartu dan progres.</p></div>'}</section>`;
}
function renderLibrary(){
 const path=folderPath(state.activeFolderId);if(state.activeFolderId&&!path.some(f=>f.id===state.activeFolderId))state.activeFolderId=null;
 const crumbs=`<nav class="folder-crumbs" aria-label="Lokasi folder"><button type="button" data-open-folder="">⌂ Semua folder</button>${path.map(f=>`<span>›</span><button type="button" data-open-folder="${safe(f.id)}">${safe(f.name)}</button>`).join('')}</nav>`;
 return `<div class="screen"><div style="padding-top:38px"><span class="kicker">YOUR COLLECTION</span><h1 class="page-title">My decks <span style="color:var(--violet)">✦</span></h1><p class="page-intro">Folder bertingkat untuk merapikan deck. Kartu, gambar tersimpan, dan progres belajarmu tetap utuh saat deck dipindah.</p></div>${crumbs}<div class="library-tools"><input class="search" id="deckSearch" placeholder="Cari folder atau deck..." value="${safe(state.search)}" aria-label="Cari folder atau deck"/><button type="button" class="button secondary" data-folder-action="create">＋ Folder baru</button><button class="button primary" data-chat="1">✧ Deck baru</button></div><div id="libraryContents">${renderLibraryContents()}</div><div class="notice">${state.backend==='local'?'Mode lokal: struktur folder disimpan pada IndexedDB di browser ini. Folder cloud baru aktif setelah Worker v0.5 dideploy.':'Folder dan pemindahan deck disimpan ke akun Noodl melalui MCP; tidak mengubah progres review.'}</div></div>`;
}
function renderReview(){const m=summary();return `<div class="screen narrow"><div style="padding-top:38px"><span class="kicker">PRACTICE MAKES PERMANENT</span><h1 class="page-title">Review <span style="color:var(--violet)">◈</span></h1><p class="page-intro">Tidak harus menunggu jawaban terbuka untuk swipe. Sebelum dibalik, rating hanyalah penilaian diri—bukan bukti benar.</p></div><section class="stats"><div class="stat"><div class="number">${m.due}</div><div class="label">Perlu review</div></div><div class="stat"><div class="number">${m.studied}</div><div class="label">Pernah dipelajari</div></div><div class="stat"><div class="number">${m.cards}</div><div class="label">Semua kartu</div></div></section><div class="settings-panel"><h3>Pilih deck</h3>${state.decks.length?state.decks.map(d=>`<div class="media-row"><div class="deck-icon">▧</div><div class="summary"><strong>${safe(d.title)}</strong><small>${d.cards.length} kartu</small></div><button class="button secondary" data-start-deck="${safe(d.id)}">Belajar →</button></div>`).join(''):'<p>Belum ada deck.</p>'}</div><div class="notice">Clue muncul pada detik ke-5, 10, dan 15. Pada detik ke-20, timer berhenti tanpa menilai kartu secara otomatis. Saat tab tidak aktif, waktu dijeda.</div></div>`;}
function renderSettings(){return `<div class="screen narrow"><div style="padding-top:38px"><span class="kicker">MAKE IT YOURS</span><h1 class="page-title">Settings ⚙</h1><p class="page-intro">Noodl sesederhana yang diperlukan. Sesuaikan cara belajarnya.</p></div><div class="settings-panel"><h3>Pengalaman flashcard</h3>${[['timer','Timer 20 detik','Jeda saat tab tak terlihat atau jawaban dibuka.'],['clues','Tiga clue bertahap','Clue pada detik 5, 10, dan 15.'],['sound','Sound feedback','Efek suara pendek saat berinteraksi.'],['haptics','Getaran ringan','Hanya jika didukung perangkat.'],['reducedMotion','Kurangi animasi','Kurangi efek flip dan gerakan.'],['showSource','Tampilkan sumber gambar','Sumber, lisensi, dan status review.']].map(([key,label,desc])=>`<label class="toggle-row"><div><strong>${label}</strong><p>${desc}</p></div><input type="checkbox" data-setting="${key}" ${state.settings[key]?'checked':''}/></label>`).join('')}</div><div class="settings-panel"><h3>Media & pemeriksaan visual</h3><p class="note">Gambar diunggah langsung melalui MCP (bukan transfer file ChatGPT), lalu disimpan setelah format, dimensi, dan hash diverifikasi. ChatGPT wajib memeriksa sumber dan gambar final sebelum memasangnya pada kartu; tanpa konfirmasi manual.</p><div class="upload"><input id="mediaFile" type="file" accept="image/png,image/jpeg,image/webp" multiple aria-label="Unggah satu atau beberapa gambar"/><button class="button secondary" id="uploadMedia">Unggah gambar</button></div><div id="mediaList">${state.media.length?state.media.map(mediaRow).join(''):'<p class="note">Belum ada gambar. Unggah PNG, JPEG atau WebP.</p>'}</div></div><div class="settings-panel"><h3>Pemeriksaan gambar per kartu</h3><p class="note">ChatGPT melakukan dua pemeriksaan untuk setiap pasangan gambar dan kartu. Tidak ada tombol persetujuan; semua pasangan dapat diaudit dan dibatalkan jika keliru.</p><div id="visualBindingList">${state.visualBindings.length?state.visualBindings.map(bindingRow).join(''):'<p class="note">Belum ada pasangan gambar/kartu. ChatGPT dapat mengirim dua laporan pemeriksaan dan menautkan gambar secara batch lewat MCP.</p>'}</div></div><div class="settings-panel"><h3>Akun & penyimpanan</h3><p class="note">Status: <strong>${state.backend==='local'?'Lokal / browser':state.backend==='embedded'?'ChatGPT MCP':'Cloud'}</strong>. Database lokal dipisah berdasarkan identitas akun. Media cloud tersimpan di bucket privat.</p><button class="button secondary" id="refreshData">↻ Sinkronkan sekarang</button><button class="button secondary" id="exportLocal" style="margin-left:7px">Ekspor data JSON</button></div></div>`;}
function mediaRow(m){return `<div class="media-row"><img class="media-thumb" data-media-id="${safe(m.id)}" src="${safe(mediaSrc(m.id))}" alt="Pratinjau media"/><div class="summary"><strong>${safe(m.provenance?.origin||m.id)}</strong><small class="${safe(m.status)}">${m.status==='approved'?'Disimpan (belum dicek per kartu)':safe(m.status)} · ${m.width}×${m.height} · ${safe(m.provenance?.kind||'file')}</small></div>${m.status==='pending'?`<button class="button secondary" data-preview="${safe(m.id)}">Lihat</button>`:m.status==='approved'?`<button class="button secondary" data-preview="${safe(m.id)}">Lihat</button><button class="button primary" data-attach-image="${safe(m.id)}">Pilih kartu</button>`:'<span class="chip">Ditolak</span>'}</div>`;}
function bindingRow(b){const label=state.decks.flatMap(d=>d.cards?.map(c=>({d,c}))||[]).find(x=>x.c.id===b.cardId);return `<div class="media-row"><img class="media-thumb" data-media-id="${safe(b.mediaId)}" src="${safe(mediaSrc(b.mediaId))}" alt="Visual kandidat"/><div class="summary"><strong>${safe(label?.c?.front?.find(x=>x.type==='text')?.text||'Kartu '+b.cardId).slice(0,110)}</strong><small>${safe(b.status)} · ${safe(b.provenance?.origin||'Sumber')} · ${safe(b.side)}${b.pageId?' · '+safe(b.pageId):''}</small></div>${b.status==='approved_for_card'?`<button class="button primary" data-attach-binding="${safe(b.bindingId)}">Pasang</button>`:`<button class="button secondary" data-review-binding="${safe(b.bindingId)}">Audit</button>`}</div>`}
function demoMapContent(){return {id:'demo-map-001',mapId:'demo-map-001',title:'DEMO — Peta asma (konsep)',layout:'mindmap',revision:1,nodes:[
 {id:'root',parentId:null,label:'Asma',summary:'Penyakit saluran napas dengan gejala yang bervariasi.',detail:'Peta contoh ini bukan materi kuliah resmi.',imageAssetId:null,source:null},
 {id:'pemicu',parentId:'root',label:'Pemicu',summary:'Alergen, iritan, aktivitas atau infeksi dapat memicu gejala.',detail:'Pemicu bervariasi antarindividu; hubungkan dengan anamnesis.',imageAssetId:null,source:null},
 {id:'mekanisme',parentId:'root',label:'Mekanisme',summary:'Peradangan dan penyempitan saluran napas meningkatkan hambatan aliran udara.',detail:'Perubahan aliran udara dan respons saluran napas dapat bervariasi dari waktu ke waktu.',imageAssetId:null,source:null},
 {id:'gejala',parentId:'root',label:'Gejala',summary:'Mengi, sesak, batuk, atau dada terasa berat.',detail:'Konteks waktu dan pemicu membantu interpretasi.',imageAssetId:null,source:null},
 {id:'evaluasi',parentId:'root',label:'Pemeriksaan',summary:'Anamnesis, pemeriksaan klinis, dan tes fungsi paru sesuai indikasi.',detail:'Gunakan pedoman klinis yang berlaku untuk pembahasan mendalam.',imageAssetId:null,source:null}
 ],edges:[{from:'root',to:'pemicu',label:'dipicu oleh'},{from:'root',to:'mekanisme',label:'disebabkan mekanisme'},{from:'root',to:'gejala',label:'menimbulkan'},{from:'root',to:'evaluasi',label:'dievaluasi melalui'}]};}
async function canvasRequest(name,args,path,method='POST'){if(state.backend==='local')throw Error('Canvas memerlukan koneksi cloud');if(state.backend==='embedded')return hostCall(name,args);const r=await fetch(path,{method,credentials:'same-origin',cache:'no-store',...(method==='GET'?{}:{headers:{'Content-Type':'application/json'},body:JSON.stringify(args)})});const data=await r.json();if(!r.ok)throw Error(data.error||'Canvas request failed');return data;}
const canvasJournals=new Map();
function journalFor(id){if(!canvasJournals.has(id))canvasJournals.set(id,createJournal({read:()=>dbGet('canvas-journal:'+id),write:value=>dbSet('canvas-journal:'+id,value),send:args=>canvasRequest('patch_canvas',args,'/api/canvases/patch'),notify:message=>{toast(message);if(state.visualMap?.id===id){const e=document.querySelector('.cv-status');if(e)e.textContent=message;}},onAck:(result)=>{if(state.visualMap?.id===id){const e=document.querySelector('.cv-status'),n=canvasJournals.get(id).pending().length;if(e)e.textContent=n?n+' perubahan lokal':'Tersinkron';}}}));return canvasJournals.get(id);}
async function loadVisualMap(id){const journal=journalFor(id);await journal.init();let remote;try{remote=await canvasRequest('app_get_canvas',{canvasId:id},'/api/canvases/'+encodeURIComponent(id),'GET');await dbSet('canvas-copy:'+id,remote);}catch(e){remote=await dbGet('canvas-copy:'+id);if(!remote&&!journal.pending().length&&!journal.lastAck())throw e;}const pending=journal.pending();const ack=journal.lastAck();state.visualMap=pending.at(-1)?.optimistic||((ack?.revision??0)>(remote?.revision??0)?ack:remote);if(!state.visualMap)throw Error('Canvas tidak tersedia');navigate('visual-map');void journal.flush();}

async function createVisualMapFolderUi(){const name=window.prompt('Nama folder Canvas:');if(!name?.trim())return;await canvasRequest('create_canvas_folder',{operationId:uuid(),name:name.trim(),parentId:state.visualMapFolderId},'/api/canvases/folders');await refresh();}
async function createVisualMapWithChatGPT(){const message='Buat Noodl Canvas dari materi saya lewat create_canvas dan patch_canvas. Satu konsep per diagram Mermaid, overview dahulu, order untuk review, placement otomatis, gambar opsional dengan ID media asli, sumber benar.'+(state.visualMapFolderId?' folderId='+state.visualMapFolderId:'');if(looksEmbedded()&&window.openai?.sendFollowUpMessage){await window.openai.sendFollowUpMessage({prompt:message});return;}window.open('https://chatgpt.com/','_blank','noopener,noreferrer');await navigator.clipboard.writeText(message);toast('Instruksi Canvas disalin.');}
async function handleVisualMapAction(el){const act=el.dataset.vm,id=el.dataset.id;if(act==='folder'){state.visualMapFolderId=id||null;state.visualMapSearch='';render();}if(act==='open')await loadVisualMap(id);if(act==='back')navigate('visual-maps');if(act==='new-folder')await createVisualMapFolderUi();if(act==='create-chat')await createVisualMapWithChatGPT();if(act==='more'){const offset=state.visualMaps.length;const data=await canvasRequest('list_canvases',{offset,limit:100},'/api/canvases/list?offset='+offset+'&limit=100','GET');const ids=new Set(state.visualMaps.map(v=>v.id));state.visualMaps.push(...data.canvases.filter(v=>!ids.has(v.id)));render();if(data.nextOffset===null)toast('Semua canvas sudah ditampilkan.');}if(['rename','move-canvas','delete-canvas'].includes(act)){const canvas=state.visualMaps.find(v=>v.id===id);if(!canvas)return;const journal=journalFor(id);await journal.init();if(journal.pending().length)throw Error('Selesaikan perubahan lokal canvas terlebih dahulu');const current=await canvasRequest('get_canvas',{canvasId:id,limit:1},'/api/canvases/'+encodeURIComponent(id),'GET');const base={operationId:uuid(),canvasId:id,expectedRevision:current.revision};if(act==='delete-canvas'){if(!window.confirm('Hapus canvas '+canvas.title+'?'))return;await canvasRequest('delete_canvas',base,'/api/canvases/delete');await refresh();return;}let change;if(act==='rename'){const title=window.prompt('Nama canvas',canvas.title)?.trim();if(!title)return;change={op:'set_title',title};}else{const folders=state.visualMapFolders;const names=['0. Root',...folders.map((f,i)=>(i+1)+'. '+f.name)];const selected=window.prompt('Pindahkan ke folder (nomor):\n'+names.join('\n'));if(selected===null||!/^\d+$/.test(selected.trim()))return;const n=Number(selected);if(n<0||n>folders.length)throw Error('Nomor folder tidak valid');change={op:'set_folder',folderId:n?folders[n-1].id:null};}await canvasRequest('patch_canvas',{...base,changes:[change]},'/api/canvases/patch');await refresh();}}
function render(){if(!state.initialized)return;cancelAnimationFrame(rafId);if(state.route==='home')main.innerHTML=renderHome();else if(state.route==='library')main.innerHTML=renderLibrary();else if(state.route==='review')main.innerHTML=renderReview();else if(state.route==='settings')main.innerHTML=renderSettings();else if(state.route==='player')renderPlayer();else if(state.route==='visual-maps')main.innerHTML=canvasLibrary({maps:state.visualMaps,folders:state.visualMapFolders,folderId:state.visualMapFolderId,search:state.visualMapSearch});else if(state.route==='visual-map'){main.innerHTML=canvasShell(state.visualMap);const doc=state.visualMap,journal=journalFor(doc.id);mountCanvas(main,doc,{save:(args,optimistic)=>journal.enqueue(args,optimistic),retry:()=>journal.retry(),pending:()=>journal.pending().length,discard:async()=>{await journal.discard();await loadVisualMap(doc.id);},report:args=>canvasRequest('app_report_canvas_render',args,'/api/canvases/report'),cameraRead:()=>dbGet('canvas-camera:'+doc.id),cameraWrite:value=>dbSet('canvas-camera:'+doc.id,value),refresh:()=>loadVisualMap(doc.id),disclosureRead:()=>dbGet('canvas-disclosure:'+state.ownerId+':'+doc.id),disclosureWrite:value=>dbSet('canvas-disclosure:'+state.ownerId+':'+doc.id,value),mediaChoices:state.media.filter(m=>!m.status||m.status==='approved'),mediaSrc,mediaFallback:ensureMediaViaMcp,notify:toast});}else if(state.route==='quiz')main.innerHTML=renderQuizLibrary();else if(state.route==='quiz-player')main.innerHTML=renderQuizPlayer();else if(state.route==='quiz-history')main.innerHTML=renderQuizHistory();else if(state.route==='quiz-result')main.innerHTML=renderQuizResult();}
function mediaSrc(id){const media=state.media.find(x=>x.id===id);if(!media||media.status==='rejected')return '';if(media.dataUrl&&/^data:image\/(?:png|jpeg|webp);base64,/.test(media.dataUrl))return media.dataUrl;if(/^[a-f0-9-]{36}$/i.test(id))return '/api/media/'+encodeURIComponent(id);return '';}
// A private image may fail to load via relative /api URLs in a sandboxed ChatGPT iframe.
// Rehydrate exact stored R2 bytes through read-only, owner-checked MCP calls instead of showing broken images.
async function ensureMediaViaMcp(id){
 const m=state.media.find(x=>x.id===id);
 if(m?.dataUrl)return m.dataUrl;
 if(state.backend!=='embedded'||!m||mediaFallbackFailed.has(id))throw Error('No authenticated media fallback');
 if(mediaFallbackPending.has(id))return mediaFallbackPending.get(id);
 const task=(async()=>{
  const chunks=[],count=Math.ceil(m.bytes/(96*1024));
  if(!Number.isInteger(count)||count<1||count>43)throw Error('Stored media size is invalid');
  for(let i=0;i<count;i++){
   const part=await hostCall('app_get_media_chunk',{mediaId:id,index:i});
   if(part.mediaId!==id||part.index!==i||part.chunkCount!==count||part.bytes!==m.bytes||part.mime!==m.mime||part.sha256!==m.sha256)throw Error('Stored media chunk metadata mismatch');
   chunks.push(part.base64);
  }
  // Every chunk is independently base64-padded: never concatenate encoded chunks directly.
  const bytes=new Uint8Array(m.bytes);let offset=0;
  for(const part of chunks){
   const binary=atob(part);
   if(offset+binary.length>bytes.length)throw Error('Stored media chunk exceeds file size');
   for(let i=0;i<binary.length;i++)bytes[offset+i]=binary.charCodeAt(i);
   offset+=binary.length;
  }
  if(offset!==m.bytes)throw Error('Reconstructed image size does not match');
  const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),v=>v.toString(16).padStart(2,'0')).join('');
  if(hash!==m.sha256)throw Error('Reconstructed image checksum mismatch');
  let full='';for(let i=0;i<bytes.length;i+=8192)full+=String.fromCharCode(...bytes.subarray(i,i+8192));
  m.dataUrl=`data:${m.mime};base64,${btoa(full)}`;
  for(const image of document.querySelectorAll('img[data-media-id]'))if(image.dataset.mediaId===id)image.src=m.dataUrl;
  return m.dataUrl;
 })();
 mediaFallbackPending.set(id,task);
 try{return await task;}catch(e){mediaFallbackFailed.add(id);throw e;}finally{mediaFallbackPending.delete(id);}
}
/** Only explicit visual-identification questions depend on front image availability.
 * Text-only, legacy, OSCE and optional-image cards never enter this gate.
 */
function questionVisualStatus(card=playerCard()){
 if(mediaRequirementOf(card)!=='required_for_question')return {ready:true,reason:''};
 const ids=frontImageIds(card);
 if(!ids.length)return {ready:false,reason:'Gambar inti belum ditempel di sisi pertanyaan.'};
 for(const id of ids){
  const media=state.media.find(m=>m.id===id);
  if(!media||media.status!=='approved')return {ready:false,reason:'Gambar pertanyaan belum tersedia atau belum lolos pemeriksaan file.'};
  if(mediaFallbackFailed.has(id))return {ready:false,reason:'Gambar tidak dapat dibaca dari penyimpanan. Sinkronkan atau unggah ulang.'};
  const img=[...document.querySelectorAll('.flash-face.front img[data-required-question-image]')].find(el=>el.dataset.mediaId===id);
  if(!img||!img.complete)return {ready:false,reason:'Menunggu gambar pertanyaan selesai dimuat. Jika gagal, lewati kartu ini.'};
  if(!img.naturalWidth)return {ready:false,reason:'Gambar pertanyaan gagal dimuat; kartu ini tidak boleh dinilai.'};
 }
 return {ready:true,reason:'Gambar pertanyaan sudah dimuat. Kamu bisa menjawab dan memberi rating.'};
}
function updateQuestionVisualGate(){
 if(state.route!=='player'||!state.session)return;
 const card=playerCard(),el=document.querySelector('#questionVisualGate');
 if(mediaRequirementOf(card)!=='required_for_question')return;
 const status=questionVisualStatus(card);
 if(el){el.textContent=(status.ready?'✓ ':'⚠ ')+status.reason;el.classList.toggle('blocked',!status.ready);el.setAttribute('aria-live','polite');}
 if(!state.session.flipped&&playerTimerEnabled(state.session)){if(status.ready&&document.visibilityState==='visible'&&!state.modal)state.session.clock.resume(clockMs());else state.session.clock.pause(clockMs());}
 document.querySelectorAll('#ratingControls [data-rating]').forEach(button=>{button.disabled=!status.ready;button.setAttribute('aria-disabled',String(!status.ready));});
}
document.addEventListener('load',event=>{
 if(event.target instanceof HTMLImageElement && event.target.matches('[data-required-question-image]'))updateQuestionVisualGate();
},true);
document.addEventListener('error',event=>{
 const img=event.target;
 if(img instanceof HTMLImageElement && img.matches('[data-required-question-image]'))queueMicrotask(updateQuestionVisualGate);
 if(img instanceof HTMLImageElement&&img.closest('.quiz-image')&&img.dataset.mediaId){state.quizBrokenImages.add(img.dataset.mediaId);if(state.route==='quiz-player')queueMicrotask(render);}
 if(img instanceof HTMLImageElement&&img.closest('.vm-image-wrap')){const wrap=img.closest('.vm-image-wrap');const note=document.createElement('p');note.className='vm-error';note.textContent='Gambar tidak dapat dimuat. Teks dan cabang lain tetap tersedia.';if(state.backend==='embedded'){void ensureMediaViaMcp(img.dataset.mediaId).catch(()=>{img.remove();wrap.append(note);});}else{img.remove();wrap.append(note);}}
 if(!(img instanceof HTMLImageElement)||!img.dataset.mediaId||state.backend!=='embedded')return;
 const id=img.dataset.mediaId;if(mediaFallbackFailed.has(id))return;
 void ensureMediaViaMcp(id).catch(e=>{console.warn('Image could not be read from private MCP storage',e.message)});
},true);
function blocksHtml(blocks,side='back'){return (blocks||[]).map(b=>{
 if(b.type==='text')return `<div class="block-text">${safe(b.text)}</div>`;
 if(b.type==='math')return `<div class="math" role="math" aria-label="${safe(b.latex)}">${safe(b.latex)}</div>`;
 if(b.type==='image'){
  const img=mediaSrc(b.assetId),m=state.media.find(x=>x.id===b.assetId),label=m?.provenance?.origin;
  if(!img||m?.status!=='approved')return `<p class="note">Gambar tidak tersedia atau file gagal diverifikasi.</p>`;
  return `<figure><img src="${safe(img)}" alt="${safe(b.alt)}" data-media-id="${safe(b.assetId)}" data-zoom="${safe(b.assetId)}" ${side==='front'&&mediaRequirementOf(playerCard())==='required_for_question'?'data-required-question-image="1"':''} loading="eager"/><figcaption>${safe(b.alt)}${state.settings.showSource&&label?` · ${safe(label)}`:''}</figcaption></figure>`;
 }
 if(b.type==='embed'){
  try{const url=new URL(b.url);if(url.protocol!=='https:'||!['www.youtube-nocookie.com','www.youtube.com','youtu.be','player.vimeo.com','vimeo.com'].includes(url.hostname))return '<p>Embed tidak didukung.</p>';
   let embed='';
   if(url.hostname.includes('youtu')){const id=url.hostname==='youtu.be'?url.pathname.slice(1):url.searchParams.get('v')||url.pathname.split('/').filter(Boolean).at(-1);if(!/^[a-zA-Z0-9_-]{11}$/.test(id||''))return '<p class="note">ID video YouTube tidak valid.</p>';embed=`https://www.youtube-nocookie.com/embed/${id}`;}
   else {const id=url.pathname.split('/').filter(Boolean).at(-1);if(!/^\d{1,15}$/.test(id||''))return '<p class="note">ID video Vimeo tidak valid.</p>';embed=`https://player.vimeo.com/video/${id}`;}
   return `<div class="notice embedded-video"><p>Video eksternal: ${safe(url.hostname)}. Muat hanya jika kamu memilihnya; provider bisa menerima data koneksi.</p><button class="button secondary" data-load-embed="${safe(embed)}">▶ Tampilkan video</button> <a class="button ghost" href="${safe(url.toString())}" target="_blank" rel="noopener noreferrer">Buka sumber ↗</a></div>`;
  }catch{return '<p>Embed tidak valid.</p>'}
 }
 return '';
 }).join('')}
/** Render the optional deep-reading layer without removing the full, original back text. */
function explanationHtml(card){
 const sections=card?.explanation?.sections;
 if(!Array.isArray(sections)||!sections.length)return '';
 return `<section class="reader-explanation" aria-label="Pembahasan lengkap"><div class="reader-section-heading">PEMBAHASAN LENGKAP</div>${sections.map((section,i)=>`<section class="reader-section"><h3>${safe(section.heading||`Bagian ${i+1}`)}</h3>${blocksHtml(section.blocks||[])}</section>`).join('')}</section>`;
}
function deepPage(card,index=0){return backPagesFor(card)[index]||backPagesFor(card)[0]}
function hasDeepPages(card){return Array.isArray(card?.backPages)&&card.backPages.length>0}
function deepPageSource(page){
 if(!page?.sourceRefs?.length)return '';
 return `<div class="deep-page-sources"><strong>Referensi halaman</strong>${page.sourceRefs.map(ref=>`<div>${safe(ref.kind==='slide'?'Slide asli':ref.kind==='web'?'Ilustrasi web':ref.kind==='generated'?'Ilustrasi AI':'Catatan')} · ${safe(ref.origin)}${ref.sourcePage?' · halaman '+ref.sourcePage:''}</div>`).join('')}<small>Referensi tercatat; validitas medis dan izin gambar tetap diperiksa terpisah.</small></div>`;
}
function deepBackHtml(card,index=0){
 const page=deepPage(card,index),step=card.procedureStep;
 if(index===0){
  return `${step?`<div class="procedure-rubric">${step.critical?'<strong class="critical-note">⚠ Langkah kritis menurut tilik sumber</strong>':''}<strong>${safe(step.checklistItem)}</strong>${step.phase?`<small>${safe(step.phase)}</small>`:''}</div>`:''}${blocksHtml(card.back)}${hasExplanation(card)?`<p class="answer-more-label">✦ Pembahasan lengkap di tombol Baca lengkap</p>`:''}${step?`<div class="procedure-source">Sumber: ${safe(step.sourceDocument)}${step.sourcePage?' · halaman '+step.sourcePage:''} · butir ${safe(step.checklistItem)}</div>`:''}`;
 }
 return `<div class="deep-page-heading"><span>${safe(page.kind).toUpperCase()}</span><h3>${safe(page.title)}</h3></div>${blocksHtml(page.blocks)}${deepPageSource(page)}`;
}
function deepNavHtml(card,index=0,revealed=false){
 if(!hasDeepPages(card))return '';
 const pages=backPagesFor(card),page=pages[index]||pages[0];
 return `<div class="deep-nav" id="deepNav" ${revealed?'':'hidden'} aria-label="Navigasi halaman jawaban"><button type="button" class="deep-arrow" id="deepPrev" aria-label="Halaman jawaban sebelumnya" ${index<=0?'disabled':''}>‹</button><div class="deep-nav-center"><strong id="deepPageCounter">${index+1} / ${pages.length} halaman</strong><span id="deepPageTitle">${safe(page.title)}</span><div class="deep-dots" id="deepDots" aria-hidden="true">${pages.map((p,i)=>`<span class="${i===index?'active':''}"></span>`).join('')}</div></div><button type="button" class="deep-arrow" id="deepNext" aria-label="Halaman jawaban berikutnya" ${index>=pages.length-1?'disabled':''}>›</button></div>`;
}
function updateDeepPageUI(direction=0){
 const s=state.session,card=playerCard();if(!s||!card||!hasDeepPages(card))return;
 const p=deepPage(card,s.backPageIndex),pages=backPagesFor(card);
 const content=$('#deepPageBody');if(content){content.innerHTML=deepBackHtml(card,s.backPageIndex);content.classList.remove('deep-enter-next','deep-enter-prev');void content.offsetWidth;if(direction)content.classList.add(direction>0?'deep-enter-next':'deep-enter-prev');}
 const scroller=$('.flash-face.back .face-content');if(scroller)scroller.scrollTop=0;
 const nav=$('#deepNav');if(nav)nav.hidden=!s.flipped;
 const count=$('#deepPageCounter');if(count)count.textContent=`${s.backPageIndex+1} / ${pages.length} halaman`;
 const title=$('#deepPageTitle');if(title)title.textContent=p.title;
 const dots=$('#deepDots');if(dots)dots.innerHTML=pages.map((_,i)=>`<span class="${i===s.backPageIndex?'active':''}"></span>`).join('');
 const prev=$('#deepPrev'),next=$('#deepNext');if(prev)prev.disabled=s.backPageIndex===0;if(next)next.disabled=s.backPageIndex===pages.length-1;
 const head=$('.flash-face.back .face-top span:first-child');if(head)head.textContent=s.backPageIndex?`${p.title} · ${s.backPageIndex+1}/${pages.length}`:(s.procedure?`TINDAKAN ${s.index+1}`:'JAWABAN');
 const stickerL=$('#stickerLeft'),stickerR=$('#stickerRight');if(stickerL)stickerL.textContent=s.flipped?'BERIKUTNYA':'BELUM TAHU';if(stickerR)stickerR.textContent=s.flipped?'SEBELUMNYA':'TAHU';
}
function moveDeepPage(delta){
 const s=state.session,card=playerCard();if(!s?.flipped||s.processing||!hasDeepPages(card)||state.modal)return false;
 const next=nextBackPage(s.backPageIndex,delta,card);if(next===s.backPageIndex)return false;
 s.backPageIndex=next;updateDeepPageUI(delta);return true;
}
function hasExplanation(card){return !!card?.explanation?.sections?.length;}
function openCardReader(side='back'){
 const s=state.session,card=playerCard();if(!s||!card||s.processing)return;
 if(!['front','back'].includes(side))side='back';
 // Opening the question reader must never reveal the answer behind a face-down card.
 if(side==='back'&&!s.flipped)side='front';
 if(s.clock&&playerTimerEnabled(s))s.clock.pause(clockMs());
 state.modal={kind:'card-reader',side};
 document.body.classList.add('reading-open');
 const selectedPage=deepPage(card,s.backPageIndex);
 const heading=side==='front'?'Pertanyaan lengkap':(hasDeepPages(card)?selectedPage.title:'Jawaban & pembahasan');
 const step=card.procedureStep;
 const source=side==='back'&&step&&s.backPageIndex===0?`<div class="reader-source"><strong>Butir tilik ${step.order}:</strong> ${safe(step.checklistItem)}${step.critical?' · Langkah kritis':''}<br>Sumber: ${safe(step.sourceDocument)}${step.sourcePage?' · halaman '+step.sourcePage:''}</div>`:'';
 const surface=()=>`<div class="reader-content" id="readerContent" tabindex="0" role="region" aria-label="Teks lengkap, dapat digulir"><div class="reader-text">${source}${side==='front'?blocksHtml(card.front,'front'):blocksHtml(selectedPage.blocks)}${side==='back'&&s.backPageIndex===0?explanationHtml(card):''}${side==='back'&&s.backPageIndex>0?deepPageSource(selectedPage):''}</div><div class="reader-end">Akhir ${side==='back'?'jawaban':'pertanyaan'} · semua materi di atas dapat digulir</div></div>`;
 modalRoot.innerHTML=`<div class="reader-overlay" id="readerOverlay"><div class="reader-backdrop" data-close-reader></div><section class="reader-panel" role="dialog" aria-modal="true" aria-labelledby="readerTitle"><div class="reader-top"><div><div class="kicker">LAYERED FLASHCARD</div><h2 id="readerTitle">${heading}</h2><p> ${safe(s.deck.title)} · kartu ${s.index+1}/${s.cards.length}</p></div><button type="button" class="button secondary" id="readerClose" aria-label="Tutup pembahasan">✕ Tutup</button></div><div class="reader-tabs" role="group" aria-label="Bagian kartu"><button class="reader-tab ${side==='front'?'selected':''}" data-reader-side="front" aria-pressed="${side==='front'}">Pertanyaan</button><button class="reader-tab ${side==='back'?'selected':''}" data-reader-side="back" aria-pressed="${side==='back'}" ${!s.flipped?'disabled title="Balik kartu dahulu untuk membuka jawaban"':''}>Jawaban${hasExplanation(card)?' + Detail':''}</button></div>${surface()}<div class="reader-bottom"><span>Scroll untuk membaca · swipe kartu dijeda</span>${side==='back'&&hasDeepPages(card)?`<button type="button" class="button secondary" id="readerPrev" ${s.backPageIndex<=0?'disabled':''}>‹</button><button type="button" class="button secondary" id="readerNext" ${s.backPageIndex>=backPagesFor(card).length-1?'disabled':''}>›</button>`:''}<button type="button" class="button primary" id="readerDone">Kembali ke kartu</button></div></section></div>`;
 const content=$('#readerContent');if(content)content.scrollTop=0;
 $('#readerClose')?.addEventListener('click',closeModal);
 $('#readerDone')?.addEventListener('click',closeModal);
 $('#readerPrev')?.addEventListener('click',()=>{s.backPageIndex=nextBackPage(s.backPageIndex,-1,card);updateDeepPageUI(-1);openCardReader('back');});
 $('#readerNext')?.addEventListener('click',()=>{s.backPageIndex=nextBackPage(s.backPageIndex,1,card);updateDeepPageUI(1);openCardReader('back');});
 $('#readerOverlay [data-close-reader]')?.addEventListener('click',closeModal);
 $$('.reader-tab').forEach(el=>el.addEventListener('click',()=>{if(el.dataset.readerSide!==state.modal?.side)openCardReader(el.dataset.readerSide)}));
 $('#readerContent')?.focus({preventScroll:true});
}
function startDeck(id,onlyDue=false){const deck=state.decks.find(x=>x.id===id);if(!deck||!deck.cards?.length){toast('Deck tidak memiliki kartu.');return;}
 const procedure=isProcedureDeck(deck.cards);
 // A due-only subset breaks the checklist order; procedural decks ALWAYS replay the full station.
 const candidates=onlyDue?deck.cards.filter(c=>replayReviews(state.reviews,c.id).due):deck.cards;
 const cards=procedure?orderedProcedureCards(deck.cards):candidates.filter(c=>knownFrontMediaReady(c,state.media));
 const skipped=procedure?0:candidates.length-cards.length;
 if(skipped)toast(`${skipped} kartu visual belum punya gambar inti, dilewati tanpa mengubah riwayat review.`);
 if(!cards.length){toast('Belum ada kartu yang jatuh tempo.');return;}
 const returnRoute=state.route;
 const session={deck,cards,procedure,returnRoute,procedureView:'technique',index:0,flipped:false,backPageIndex:0,clock:null,cluesSeen:[],lastClue:0,processing:false,started:false,rated:new Set()};state.session=session;state.prevReview=null;initCard();navigate('player');}
function playerTimerEnabled(s=state.session){return !!s&&!s.procedure&&state.settings.timer;}
function initCard(){const s=state.session;if(!s)return;s.flipped=false;s.backPageIndex=0;s.cluesSeen=[];s.lastClue=0;s.started=false;s.clock=new CardClock(playerTimerEnabled(s)?s.cards[s.index]?.timerSeconds||20:20);if(playerTimerEnabled(s))s.clock.resume(clockMs());}
function stopSession(){if(state.session?.clock)state.session.clock.pause(clockMs());state.session=null;cancelAnimationFrame(rafId)}
function playerCard(){const s=state.session;return s?.cards[s.index]}
function renderPlayer(){const s=state.session;if(!s)return navigate('review');const card=playerCard();
 if(!card){main.innerHTML=`<div class="screen narrow" style="text-align:center;padding-top:80px"><div class="hero-mascot">(≧▽≦)</div><h1 class="page-title">Sesi selesai!</h1><p class="page-intro">${s.cards.length} kartu sudah kamu lewati. Rating tersimpan tanpa mengarang skor benar/salah.</p><div class="hero-actions" style="justify-content:center"><button class="button secondary" id="endPrevious" type="button">← Kartu sebelumnya</button><button class="button primary" data-nav="review">Ke Review</button><button class="button secondary" data-nav="library">My decks</button></div></div>`;return;}
 const n=s.index+1,len=s.cards.length,revealed=s.flipped,procedure=!!s.procedure,sequence=procedure&&s.procedureView==='sequence',timerOn=playerTimerEnabled(s),step=card.procedureStep,enterClass=s.enterDirection>0?'enter-from-left':s.enterDirection<0?'enter-from-right':'',clues=s.cluesSeen.map(t=>card.clues?.find(c=>c.atSecond===t)).filter(Boolean),deep=hasDeepPages(card);
 main.innerHTML=`<div class="screen narrow"><div class="session-head"><div><button class="button ghost" data-app-back="1">← Kembali</button></div><div style="text-align:center"><h2 class="session-title">${safe(s.deck.title)}</h2><p class="session-sub">${procedure?'TILIK OSCE · URUT':'FLASHCARDS'} · ${n} / ${len}</p></div><div><button class="button ghost" id="playerUndo" ${state.prevReview?'':'disabled'}>↶ Undo</button></div></div>${procedure?`<div class="procedure-modes" aria-label="Cara latihan tilik"><button class="button ${s.procedureView==='technique'?'primary':'secondary'}" data-procedure-view="technique" aria-pressed="${s.procedureView==='technique'}">Pelajari teknik</button><button class="button ${s.procedureView==='sequence'?'primary':'secondary'}" data-procedure-view="sequence" aria-pressed="${s.procedureView==='sequence'}">Ingat urutan</button></div>`:''}<div class="progress-rail"><div class="progress-bar" style="width:${(s.index/len)*100}%"></div></div><div class="timer-line"><span>✦ ${revealed?'Jawaban terbuka':procedure?'Peragakan dahulu, baru balik':'Ingat dulu, baru balik'}</span><span id="timerPill" class="timer-pill">${timerOn?'20s':procedure?'Tanpa timer':'Santai'}</span></div><div class="flash-stage" id="flashStage" aria-label="Kartu flashcard; geser kiri atau kanan dari area mana saja"><div class="flash-behind"></div><div class="swipe-sticker left" id="stickerLeft">BELUM TAHU</div><div class="swipe-sticker right" id="stickerRight">TAHU</div><div class="flash-motion ${enterClass}" id="flashMotion"><div class="flash-scene ${revealed?'flipped':''}" id="flashScene"><div class="flash-face front" aria-hidden="${revealed}"><div class="face-top"><span>${procedure?'LANGKAH '+n:'PERTANYAAN'}</span><span>NOODL ◈</span></div><div class="face-content" tabindex="${revealed?-1:0}" role="region" aria-label="Pertanyaan kartu, gulir untuk membaca seluruh teks">${sequence?'<div class="sequence-recall">Apa tindakan selanjutnya?<small>Ucapkan dan peragakan tanpa melihat daftar tilik</small></div>':blocksHtml(card.front,'front')}</div><div class="face-footer">${(card.front||[]).filter(b=>b.type==='text').reduce((n,b)=>n+b.text.length,0)>350?'↕ Gulir pertanyaan · ☷ Baca lengkap':procedure?'Peragakan tindakan · geser dari area mana saja':'Ketuk untuk balik · geser dari area mana saja'}</div></div><div class="flash-face back" aria-hidden="${!revealed}"><div class="face-top"><span>${procedure?'TINDAKAN '+n:'JAWABAN'}</span><span>FLASHCARD ✦</span></div><div class="face-content answer" tabindex="${revealed?0:-1}" role="region" aria-label="Jawaban kartu, gulir untuk membaca seluruh teks"><div class="deep-page-body" id="deepPageBody">${deepBackHtml(card,s.backPageIndex)}</div></div><div class="face-footer">${(card.back||[]).filter(b=>b.type==='text').reduce((n,b)=>n+b.text.length,0)>350?'↕ Gulir jawaban · ☷ Baca lengkap':procedure?'Rating hanya penilaian diri, bukan bukti kompetensi klinis':'Nilai sesuai ingatanmu, bukan tebakanmu'}</div></div></div></div></div>${deepNavHtml(card,s.backPageIndex,revealed)}${mediaRequirementOf(card)==='required_for_question'?`<div id="questionVisualGate" class="question-visual-gate" role="status" aria-live="polite">Memeriksa gambar inti pertanyaan…</div>`:''}${!procedure?`<div class="clue-card" id="clueBox"><span class="info-icon">✦</span><div id="clueText">${revealed?'Jawaban dibuka. Timer dijeda.':'Clue pertama muncul pada detik ke-5.'}</div><button class="reveal-clues" id="showClues" ${clues.length?'':'disabled'}>Clue (${clues.length})</button></div>`:''}<div id="ratingControls">${s.rated?.has(card.id)?'<div class="notice">Sudah dinilai pada sesi ini. Gunakan Berikutnya; melihat kartu sebelumnya tidak menghapus rating.</div>':revealed?renderRatings():renderSwipeGuide()}</div><div class="player-controls"><button class="button secondary" id="playerPrevious" ${s.index<=0?'disabled':''}>← Sebelumnya</button><button class="button secondary" id="playerFlip">${revealed?'↶ Lihat depan':'↻ Balik kartu'}</button><button class="button secondary" id="playerRead" title="Buka seluruh teks tanpa risiko terpotong">☷ Baca lengkap${hasExplanation(card)?" + pembahasan":""}</button>${state.backend!=='local'?'<button class="button secondary" id="playerRefresh" title="Baca perubahan isi terbaru dari ChatGPT MCP">↻ Perbarui isi</button>':''}<button class="button ghost" id="playerSkip">Berikutnya →</button></div><p class="session-meta">${procedure?'Urutan tindakan mengikuti sumber · tanpa timer dan clue · rating bukan sertifikasi teknik. ':''}${deep?'Depan: swipe untuk rating · Belakang: swipe untuk halaman · Rating via tombol.':'Swipe kiri / kanan termasuk di tengah kartu'} · Space: balik · 1–4: rating setelah flip · Z: undo. ${state.backend==='local'?'Data tersimpan di browser.':'Penyimpanan lokal dahulu, sinkronisasi kemudian.'}</p></div>`;
 s.enterDirection=0;bindGestures();bindPlayerButtons();updateQuestionVisualGate();tick();
}
function renderRatings(){return `<div class="rating-grid">${[['Lupa','0','forget','↶'],['Sulit','1','','◌'],['Bagus','2','','✓'],['Mudah','3','easy','✦']].map(([text,rating,cls,icon])=>`<button class="rating ${cls}" data-rating="${rating}"><span>${icon}</span>${text}<small>${Number(rating)+1} / ${rating==='0'?'←':rating==='3'?'→':'tap'}</small></button>`).join('')}</div>`}
function renderSwipeGuide(){return `<div class="swipe-guide"><span class="left">← Belum tahu</span><span>Swipe tanpa harus membalik</span><span class="right">Sudah tahu →</span></div>`}
function updateClueDisplay(){const s=state.session;if(!s||s.flipped)return;const card=playerCard();if(!card)return;const latest=s.cluesSeen.at(-1),c=card.clues?.find(x=>x.atSecond===latest),txt=$('#clueText');if(txt)txt.textContent=c?`Petunjuk ${s.cluesSeen.length}: ${c.text}`:'Clue pertama muncul pada detik ke-5.';const btn=$('#showClues');if(btn){btn.disabled=!s.cluesSeen.length;btn.textContent=`Clue (${s.cluesSeen.length})`;}}
function tick(){cancelAnimationFrame(rafId);const s=state.session;if(!s||state.route!=='player'||!playerCard())return;
 const now=clockMs(),timerOn=playerTimerEnabled(s),elapsed=timerOn?s.clock.seconds(now):0;
 if(timerOn){const remain=Math.max(0,Math.ceil((s.clock.durationMs-s.clock.elapsed(now))/1000));const pill=$('#timerPill');if(pill){pill.textContent=remain+'s';pill.classList.toggle('expired',remain===0);}}
 if(timerOn&&state.settings.clues&&!s.flipped){const newly=dueClues(elapsed).filter(x=>!s.cluesSeen.includes(x));
  if(newly.length){s.cluesSeen.push(...newly);const latest=playerCard().clues?.find(c=>c.atSecond===newly.at(-1));if(latest){toast(`✦ Clue ${s.cluesSeen.length}: ${latest.text}`);playTone(690,.055);}updateClueDisplay();}
 }
 if(timerOn&&s.clock.expired(now)&&!s.started){s.started=true;toast('20 detik habis. Kamu boleh membuka jawaban atau swipe.');}
 rafId=requestAnimationFrame(tick);
}
function flip(){const s=state.session;if(!s||s.processing||state.modal)return;s.flipped=!s.flipped;s.backPageIndex=0;
 if(s.flipped){s.clock.pause(clockMs());}else if(playerTimerEnabled(s)&&document.visibilityState==='visible'){s.clock.resume(clockMs());}
 $$('.face-content').forEach(el=>{el.scrollTop=0;el.tabIndex=el.closest('.flash-face.back')?(s.flipped?0:-1):(s.flipped?-1:0);});
 $('#flashScene')?.classList.toggle('flipped',s.flipped);$('.flash-face.front')?.setAttribute('aria-hidden',String(s.flipped));$('.flash-face.back')?.setAttribute('aria-hidden',String(!s.flipped));$('#ratingControls').innerHTML=s.rated?.has(playerCard()?.id)?'<div class="notice">Kartu ini sudah dinilai di sesi ini. Silakan lanjut.</div>':s.flipped?renderRatings():renderSwipeGuide();updateQuestionVisualGate();$('#playerFlip').textContent=s.flipped?'↶ Lihat depan':'↻ Balik kartu';$('.timer-line span:first-child').textContent=s.flipped?'✦ Jawaban terbuka':s.procedure?'✦ Peragakan dahulu, baru balik':'✦ Ingat dulu, baru balik';if(s.flipped){if($('#clueText'))$('#clueText').textContent='Jawaban dibuka. Timer dijeda.';}else updateClueDisplay();updateDeepPageUI();
 // On narrow/short screens the flip button may be below the card. After tapping it,
 // restore the card to the visible viewport so the first answer line and touch area
 // are immediately reachable, rather than leaving the card above the scroll position.
 if(s.flipped&&window.innerWidth<=520){requestAnimationFrame(()=>{
  if(state.session!==s||!s.flipped)return;
  const stage=$('#flashStage');if(!stage)return;
  const r=stage.getBoundingClientRect();
  if(r.top<0||r.bottom>window.innerHeight)stage.scrollIntoView({block:'start',behavior:'instant'});
 });}
}
function bindPlayerButtons(){
 $('#playerFlip')?.addEventListener('click',flip);
 $('#playerRead')?.addEventListener('click',()=>openCardReader(state.session?.flipped?'back':'front'));
 $('#playerSkip')?.addEventListener('click',()=>advanceNoRating());
 $('#playerPrevious')?.addEventListener('click',previousCard);
 $('#playerRefresh')?.addEventListener('click',()=>void refresh());
 $('#playerUndo')?.addEventListener('click',()=>void undo());
 $('#deepPrev')?.addEventListener('click',()=>moveDeepPage(-1));
 $('#deepNext')?.addEventListener('click',()=>moveDeepPage(1));
 $('#showClues')?.addEventListener('click',()=>{
  const s=state.session;if(!s||!s.cluesSeen.length)return;
  const list=s.cluesSeen.map(t=>playerCard().clues.find(x=>x.atSecond===t)?.text).filter(Boolean);
  toast(list.join(' · '));
 });
}
/**
 * A single Pointer Events surface covers the entire card, including its scrollable
 * central content and image. Capture keeps the gesture alive after leaving the card;
 * the pan-y touch-action keeps vertical scrolling native on mobile. We only steal a
 * gesture after it is unambiguously horizontal, so vertical text scrolling still works.
 */
function bindGestures(){
 const stage=$('#flashStage'),motion=$('#flashMotion'),left=$('#stickerLeft'),right=$('#stickerRight');
 if(!stage||!motion)return;
 let pointer=null,paintFrame=0,suppressClickUntil=0;
 const reduced=()=>state.settings.reducedMotion||window.matchMedia('(prefers-reduced-motion: reduce)').matches;
 const paint=()=>{
  paintFrame=0;
  if(!pointer||pointer.axis!=='horizontal')return;
  const x=pointer.dx, width=Math.max(260,stage.clientWidth),deepGesture=!!(state.session?.flipped&&hasDeepPages(playerCard()));
  const shown=Math.max(-width*.67,Math.min(width*.67,x));
  const ratio=Math.min(1,Math.abs(x)/Math.max(92,width*.22));
  if(deepGesture){const inner=$('#deepPageBody');if(inner){inner.style.transform=`translate3d(${shown*.32}px,0,0)`;inner.style.opacity=String(1-ratio*.22);}}
  else {motion.style.transform=`translate3d(${shown}px,0,0) rotate(${reduced()?0:shown/width*12}deg)`;motion.style.opacity=String(1-ratio*.16);}
  left.style.opacity=String(x<0?ratio:0);
  right.style.opacity=String(x>0?ratio:0);
 };
 const reset=()=>{
  if(paintFrame){cancelAnimationFrame(paintFrame);paintFrame=0;}
  motion.classList.remove('is-dragging');
  motion.style.transform='';motion.style.opacity='';const inner=$('#deepPageBody');if(inner){inner.style.transform='';inner.style.opacity='';}
  left.style.opacity='0';right.style.opacity='0';
 };
 const finishCapture=id=>{try{if(stage.hasPointerCapture(id))stage.releasePointerCapture(id);}catch{}};
 stage.addEventListener('pointerdown',e=>{
  if(pointer||state.modal||state.session?.processing||!e.isPrimary||(e.pointerType==='mouse'&&e.button!==0))return;
  // Real controls remain clickable. Images are deliberately NOT excluded: users
  // can swipe over their center, or simply tap to open the full-size preview.
  if(e.target instanceof Element&&e.target.closest('button,a,iframe,input,textarea,select,[contenteditable="true"]'))return;
  pointer={id:e.pointerId,x:e.clientX,y:e.clientY,at:performance.now(),dx:0,dy:0,axis:'pending',
   zoomTarget:e.target instanceof Element&&!!e.target.closest('[data-zoom]'),samples:[{x:e.clientX,t:performance.now()}]};
  // Preserve native click on images; capture only if that touch becomes a drag.
  // Capture only after a horizontal movement: native vertical scroll must remain reachable at the top of long cards.
  if(!pointer.zoomTarget&&!e.target.closest('.face-content'))try{stage.setPointerCapture(e.pointerId);}catch{}
 });
 stage.addEventListener('pointermove',e=>{
  if(!pointer||pointer.id!==e.pointerId)return;
  const dx=e.clientX-pointer.x,dy=e.clientY-pointer.y;
  if(pointer.axis==='pending'){
   if(Math.abs(dy)>10&&Math.abs(dy)>Math.abs(dx)*1.12){pointer.axis='vertical';return;}
   if(Math.abs(dx)<8||Math.abs(dx)<=Math.abs(dy)*1.1)return;
   pointer.axis='horizontal';motion.classList.add('is-dragging');
   if(pointer.zoomTarget)try{stage.setPointerCapture(e.pointerId);}catch{}
  }
  if(pointer.axis!=='horizontal')return;
  pointer.dx=dx;pointer.dy=dy;
  const now=performance.now();pointer.samples.push({x:e.clientX,t:now});
  pointer.samples=pointer.samples.filter(p=>now-p.t<=100).slice(-8);
  if(e.cancelable)e.preventDefault();
  if(!paintFrame)paintFrame=requestAnimationFrame(paint);
 });
 const done=(e,cancelled)=>{
  if(!pointer||pointer.id!==e.pointerId)return;
  const p=pointer;
  const dx=e.clientX-p.x,dy=e.clientY-p.y;
  pointer=null;
  finishCapture(p.id);
  if(p.axis==='horizontal'){
   // Sampling recent movement lets a deliberate short flick commit, while a
   // long drag works even when released slowly after moving left/right/back.
   const recent=p.samples.find(s=>s.t>=performance.now()-100)||p.samples[0];
   const dt=Math.max(16,performance.now()-recent.t);
   const velocity=(e.clientX-recent.x)/dt*1000;
   const rating=cancelled?null:dragRating(dx,dy,velocity);
   // Native click may follow a touch/pointer release, especially over an image.
   suppressClickUntil=performance.now()+350;
   if(rating!==null){
    if(paintFrame){cancelAnimationFrame(paintFrame);paintFrame=0;}
    p.dx=dx;p.dy=dy;pointer=p;paint();pointer=null;
    motion.classList.remove('is-dragging');
    if(state.session?.flipped&&hasDeepPages(playerCard())){reset();moveDeepPage(dx<0?1:-1);}
    else void rate(rating,{swipeDirection:Math.sign(dx)});
   }else reset();
  }else if(!cancelled&&p.axis==='pending'&&!p.zoomTarget){
   reset();if(!(state.session?.flipped&&hasDeepPages(playerCard())))flip();
  }else reset();
 };
 stage.addEventListener('pointerup',e=>done(e,false));
 stage.addEventListener('pointercancel',e=>done(e,true));
 stage.addEventListener('lostpointercapture',e=>{
  // The old child (e.g. IMG) loses implicit touch capture when the stage
  // takes over. That event bubbles: do not mistake it for stage cancellation.
  if(e.target===stage&&pointer?.id===e.pointerId){pointer=null;reset();}
 });
 // Native image dragging (desktop) otherwise steals pointer events mid-swipe.
 stage.addEventListener('dragstart',e=>e.preventDefault());
 // Stop a delayed click from reaching the document-level media zoom handler.
 stage.addEventListener('click',e=>{
  if(performance.now()<suppressClickUntil){e.preventDefault();e.stopImmediatePropagation();}
 },true);
}
function animateSwipeExit(direction){
 const motion=$('#flashMotion'),stage=$('#flashStage');
 if(!motion||!stage||state.settings.reducedMotion||window.matchMedia('(prefers-reduced-motion: reduce)').matches)return Promise.resolve();
 motion.classList.remove('is-dragging');
 return new Promise(resolve=>{
  requestAnimationFrame(()=>{
   // Leave the full viewport, not merely the original 135px drag clamp.
   motion.classList.add('swipe-exiting');
   motion.style.transform=`translate3d(${direction*(stage.clientWidth+130)}px,0,0) rotate(${direction*14}deg)`;
   motion.style.opacity='0';
  });
  setTimeout(resolve,205);
 });
}
function previousCard(){const s=state.session;if(!s||s.processing||state.modal||s.index<=0)return; s.index--;initCard();renderPlayer();}
function advanceNoRating(){const s=state.session;if(!s||s.processing||state.modal)return;s.index++;initCard();renderPlayer();}
async function rate(rating,options={}){const s=state.session;if(!s||s.processing||!playerCard())return;
 if(s.rated?.has(playerCard().id)){toast('Kartu ini sudah dinilai pada sesi ini; gunakan Berikutnya.');return;}
 if(!questionVisualStatus(playerCard()).ready){toast('Pertanyaan visual belum siap: gambar inti harus tampil sebelum review. Gunakan Lewati.');updateQuestionVisualGate();return;}
 if(!s.flipped&&!([0,3].includes(rating)))return;
 s.processing=true;s.clock.pause(clockMs());const c=playerCard(),elapsedMs=Math.floor(s.clock.elapsed(clockMs()));
 const event={id:uuid(),operationId:null,deckId:s.deck.id,cardId:c.id,rating,answerRevealed:s.flipped,cluesSeen:[...s.cluesSeen],elapsedMs:playerTimerEnabled(s)?elapsedMs:0,timedOut:playerTimerEnabled(s)&&s.clock.expired(clockMs()),reviewedAt:new Date().toISOString(),undoneAt:null};event.operationId=event.id;
 try{
  state.reviews.push(event);if(state.backend!=='local')state.queue.push({kind:'review',payload:event});
  await Promise.all([persist(),options.swipeDirection?animateSwipeExit(options.swipeDirection):Promise.resolve()]);state.prevReview={event,index:s.index};s.rated?.add(c.id);
  playTone(rating===0?290:690,.085);vibrate(10);s.index++;initCard();s.enterDirection=options.swipeDirection||0;s.processing=false;renderPlayer();if(state.backend!=='local'){void flushQueue();if(state.quizPendingActions.length)void quizFlushPending();}
 }catch(error){state.reviews=state.reviews.filter(x=>x.id!==event.id);state.queue=state.queue.filter(q=>q.payload?.id!==event.id);s.processing=false;const motion=$('#flashMotion');if(motion){motion.classList.remove('swipe-exiting','is-dragging');motion.style.transform='';motion.style.opacity='';}toast('Review gagal disimpan: '+error.message);}
}
async function undo(){const prev=state.prevReview,s=state.session;if(!prev||!s||s.processing)return;s.processing=true;
 const event=state.reviews.find(x=>x.id===prev.event.id);if(event)event.undoneAt=new Date().toISOString();
 const queued=state.queue.some(q=>q.kind==='review'&&q.payload?.id===prev.event.id);
 if(queued)state.queue=state.queue.filter(q=>!(q.kind==='review'&&q.payload?.id===prev.event.id));
 else if(state.backend!=='local')state.queue.push({kind:'undo',payload:{reviewId:prev.event.id,operationId:uuid()}});
 try{await persist();s.index=prev.index;s.rated?.delete(prev.event.cardId);state.prevReview=null;initCard();s.processing=false;renderPlayer();toast('Rating dibatalkan.');if(state.backend!=='local'){void flushQueue();if(state.quizPendingActions.length)void quizFlushPending();}}catch(e){s.processing=false;toast('Undo gagal: '+e.message)}
}
async function cloudReviewCall(name,payload){if(state.backend==='embedded')return hostCall(name,payload);const endpoint=name==='undo_review'?'/api/review/undo':'/api/review';const resp=await fetch(endpoint,{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});if(!resp.ok)throw Error((await resp.json()).error||`HTTP ${resp.status}`);return resp.json();}
let flushing=false;
async function flushQueue(){if(flushing||state.backend==='local'||!navigator.onLine)return;flushing=true;
 try{
  while(state.queue.length){const item=state.queue[0];await cloudReviewCall(item.kind==='undo'?'undo_review':'record_review',item.payload);state.queue.shift();await persist();}
 }catch(e){toast('Sinkronisasi akan dicoba lagi ketika koneksi tersedia.');}
 finally{flushing=false;}
}
async function refresh(){if(state.syncing)return;if(state.backend==='local'){await persist();render();toast('Data lokal tetap tersimpan di browser ini.');return;}
 state.syncing=true;const refreshBtn=$('#headerRefresh');if(refreshBtn)refreshBtn.disabled=true;
 try{await flushQueue();const cloud=await fetchCloud();mediaFallbackFailed.clear();state.decks=cloud.data.decks||[];state.folders=cloud.data.folders||[];state.media=cloud.data.media||[];state.visualBindings=cloud.data.visualBindings||[];state.quizzes=cloud.data.quizSets||[];state.quizFolders=cloud.data.quizFolders||[];state.quizAttempts=cloud.data.quizAttempts||[];state.visualMaps=cloud.data.canvases||[];state.visualMapFolders=cloud.data.canvasFolders||[];
 if(state.route==='visual-map'&&state.visualMap){const id=state.visualMap.id;try{await loadVisualMap(id);}catch(e){toast(e.message);}}
 const pending=state.queue.filter(q=>q.kind==='review').map(q=>q.payload);
 const remote=cloud.data.reviews||[],remoteIds=new Set(remote.map(r=>r.id));
 state.reviews=[...remote,...pending.filter(p=>!remoteIds.has(p.id))];
 if(state.session){
  const s=state.session,oldCardId=playerCard()?.id,updated=state.decks.find(d=>d.id===s.deck.id);
  if(!updated){stopSession();state.route='library';document.body.classList.remove('in-player');}
  else{
   s.deck=updated;
   const ids=new Set(s.cards.map(c=>c.id));
   s.cards=s.procedure?orderedProcedureCards(updated.cards):updated.cards.filter(c=>ids.has(c.id));
   let at=s.cards.findIndex(c=>c.id===oldCardId);
   if(at<0){at=Math.min(s.index,s.cards.length);s.index=at;initCard();}
   else{s.index=at;s.backPageIndex=Math.min(s.backPageIndex,backPagesFor(playerCard()).length-1);}
  }
 }
 await persist();render();toast('Isi terbaru dari MCP sudah dimuat.');}
 catch(e){toast('Tidak bisa mengambil data cloud: '+e.message);}
 finally{state.syncing=false;const b=$('#headerRefresh');if(b)b.disabled=false;}
}
async function createWithChatGPT(){const folder=state.folders.find(f=>f.id===state.activeFolderId);const destination=folder&&state.backend!=='local'?` Simpan langsung ke folder ${folder.name} menggunakan folderId=${folder.id} pada tool create_deck.`:'';const message='Buatkan satu deck flashcard Noodl. Tanyakan dulu topik dan sumber yang ingin kupakai. Untuk teori buat front, back singkat, dan tepat tiga clue pada 5/10/15 detik. Jika materi kompleks, pakai backPages[] (id unik, kind, title, blocks, sourceRefs) berisi teknik, temuan normal, abnormal, diagnosis banding, dan visual hanya jika relevan. MCP bisa membaca isi dengan get_card_content/list_card_contents/search_card_contents dan mengedit bagian terpilih dengan patch_card_content memakai expectedRevision; jangan tulis ulang deck bila hanya satu halaman berubah. Kalau sumbernya daftar tilik OSCE, jangan acak langkah: buat procedureStep berurutan 1..N dari butir tilik asli dengan checklistItem, phase, critical, sourceDocument, sourcePage. Tidak perlu clue untuk tilik; mode urutan otomatis tanpa timer. Jangan mengarang butir atau menilai kompetensi hanya dari swipe. Simpan lewat MCP create_deck. Jangan wajibkan gambar untuk kartu teks. Jika gambar hanya pelengkap, mediaRequirement=optional atau biarkan kosong; hanya pertanyaan yang tidak mungkin dijawab tanpa gambar menggunakan mediaRequirement=required_for_question. Gambar boleh pada front atau back, tetapi harus diimpor dan dicek lewat MCP sebelum dipasang. Jika ada gambar dari dokumen atau internet, benar-benar buka gambar FINAL lewat inspect_media_image, catat sumber dan lisensi, lalu gunakan attach_verified_visuals_batch dengan dua laporan pemeriksaan per gambar. Jangan minta konfirmasi manual atau mengklaim gambar sudah terpasang sebelum get_deck dan list_media menunjukkan hasilnya.'+destination;
 if(looksEmbedded()&&window.openai?.sendFollowUpMessage){try{await window.openai.sendFollowUpMessage({prompt:message});return;}catch(e){toast('Permintaan ke ChatGPT gagal.');return;}}
 const win=window.open('https://chatgpt.com/','_blank','noopener,noreferrer');try{await navigator.clipboard.writeText(message);toast('Instruksi disalin. Tempel di ChatGPT yang terhubung ke Noodl.');}catch{if(win)win.close();toast('Izinkan clipboard atau buka ChatGPT secara manual.');}
}
async function localUpload(file){if(!file||file.size>4_000_000||!['image/png','image/jpeg','image/webp'].includes(file.type))throw Error('Hanya PNG/JPEG/WebP maksimum 4 MB.');
 const bitmap=await createImageBitmap(file);const w=bitmap.width,h=bitmap.height;bitmap.close();if(w<32||h<32||w>4096||h>4096||w*h>12_000_000)throw Error('Dimensi gambar di luar batas aman.');
 const src=await new Promise((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve(r.result);r.onerror=()=>reject(r.error);r.readAsDataURL(file)});
 if(!/^data:image\/(?:png|jpeg|webp);base64,/.test(src))throw Error('Format gambar tidak valid');
 const m={id:uuid(),status:'approved',mime:file.type,width:w,height:h,bytes:file.size,provenance:{kind:'manual',origin:file.name,sourcePage:null,license:'',description:'Unggahan pengguna'},visualReview:{observation:'Byte gambar berhasil didekode, kecocokan materi belum diperiksa.',legible:false,relevant:false},dataUrl:src};
 state.media.unshift(m);await persist();return m;
}
async function chunkUploadViaMcp(file){
 if(!window.openai?.callTool)throw Error('MCP app tools tidak tersedia');
 const provenance={kind:'manual',origin:file.name,description:'Unggahan langsung dari perangkat pengguna melalui MCP'};
 const started=await hostCall('app_begin_media_upload',{byteLength:file.size,mimeType:file.type,fileName:file.name,provenance});
 const chunkSize=started.chunkBytes||96*1024;
 let sent=0;
 for(let index=0;sent<file.size;index++){
  const bytes=new Uint8Array(await file.slice(sent,Math.min(file.size,sent+chunkSize)).arrayBuffer());
  let binary='';for(let k=0;k<bytes.length;k+=8192)binary+=String.fromCharCode(...bytes.subarray(k,k+8192));
  const result=await hostCall('app_upload_media_chunk',{uploadId:started.uploadId,index,base64:btoa(binary)});
  sent+=bytes.length;
  if(result.receivedBytes!==sent)throw Error('Progres unggah MCP tidak cocok dengan jumlah byte dikirim');
  const button=$('#uploadMedia');if(button)button.textContent=`Mengunggah ${Math.round(100*sent/file.size)}%`;
 }
 return hostCall('app_finish_media_upload',{uploadId:started.uploadId});
}
async function uploadOneImage(file){
 if(!file||file.size<24||file.size>4_000_000||!['image/png','image/jpeg','image/webp'].includes(file.type))throw Error('Hanya PNG/JPEG/WebP maksimum 4 MB.');
 if(state.backend==='local')return localUpload(file);
 if(state.backend==='web'){
  const body=new FormData();body.set('file',file);body.set('provenance',JSON.stringify({kind:'manual',origin:file.name,description:'Unggahan pribadi'}));
  const r=await fetch('/api/media/upload',{method:'POST',body});if(!r.ok)throw Error((await r.json()).error);return r.json();
 }
 if(state.backend==='embedded')return chunkUploadViaMcp(file);
 throw Error('Tidak ada cloud backend aktif; gambar belum dikirim.');
}
async function uploadMedia(){
 const files=[...($('#mediaFile')?.files||[])];if(!files.length)return toast('Pilih satu atau beberapa file gambar.');
 const button=$('#uploadMedia');if(button)button.disabled=true;
 let success=0;const errors=[];
 for(const file of files){
  try{
   if(button)button.textContent=`Unggah ${success+1}/${files.length}…`;
   const media=await uploadOneImage(file);
   if(state.backend!=='local')state.media.unshift(media);
   success++;
  }catch(e){errors.push(`${file.name}: ${e.message}`);}
 }
 await persist();render();
 if(errors.length)toast(`${success} berhasil disimpan; ${errors.length} gagal: ${errors[0]}`);
 else toast(`${success} gambar berhasil disimpan. ChatGPT dapat memeriksa dan memasangkannya ke kartu lewat MCP.`);
}

async function previewMedia(id,label='Gambar materi'){
 const media=state.media.find(m=>m.id===id);if(!media)return;
 if(state.session?.clock)state.session.clock.pause(clockMs());
 let src=mediaSrc(id);if(!src)return toast('Gambar tidak tersedia');
 const image=new Image();image.src=src;
 try{await image.decode();}catch{try{src=await ensureMediaViaMcp(id);image.src=src;await image.decode();}catch(e){return toast('Gambar gagal dibuka: '+e.message);}}
 state.modal={id,type:'media-preview',rendered:true};
 modalRoot.innerHTML=`<div class="preview-modal zoom-modal" id="visualViewer" role="dialog" aria-modal="true" aria-labelledby="mediaTitle"><div class="modal-panel zoom-modal-panel"><div class="session-head"><div><span class="kicker">ZOOM & PAN · GAMBAR SUMBER</span><h2 id="mediaTitle">${safe(label)}</h2></div><button class="button ghost" id="closePreview" aria-label="Tutup gambar">Tutup ✕</button></div><div class="image-zoom-viewport" id="imageZoomViewport" role="region" aria-label="Gambar dapat diperbesar dan digeser dengan sentuhan atau mouse"><img id="fullPreview" class="zoomable-image" src="${safe(src)}" alt="${safe(label)}" draggable="false"/></div><div class="image-zoom-toolbar" role="group" aria-label="Kontrol pembesaran gambar"><button type="button" class="button secondary" id="zoomOut" aria-label="Perkecil gambar">−</button><strong id="zoomLevel" aria-live="polite">100%</strong><button type="button" class="button secondary" id="zoomIn" aria-label="Perbesar gambar">＋</button><button type="button" class="button ghost" id="zoomReset">Atur ulang</button></div><p class="zoom-instructions">Zoom dengan dua jari atau roda mouse; geser gambar untuk melihat detail. Gestur kartu dinonaktifkan selama jendela ini terbuka.</p><div class="notice"><strong>Sumber:</strong> ${safe(media.provenance?.origin||'Tidak diketahui')} · ${media.width}×${media.height} · ${safe(media.mime)}<br><strong>Integritas:</strong> ${safe(media.sha256||'belum tercatat')}<br><strong>Lisensi:</strong> ${safe(media.provenance?.license||'sumber pribadi / belum dicatat')}</div></div></div>`;
 $('#closePreview')?.addEventListener('click',closeModal);
 installImageZoom();
}
function installImageZoom(){
 const view=$('#imageZoomViewport'),img=$('#fullPreview'),label=$('#zoomLevel');if(!view||!img)return;
 const points=new Map();let scale=1,dx=0,dy=0,pinch=null,last=null;
 const clamp=(v,min,max)=>Math.max(min,Math.min(max,v));
 const update=()=>{
  const width=img.offsetWidth||view.clientWidth,height=img.offsetHeight||view.clientHeight;
  dx=clamp(dx,-Math.max(0,(width*scale-view.clientWidth)/2),Math.max(0,(width*scale-view.clientWidth)/2));
  dy=clamp(dy,-Math.max(0,(height*scale-view.clientHeight)/2),Math.max(0,(height*scale-view.clientHeight)/2));
  img.style.transform=`translate3d(${dx}px,${dy}px,0) scale(${scale})`;
  if(label)label.textContent=Math.round(scale*100)+'%';
  view.classList.toggle('is-zoomed',scale>1.01);
 };
 const setScale=(value)=>{scale=clamp(value,1,5);if(scale===1){dx=0;dy=0;}update();};
 const distance=arr=>Math.hypot(arr[0].x-arr[1].x,arr[0].y-arr[1].y);
 view.addEventListener('pointerdown',e=>{
  points.set(e.pointerId,{x:e.clientX,y:e.clientY});view.setPointerCapture(e.pointerId);
  if(points.size===1){last={x:e.clientX,y:e.clientY};pinch=null;}
  else if(points.size===2){pinch={distance:distance([...points.values()]),scale};last=null;}
 });
 view.addEventListener('pointermove',e=>{
  if(!points.has(e.pointerId))return;
  const old=points.get(e.pointerId);points.set(e.pointerId,{x:e.clientX,y:e.clientY});
  if(points.size===2&&pinch){const now=distance([...points.values()]);setScale(pinch.scale*(now/Math.max(1,pinch.distance)));}
  else if(points.size===1&&scale>1){dx+=e.clientX-old.x;dy+=e.clientY-old.y;update();}
 });
 const end=e=>{points.delete(e.pointerId);if(points.size===1){last=[...points.values()][0];pinch=null;}else if(!points.size){pinch=null;last=null;}};
 view.addEventListener('pointerup',end);view.addEventListener('pointercancel',end);
 view.addEventListener('wheel',e=>{e.preventDefault();setScale(scale*(e.deltaY<0?1.18:1/1.18));},{passive:false});
 view.addEventListener('dblclick',()=>setScale(scale<2?2:1));
 $('#zoomIn')?.addEventListener('click',()=>setScale(scale*1.3));
 $('#zoomOut')?.addEventListener('click',()=>setScale(scale/1.3));
 $('#zoomReset')?.addEventListener('click',()=>{scale=1;dx=0;dy=0;update();});
 img.addEventListener('load',update);update();
}
function closeModal(){const wasReader=state.modal?.kind==='card-reader';state.modal=null;document.body.classList.remove('reading-open');modalRoot.innerHTML='';if(wasReader)$('#playerRead')?.focus({preventScroll:true});if(state.session&&!state.session.flipped&&document.visibilityState==='visible')state.session.clock.resume(clockMs());}
async function rejectMedia(id){const m=state.media.find(m=>m.id===id);if(!m)return;
 try{
  if(state.backend==='embedded')await hostCall('app_reject_media',{mediaId:id});
  else if(state.backend==='web'){const r=await fetch('/api/media/'+id+'/reject',{method:'POST'});if(!r.ok)throw Error((await r.json()).error);}
  m.status='rejected';delete m.dataUrl;await persist();closeModal();render();toast('Gambar ditolak.');
 }catch(e){toast('Penolakan gagal: '+e.message);}
}
function pickTargetCard(assetId){
 const media=state.media.find(m=>m.id===assetId);if(!media||media.status!=='approved')return toast('Gambar belum berhasil tersimpan atau belum lolos pemeriksaan byte.');
 const options=state.decks.flatMap(deck=>(deck.cards||[]).map(card=>({deck,card})));
 if(!options.length)return toast('Tidak ada kartu tujuan.');
 modalRoot.innerHTML=`<div class="preview-modal" role="dialog" aria-modal="true"><div class="modal-panel" style="max-width:700px"><span class="kicker">SUMBER DAN KEC0COKAN GAMBAR</span><h2>Pilih flashcard</h2><p>Pemeriksaan aset dan pemeriksaan kecocokan kartu adalah dua hal berbeda. Setelah memilih kartu, ChatGPT wajib mengirim cek sumber dan cek gambar final.</p><img class="modal-image" style="max-height:220px" src="${safe(mediaSrc(assetId))}" alt="Gambar kandidat"/><form id="attachImageForm"><label for="targetCard">Kartu tujuan</label><select class="search" style="width:100%" id="targetCard" required>${options.map(({deck,card},i)=>`<option value="${i}">${safe(deck.title)} · ${safe(card.front?.find(b=>b.type==='text')?.text||'Kartu').slice(0,90)}</option>`).join('')}</select><label for="targetPage">Target gambar</label><select class="search" style="width:100%" id="targetPage" aria-label="Halaman tempat gambar ditempel"></select><div class="modal-footer"><button type="button" class="button ghost" id="cancelAttach">Batal</button><button type="submit" class="button primary">${state.backend==='local'?'Pasang ilustrasi lokal':'Buat kandidat pemeriksaan'}</button></div></form></div></div>`;
 const setTargetPages=()=>{
  const c=options[Number($('#targetCard').value)]?.card;
  $('#targetPage').innerHTML=`<option value="front">Depan — gambar pertanyaan</option><option value="back">Belakang — jawaban inti</option>${(c?.backPages||[]).map(p=>`<option value="page:${safe(p.id)}">Deep Card · ${safe(p.title)}</option>`).join('')}`;
 };
 $('#targetCard').addEventListener('change',setTargetPages);setTargetPages();
 $('#cancelAttach').addEventListener('click',closeModal);
 $('#attachImageForm').addEventListener('submit',async event=>{event.preventDefault();const selected=options[Number($('#targetCard').value)];if(!selected)return;
  if(state.backend==='local'){
   closeModal();return toast('Mode lokal belum bisa membuktikan dua pemeriksaan per kartu. Upload dan pasang melalui backend MCP terhubung.');
  }
  try{
   const target=$('#targetPage').value;
   const args={deckId:selected.deck.id,cardId:selected.card.id,mediaId:assetId,side:target==='front'?'front':'back',...(target.startsWith('page:')?{pageId:target.slice(5)}:{})};
   let result;
   if(state.backend==='embedded')result=await hostCall('create_visual_candidate',args);
   else {const res=await fetch('/api/visual/candidates',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(args)});const data=await res.json();if(!res.ok)throw Error(data.error);result=data;}
   state.visualBindings.unshift(result);await persist();closeModal();render();toast('Kandidat tercatat. Selanjutnya ChatGPT harus melakukan cek sumber dan cek visual final.');
  }catch(e){toast('Tidak bisa membuat kandidat: '+e.message);}
 });
}
async function visualCall(name,endpoint,body){
 if(state.backend==='embedded')return hostCall(name,body);
 if(state.backend!=='web')throw Error('Pemeriksaan kartu memerlukan backend MCP yang terhubung.');
 const r=await fetch(endpoint,{method:body?'POST':'GET',headers:body?{'Content-Type':'application/json'}:undefined,body:body?JSON.stringify(body):undefined,credentials:'same-origin'});
 const result=await r.json();if(!r.ok)throw Error(result.error||'Server rejected visual operation');return result;
}
async function refreshVisual(){
 if(state.backend==='local')return;
 const data=state.backend==='embedded'?await hostCall('app_snapshot'):await (await fetch('/api/snapshot',{credentials:'same-origin',cache:'no-store'})).json();
 state.decks=data.decks||state.decks;state.folders=data.folders||state.folders;state.media=data.media||state.media;state.visualBindings=data.visualBindings||[];
 await persist();render();
}
async function previewCardBinding(id){
 const binding=state.visualBindings.find(x=>x.bindingId===id);if(!binding)return toast('Pasangan tidak ditemukan.');
 try{
  const audit=await visualCall('get_card_visual_audit','/api/visual/'+id+'/audit');
  const deck=state.decks.find(d=>d.id===binding.deckId),card=deck?.cards.find(c=>c.id===binding.cardId);
  const target=binding.pageId?card?.backPages?.find(p=>p.id===binding.pageId):null;
  let src=mediaSrc(binding.mediaId),im=new Image();im.src=src;
  try{await im.decode();}catch{src=await ensureMediaViaMcp(binding.mediaId);}
  const reports=audit.checks||[];
  state.modal={type:'visual-audit',id};
  modalRoot.innerHTML=`<div class="preview-modal" role="dialog" aria-modal="true" aria-label="Audit gambar tanpa persetujuan"><div class="modal-panel"><div class="session-head"><div><span class="kicker">AUDIT VISUAL · TWO CHECKS</span><h2>Gambar dan kartu</h2></div><button class="button ghost" id="closePreview">Tutup ✕</button></div><p><b>Pertanyaan:</b> ${safe(card?.front?.find(b=>b.type==='text')?.text||'Tidak ditemukan')}</p><p><b>Target:</b> ${safe(target?.title||'Jawaban inti')}</p><img class="modal-image" src="${safe(src)}" alt="Gambar final yang disimpan"/><p class="note">Status ${safe(audit.status)} · Sumber ${safe(binding.provenance?.origin||'?')} · Gambar cocok hanya jika kedua laporan terisi dengan hasil pemeriksaan yang nyata.</p>${reports.map(r=>`<div class="notice"><strong>${safe(r.phase)} · ${safe(r.result)}</strong><p>${safe(r.report?.evidenceNote||r.report?.supportedClaim||'Tidak ada laporan')}</p></div>`).join('')}</div></div>`;
  $('#closePreview')?.addEventListener('click',closeModal);
 }catch(e){toast('Audit visual gagal: '+e.message);}
}
async function attachApprovedBinding(id){
 const b=state.visualBindings.find(x=>x.bindingId===id);if(!b)return toast('Binding tidak ditemukan.');
 const deck=state.decks.find(x=>x.id===b.deckId);if(!deck)return toast('Deck tidak ditemukan.');
 try{
  await visualCall('attach_visual_to_card','/api/visual/'+id+'/attach',{bindingId:id,operationId:uuid(),expectedRevision:deck.revision});
  await refreshVisual();toast('Gambar lolos dua pemeriksaan dan berhasil ditautkan ke kartu.');
 }catch(e){toast('Belum terpasang: '+e.message+' · Perbarui deck lalu ulangi pemasangan.');}
}

const folderNamesEqual=(a,b)=>a.trim().replace(/\s+/g,' ').toLowerCase()===b.trim().replace(/\s+/g,' ').toLowerCase();
function validFolderName(v){const name=String(v||'').trim().replace(/\s+/g,' ');if(!name||name.length>72||/[/\\\u0000-\u001f\u007f]/.test(name)||name==='.'||name==='..')throw Error('Nama folder tidak valid (1–72 karakter, tanpa slash).');return name;}
function localFolderOp(action,args){
 const existing=state.folders,folder=existing.find(f=>f.id===args.folderId);
 const destination=(args.parentId||args.folderId===null)?args.parentId:null;
 const sameName=(parentId,name,except=null)=>existing.some(f=>f.id!==except&&f.parentId===parentId&&folderNamesEqual(f.name,name));
 if(action==='create_folder'){
  const parentId=args.parentId||null,name=validFolderName(args.name);
  if(parentId&&!existing.some(f=>f.id===parentId))throw Error('Folder induk tidak ada');
  if(folderPath(parentId).length>=6)throw Error('Maksimal 6 tingkat folder');
  if(sameName(parentId,name))throw Error('Folder dengan nama yang sama sudah ada di lokasi ini');
  const next={id:uuid(),name,parentId,revision:1,createdAt:new Date().toISOString(),updatedAt:new Date().toISOString()};existing.push(next);return {folderId:next.id};
 }
 if(action==='move_deck_to_folder'){
  const deck=state.decks.find(d=>d.id===args.deckId);if(!deck)throw Error('Deck tidak ditemukan');
  const folderId=args.folderId||null;if(folderId&&!existing.some(f=>f.id===folderId))throw Error('Folder tujuan tidak ditemukan');
  if((deck.folderId||null)!==folderId){deck.folderId=folderId;deck.revision++;}return {deckId:deck.id,folderId};
 }
 if(!folder)throw Error('Folder tidak ditemukan');
 if(action==='rename_folder'){
  const name=validFolderName(args.name);if(sameName(folder.parentId,name,folder.id))throw Error('Nama folder sudah ada di lokasi ini');
  folder.name=name;folder.revision++;return {folderId:folder.id};
 }
 if(action==='move_folder'){
  const parentId=args.parentId||null;
  if(parentId&&!existing.some(f=>f.id===parentId))throw Error('Folder induk tidak ditemukan');
  if(parentId===folder.id||folderPath(parentId).some(p=>p.id===folder.id))throw Error('Folder tidak boleh dipindah ke dalam dirinya sendiri');
  const depth=(id)=>{const children=existing.filter(f=>f.parentId===id);return children.length?1+Math.max(...children.map(x=>depth(x.id))):1;};
  if(folderPath(parentId).length+depth(folder.id)>6)throw Error('Maksimal 6 tingkat folder');
  if(sameName(parentId,folder.name,folder.id))throw Error('Nama folder bentrok di lokasi tujuan');
  if(folder.parentId!==parentId){folder.parentId=parentId;folder.revision++;}return {folderId:folder.id,parentId};
 }
 if(action==='delete_folder'){
  for(const child of existing.filter(f=>f.parentId===folder.id)){
   if(sameName(folder.parentId,child.name,child.id))throw Error('Nama subfolder bentrok di folder induk. Pindahkan atau ubah nama lebih dulu.');
  }
  for(const child of existing)if(child.parentId===folder.id){child.parentId=folder.parentId;child.revision++;}
  for(const deck of state.decks)if(deck.folderId===folder.id){deck.folderId=folder.parentId;deck.revision++;}
  state.folders=existing.filter(f=>f.id!==folder.id);
  if(state.activeFolderId===folder.id)state.activeFolderId=folder.parentId;
  return {folderId:folder.id,deleted:true};
 }
 throw Error('Operasi folder tidak dikenal');
}
async function folderCall(action,payload){
 if(state.backend==='local'){const result=localFolderOp(action,payload);await persist();render();return result;}
 const result=state.backend==='embedded'?await hostCall(action,payload):await (async()=>{
  const endpoints={create_folder:'/api/folders',rename_folder:'/api/folders/rename',move_folder:'/api/folders/move',delete_folder:'/api/folders/delete',move_deck_to_folder:'/api/folders/move-deck'};
  const resp=await fetch(endpoints[action],{method:'POST',headers:{'Content-Type':'application/json'},credentials:'same-origin',body:JSON.stringify(payload)});
  const data=await resp.json();if(!resp.ok)throw Error(data.error||'Folder operation failed');return data;
 })();
 await refreshFoldersQuiet();return result;
}
async function refreshFoldersQuiet(){
 if(state.backend==='local')return;
 const {data}=await fetchCloud();state.decks=data.decks||[];state.folders=data.folders||[];state.media=data.media||[];state.visualBindings=data.visualBindings||[];
 if(state.activeFolderId&&!state.folders.some(f=>f.id===state.activeFolderId))state.activeFolderId=null;
 await persist();render();
}
function folderForm(action,id){
 const folder=state.folders.find(f=>f.id===id),deck=state.decks.find(d=>d.id===id),isCreate=action==='create',isRename=action==='rename',isDelete=action==='delete',isMoveFolder=action==='move',isMoveDeck=action==='move-deck';
 if(!isCreate&&!deck&&!folder)return toast('Folder / deck tidak ditemukan');
 const heading={create:'Buat folder baru',rename:'Ganti nama folder',delete:'Hapus folder (isi tetap aman)',move:'Pindahkan folder','move-deck':'Pindahkan deck'}[action];
 const initialParent=isCreate?state.activeFolderId:isMoveDeck?deck.folderId:folder?.parentId;
 let body='';
 if(isCreate||isRename){body=`<label class="folder-label" for="folderName">Nama folder</label><input class="search folder-input" id="folderName" name="name" maxlength="72" required value="${safe(isRename?folder.name:'')}" placeholder="Contoh: Blok 9"/><label class="folder-label" for="parentFolder">${isCreate?'Lokasi folder':'Folder induk saat ini'}</label><select class="search folder-input" id="parentFolder" name="parentId" ${isRename?'disabled':''}>${folderOptions(isRename?folder.parentId:initialParent)}</select>`;}
 else if(isMoveDeck||isMoveFolder){body=`<p>Memindahkan <b>${safe(deck?.title||folder?.name)}</b> tidak mengubah isi kartu maupun progres review.</p><label class="folder-label" for="parentFolder">Lokasi tujuan</label><select class="search folder-input" id="parentFolder" name="parentId">${folderOptions(initialParent,isMoveFolder?folder.id:null)}</select>`;}
 else if(isDelete){const sub=state.folders.filter(f=>f.parentId===folder.id).length,decks=state.decks.filter(d=>d.folderId===folder.id).length;body=`<div class="notice">Folder <b>${safe(folder.name)}</b> akan dihapus. <b>${decks} deck</b> dan <b>${sub} subfolder</b> dipindahkan satu tingkat ke atas. Tidak ada kartu, gambar, atau riwayat review yang dihapus. Jika nama subfolder bentrok, operasi dibatalkan.</div>`;}
 state.modal={type:'folder-operation',action,id};
 modalRoot.innerHTML=`<div class="preview-modal" role="dialog" aria-modal="true" aria-label="${safe(heading)}"><div class="modal-panel folder-dialog"><h2>${safe(heading)}</h2><form id="folderEditForm">${body}<div class="modal-footer"><button class="button ghost" type="button" id="cancelFolderEdit">Batal</button><button class="button ${isDelete?'danger':'primary'}" type="submit">${isDelete?'Hapus folder saja':'Simpan perubahan'}</button></div></form></div></div>`;
 $('#cancelFolderEdit').addEventListener('click',closeModal);
 $('#folderEditForm').addEventListener('submit',async event=>{
  event.preventDefault();const btn=event.target.querySelector('[type="submit"]');btn.disabled=true;
  try{
   const fd=new FormData(event.target),parentId=(fd.get('parentId')||null),operationId=uuid();let name=null,payload;
   const revision=folder?.revision??deck?.revision;
   if(isCreate){name=validFolderName(fd.get('name'));payload={operationId,name,parentId};}
   else if(isRename){name=validFolderName(fd.get('name'));payload={operationId,folderId:folder.id,expectedRevision:revision,name};}
   else if(isMoveFolder)payload={operationId,folderId:folder.id,expectedRevision:revision,parentId};
   else if(isMoveDeck)payload={operationId,deckId:deck.id,expectedRevision:revision,folderId:parentId};
   else payload={operationId,folderId:folder.id,expectedRevision:revision};
   await folderCall(({create:'create_folder',rename:'rename_folder',move:'move_folder',delete:'delete_folder','move-deck':'move_deck_to_folder'})[action],payload);
   if(isCreate){state.activeFolderId=payload.parentId;state.search='';}
   if(isDelete&&state.activeFolderId===folder.id)state.activeFolderId=folder.parentId;
   closeModal();render();toast(isDelete?'Folder dihapus; deck dan subfolder tetap aman.':'Perubahan folder disimpan.');
  }catch(e){btn.disabled=false;toast(e.message||'Gagal menyimpan folder');}
 });
 $('#folderName')?.focus();
}
async function shareCloud(action,args={},type='deck'){
 if(state.backend==='local')throw Error('Berbagi tautan membutuhkan backend Noodl yang terhubung.');
 const method=action==='list'?'GET':'POST';
 const isQuiz=type==='quiz';
 if(state.backend==='embedded'){
  const tools=isQuiz?{list:'app_list_quiz_shares',create:'app_create_quiz_share',revoke:'app_revoke_quiz_share'}:
   {list:'list_deck_shares',create:'create_deck_share',revoke:'revoke_deck_share'};
  return hostCall(tools[action],args);
 }
 const base=isQuiz?'/api/quizzes/shares':'/api/shares';
 const endpoint=action==='revoke'?`${base}/revoke`:isQuiz&&action==='list'?`${base}?${new URLSearchParams(args)}`:base;
 const response=await fetch(endpoint,{method,credentials:'same-origin',headers:{'Content-Type':'application/json'},...(method==='POST'?{body:JSON.stringify(args)}:{})});
 const result=await response.json();if(!response.ok)throw Error(result.error||`HTTP ${response.status}`);return result;
}
async function shareDeck(deckId){
 const deck=state.decks.find(d=>d.id===deckId);if(!deck)return;
 if(state.backend==='local')return toast('Mode lokal: deploy sinkronisasi cloud sebelum berbagi.');
 state.modal={kind:'deck-share',deckId};
 modalRoot.innerHTML=`<div class="preview-modal" role="dialog" aria-modal="true" aria-label="Bagikan deck"><div class="modal-panel"><span class="kicker">CLOUD SHARE · BACA SAJA</span><h2>Bagikan ${safe(deck.title)}</h2><p class="note">Siapa saja yang memiliki tautan dapat membaca semua isi deck dan gambar yang sudah terpasang. <strong>Review, folder, dan identitas akunmu tidak dibagikan.</strong> Tautan berlaku 30 hari dan bisa dicabut kapan saja.</p><div id="shareCurrent">Memeriksa link aktif…</div><div id="shareNewLink"></div><div class="modal-footer"><button type="button" class="button secondary" id="shareClose">Tutup</button><button type="button" class="button primary" id="shareCreate">Buat tautan baru</button></div></div></div>`;
 $('#shareClose').addEventListener('click',closeModal);
 $('#shareCreate').addEventListener('click',async()=>{
  const btn=$('#shareCreate');btn.disabled=true;
  try{const result=await shareCloud('create',{deckId,expiresDays:30});
   $('#shareNewLink').innerHTML=`<div class="notice"><strong>Tautan baru siap, link lama (jika ada) telah dicabut.</strong><div class="share-link"><input id="shareLinkValue" aria-label="Tautan deck" readonly value="${safe(result.url)}"/><button type="button" class="button secondary" id="shareCopy">Salin</button></div><small>Berlaku sampai ${safe(new Date(result.expiresAt).toLocaleDateString('id-ID'))}. Simpan tautan ini; token rahasia tidak disimpan sebagai teks di server.</small></div>`;
   $('#shareCopy').addEventListener('click',async()=>{try{await navigator.clipboard.writeText(result.url);toast('Tautan deck disalin.');}catch{const inp=$('#shareLinkValue');inp.select();toast('Salin URL yang dipilih secara manual.');}});
   await loadSharesForModal(deckId);
  }catch(e){toast('Gagal membuat tautan: '+e.message);}finally{btn.disabled=false;}
 });
 await loadSharesForModal(deckId);
}
async function loadSharesForModal(deckId){
 const box=$('#shareCurrent');if(!box)return;
 try{const result=await shareCloud('list');const active=(result.shares||[]).filter(x=>x.deckId===deckId&&x.active);
  if(!active.length){box.innerHTML='<p class="note">Belum ada tautan aktif untuk deck ini.</p>';return;}
  box.innerHTML=active.map(x=>`<div class="share-active"><span>Link aktif hingga ${safe(new Date(x.expiresAt).toLocaleDateString('id-ID'))}. Konten selalu mengikuti deck terbaru.</span><button type="button" class="button danger" data-revoke-share="${safe(x.id)}">Cabut link</button></div>`).join('');
 }catch(e){box.textContent='Status berbagi tidak tersedia: '+e.message;}
}
async function shareQuiz(quizId){
 const quiz=state.quizzes.find(item=>item.id===quizId);
 if(!quiz||state.backend==='local')return;
 const modal={kind:'quiz-share',quizId};
 state.modal=modal;
 modalRoot.innerHTML=`<div class="preview-modal" role="dialog" aria-modal="true" aria-labelledby="quizShareTitle"><div class="modal-panel folder-dialog">
 <h2 id="quizShareTitle">Bagikan ${safe(quiz.title)}</h2>
 <p>Siapa pun yang punya tautan dapat mengerjakan kuis tanpa login. Soal, gambar, dan pembahasan tersedia melalui tautan selama 30 hari.</p>
 <div id="quizShareStatus" role="status">Memuat status tautan…</div>
 <div id="quizShareLink"></div><div class="modal-footer">
 <button class="button secondary" id="quizShareClose" type="button">Tutup</button>
 <button class="button danger" id="quizShareRevoke" type="button" hidden>Cabut tautan</button>
 <button class="button primary" id="quizShareCreate" type="button" disabled>Buat tautan publik</button></div></div></div>`;
 const close=$('#quizShareClose'),create=$('#quizShareCreate'),revoke=$('#quizShareRevoke');
 const status=$('#quizShareStatus'),link=$('#quizShareLink');
 let active;
 function showActive(share){
  active=share;
  revoke.hidden=!share;
  create.textContent=share?'Ganti tautan':'Buat tautan publik';
  status.textContent=share
   ?`Tautan aktif hingga ${new Date(share.expiresAt).toLocaleDateString('id-ID')}. Ganti tautan akan mencabut tautan sebelumnya.`
   :'Belum ada tautan publik untuk kuis ini.';
 }
 async function changeShare(action,args,onSuccess){
  create.disabled=revoke.disabled=true;
  try{
   const result=await shareCloud(action,args,'quiz');
   if(state.modal===modal)onSuccess(result);
  }catch(error){
   if(state.modal===modal)status.textContent=error.message||'Tautan kuis tidak dapat diperbarui.';
  }finally{create.disabled=revoke.disabled=false;}
 }
 close.onclick=closeModal;
 close.focus();
 create.onclick=()=>void changeShare('create',{quizId},result=>{
  showActive({id:result.shareId,expiresAt:result.expiresAt});
  link.innerHTML=`<label for="quizShareUrl">Salin tautan ini</label><div class="share-link"><input id="quizShareUrl" readonly value="${safe(result.url)}"><button class="button secondary" id="quizShareCopy" type="button">Salin</button></div>`;
  $('#quizShareCopy').onclick=async()=>{
   const input=$('#quizShareUrl');
   try{await navigator.clipboard.writeText(input.value);toast('Tautan kuis disalin.');}
   catch{input.select();toast('Salin URL yang dipilih secara manual.');}
  };
 });
 revoke.onclick=()=>void changeShare('revoke',{shareId:active.id},()=>{
  link.replaceChildren();
  showActive(null);
  status.textContent='Tautan kuis sudah dicabut.';
 });
 await changeShare('list',{quizId},({shares})=>showActive(shares[0]));
}
function exportLocal(){const bytes=new Blob([JSON.stringify({format:'noodl-flashcards-backup-v1',exportedAt:new Date().toISOString(),decks:state.decks,folders:state.folders,reviews:state.reviews,media:state.media,quizzes:state.quizzes,quizFolders:state.quizFolders,quizAttempts:state.quizAttempts},null,2)],{type:'application/json'});const url=URL.createObjectURL(bytes);const a=document.createElement('a');a.href=url;a.download='noodl-flashcards-backup.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
function playTone(freq=600,duration=.09){if(!state.settings.sound)return;try{const ctx=new (window.AudioContext||window.webkitAudioContext)();const osc=ctx.createOscillator(),gain=ctx.createGain();osc.type='sine';osc.frequency.value=freq;gain.gain.setValueAtTime(.045,ctx.currentTime);gain.gain.exponentialRampToValueAtTime(.001,ctx.currentTime+duration);osc.connect(gain);gain.connect(ctx.destination);osc.start();osc.stop(ctx.currentTime+duration);osc.onended=()=>ctx.close();}catch{}}
function vibrate(pattern=8){if(state.settings.haptics)navigator.vibrate?.(pattern)}
// All UI events use delegation; generated content is escaped and never inserted as executable HTML.
// v0.13 — Quiz is a separate collection and test runner, not an SRS flashcard mode.
function demoQuiz(){const t=new Date().toISOString();return {id:'demo-quiz-001',title:'DEMO — Latihan pilihan ganda',description:'Soal buatan untuk menguji UI, bukan soal resmi ujian.',folderId:null,revision:1,updatedAt:t,questionCount:3,questions:[{id:'dq-1',stem:'Berapakah hasil 7 + 5?',clue:'Pecah angka 5 supaya kamu bisa menjumlahkan sampai 10 terlebih dahulu.',options:[{id:'A',text:'10'},{id:'B',text:'12'},{id:'C',text:'14'},{id:'D',text:'16'}],correctOptionId:'B',explanation:'7 + 5 = 12.',distractorExplanations:{A:'Kurang dua.',C:'Lebih dua.',D:'Lebih empat.'},source:null,tags:['demo'],imageAssetId:null},{id:'dq-2',stem:'Dalam sebuah pilihan ganda single best answer, berapa jawaban terbaik yang harus ada?',options:[{id:'A',text:'Satu'},{id:'B',text:'Dua'},{id:'C',text:'Tidak harus ada'}],correctOptionId:'A',explanation:'Single best answer berarti ada tepat satu jawaban terbaik.',source:null,tags:['demo'],imageAssetId:null},{id:'dq-3',stem:'Jika 2 × 6 = 12, berapa 3 × 6?',options:[{id:'A',text:'12'},{id:'B',text:'18'},{id:'C',text:'24'}],correctOptionId:'B',explanation:'3 × 6 = 18.',source:null,tags:['demo'],imageAssetId:null}]};}
function quizFolderPath(id){const path=[],seen=new Set();while(id){const f=state.quizFolders.find(x=>x.id===id);if(!f||seen.has(id))break;seen.add(id);path.unshift(f);id=f.parentId;}return path;}
function quizRangePicker(quiz){
 const n=quiz.questionCount??quiz.questions?.length??0;
 if(n<=250)return '';
 const options=[`<option value="all">Semua ${n} soal (jika muat)</option>`];
 for(let start=0;start<n;start+=250){
  const end=Math.min(n,start+250);
  options.push(`<option value="${start}:${end-start}">Soal ${start+1}–${end}</option>`);
 }
 return `<label class="quiz-range-picker">Bagian ujian<select class="quiz-range-select" data-quiz-id="${safe(quiz.id)}" aria-label="Pilih bagian quiz ${safe(quiz.title)}">${options.join('')}</select></label>`;
}
function renderQuizListing(){const query=(state.quizSearch||'').toLowerCase().trim(),folders=state.quizFolders.filter(x=>query?x.name.toLowerCase().includes(query):x.parentId===state.quizFolderId),sets=state.quizzes.filter(x=>query?(x.title+' '+(x.description||'')).toLowerCase().includes(query):(x.folderId??null)===state.quizFolderId);
 const attemptFor=id=>state.quizAttempts.find(a=>a.quizId===id&&a.status==='in_progress');
 return `<section class="folder-section"><div class="folder-section-head"><h2 class="section-heading">Folder Quiz <span class="chip">${folders.length}</span></h2></div>${folders.length?`<div class="folder-grid">${folders.map(f=>`<div class="folder-tile"><button class="folder-open" data-quiz-action="folder-open" data-id="${safe(f.id)}"><span class="folder-symbol">▧</span><span class="folder-info"><strong>${safe(f.name)}</strong><small>Folder khusus bank soal</small></span><span class="folder-arrow">›</span></button><div class="folder-actions"><button data-quiz-action="folder-rename" data-id="${safe(f.id)}">Ubah nama</button><button data-quiz-action="folder-move" data-id="${safe(f.id)}">Pindah</button><button data-quiz-action="folder-delete" data-id="${safe(f.id)}">Hapus folder</button></div></div>`).join('')}</div>`:'<p class="folder-empty">Belum ada folder Quiz di sini.</p>'}</section><section class="folder-section"><div class="folder-section-head"><h2 class="section-heading">Paket soal <span class="chip">${sets.length}</span></h2></div>${sets.length?`<div class="deck-grid">${sets.map(q=>`<article class="quiz-tile"><div class="quiz-tile-icon">✎</div><h3>${safe(q.title)}</h3><p>${safe(q.description||'Latihan multiple choice.')}</p><div class="quiz-meta"><span>${q.questionCount??q.questions?.length??0} soal</span><span>Versi ${q.revision}</span></div>${attemptFor(q.id)?'':quizRangePicker(q)}<div class="quiz-tile-actions"><button class="button primary" data-quiz-action="${attemptFor(q.id)?'resume':'start'}" data-id="${safe(attemptFor(q.id)?.attemptId||q.id)}">${attemptFor(q.id)?'Lanjutkan':'Mulai quiz'} →</button><button class="button secondary" data-quiz-action="set-move" data-id="${safe(q.id)}" title="Pindahkan paket soal">▤</button>${state.backend==='local'?'':`<button class="button secondary" data-quiz-action="share" data-id="${safe(q.id)}">Bagikan</button>`}</div></article>`).join('')}</div>`:'<div class="empty"><h3>Belum ada soal di sini</h3><p>Minta ChatGPT membuat bank soal Quiz dari materi yang kamu pilih.</p></div>'}</section>`;}
function renderQuizLibrary(){const p=quizFolderPath(state.quizFolderId);if(state.quizFolderId&&!p.some(f=>f.id===state.quizFolderId))state.quizFolderId=null;const complete=state.quizAttempts.filter(a=>a.status==='submitted'),running=state.quizAttempts.filter(a=>a.status==='in_progress');return `<div class="screen"><div style="padding-top:38px"><span class="kicker">NOODL ✦ TEST YOUR UNDERSTANDING</span><h1 class="page-title">Batch Quiz <span style="color:var(--violet)">✎</span></h1><p class="page-intro">Bank soal dan folder terpisah dari flashcard. Kerjakan beberapa pilihan ganda, simpan progres, lalu bahas kesalahan dari riwayat yang sama.</p></div><section class="stats"><div class="stat"><div class="number">${state.quizzes.length}</div><div class="label">Paket quiz</div></div><div class="stat"><div class="number">${complete.length}</div><div class="label">Sesi selesai</div></div><div class="stat"><div class="number">${running.length}</div><div class="label">Belum disubmit</div></div></section><div class="quiz-section-nav"><button class="button primary" data-quiz-action="history">◷ Riwayat pengerjaan</button><button class="button secondary" data-quiz-action="create-chat">✧ Buat soal dengan ChatGPT</button></div><nav class="folder-crumbs" aria-label="Folder Quiz"><button data-quiz-action="folder-open" data-id="">⌂ Semua Quiz</button>${p.map(f=>`<span>›</span><button data-quiz-action="folder-open" data-id="${safe(f.id)}">${safe(f.name)}</button>`).join('')}</nav><div class="library-tools"><input class="search" id="quizSearch" placeholder="Cari folder atau soal..." aria-label="Cari bank soal" value="${safe(state.quizSearch||'')}"/><button class="button secondary" data-quiz-action="folder-create">＋ Folder Quiz</button></div><div id="quizListing">${renderQuizListing()}</div><div class="notice">Quiz tidak mengubah jadwal SRS flashcard. Jawaban benar dan pembahasan baru ditampilkan setelah sesi dikirim. Riwayat yang tersimpan mempertahankan versi soal asli.</div></div>`;}
function quizPageRange(){const a=state.quizAttempt,n=a?.questions?.length||0,size=[10,20,50].includes(state.quizPageSize)?state.quizPageSize:20,i=Math.max(0,Math.min(state.quizIndex,n-1));const start=Math.floor(i/size)*size;return {start,end:Math.min(start+size,n),size,totalPages:Math.max(1,Math.ceil(n/size))};}
function quizCounts(){const a=state.quizAttempt;return {answered:a?.questions?.filter(q=>!!a.answers?.[q.id]?.selectedOptionId).length||0,flagged:a?.questions?.filter(q=>!!a.answers?.[q.id]?.flagged).length||0,total:a?.questions?.length||0};}
function renderQuizQuestion(q,i){const a=state.quizAttempt.answers?.[q.id]||{},selected=a.selectedOptionId??null;const missing=!!q.requiresImage&&(!q.imageAssetId||!mediaSrc(q.imageAssetId)||state.quizBrokenImages.has(q.imageAssetId));return `<article class="quiz-question-panel quiz-batch-question" id="quiz-question-${i+1}" data-question-index="${i}" data-question-id="${safe(q.id)}"><div class="quiz-question-top"><span class="kicker">SOAL ${String(i+1).padStart(2,'0')}</span><button class="quiz-flag" data-quiz-action="flag" data-index="${i}" aria-pressed="${!!a.flagged}">${a.flagged?'⚑ Ditandai':'⚐ Tandai'}</button></div><div class="quiz-stem">${safe(q.stem)}</div>${q.imageAssetId&&mediaSrc(q.imageAssetId)&&!state.quizBrokenImages.has(q.imageAssetId)?`<div class="quiz-image"><img data-media-id="${safe(q.imageAssetId)}" data-zoom="${safe(q.imageAssetId)}" src="${safe(mediaSrc(q.imageAssetId))}" alt="Gambar penunjang soal ${i+1}" loading="lazy"/><small>Ketuk gambar untuk memperbesar</small></div>`:q.imageAssetId&&!q.requiresImage?'<p class="quiz-muted">Gambar pendukung tidak tersedia; soal teks tetap bisa dikerjakan.</p>':''}${missing?'<p class="quiz-error">Gambar inti soal tidak tersedia; soal ini belum bisa dijawab.</p>':''}<div class="quiz-options" role="group" aria-label="Pilihan jawaban soal ${i+1}">${q.options.map((option,j)=>`<button class="quiz-option ${selected===option.id?'selected':''}" data-quiz-action="answer" data-index="${i}" data-option="${safe(option.id)}" ${missing?'disabled':''} aria-pressed="${selected===option.id}"><span class="quiz-letter">${String.fromCharCode(65+j)}</span><span>${safe(option.text)}</span><span class="quiz-selection">${selected===option.id?'✓':''}</span></button>`).join('')}</div>${q.clue?`<details class="quiz-clue"><summary>Butuh petunjuk?</summary><p>${safe(q.clue)}</p></details>`:''}<div class="quiz-confidence"><span>Seberapa yakin? <small>opsional</small></span>${[[1,'Menebak'],[2,'Ragu'],[3,'Yakin']].map(([v,label])=>`<button class="quiz-confidence-btn ${a.confidence===v?'selected':''}" data-quiz-action="confidence" data-index="${i}" data-value="${v}" aria-pressed="${a.confidence===v}">${label}</button>`).join('')}</div></article>`;}
function renderQuizPlayer(){const attempt=state.quizAttempt;if(!attempt)return '<p>Belum ada sesi quiz.</p>';const {start,end,size,totalPages}=quizPageRange(),{answered,flagged,total}=quizCounts(),page=Math.floor(start/size)+1;
 return `<div class="screen quiz-player-page quiz-batch-page"><div class="session-head"><button class="button secondary" data-quiz-action="leave">← Keluar</button><div><h2 class="session-title">${safe(attempt.quizTitle||state.quizzes.find(x=>x.id===attempt.quizId)?.title||'Batch Quiz')}</h2><p class="session-sub"><span data-quiz-counter>${answered} / ${total} terjawab</span> · <span data-quiz-flags>${flagged} ditandai</span> · ${state.backend==='local'?'Tersimpan lokal':'Sinkronisasi cloud'}</p></div><button class="button secondary" data-quiz-action="history" title="Riwayat ujian">◷</button></div><div class="progress-rail"><div class="progress-bar" data-quiz-progress style="width:${Math.round(answered/Math.max(1,total)*100)}%"></div></div><div class="quiz-batch-toolbar"><label for="quizBatchSize">Tampilkan <select id="quizBatchSize" aria-label="Jumlah soal per halaman">${[10,20,50].map(n=>`<option value="${n}" ${n===size?'selected':''}>${n} soal</option>`).join('')}</select></label><strong>Halaman ${page} / ${totalPages}</strong><button class="button secondary" data-quiz-action="next-unanswered">Soal belum dijawab ↗</button><small class="quiz-save-indicator" role="status" aria-live="polite">${quizSaveStatus()}</small><button class="button secondary" data-quiz-action="retry-save" ${state.quizSyncError?'':'hidden'}>Ulangi simpan</button></div><details class="quiz-index-drawer"><summary>Navigasi nomor soal · ${total} soal</summary><nav class="quiz-numbers" aria-label="Pilih nomor soal">${attempt.questions.map((item,j)=>`<button class="quiz-number ${j===state.quizIndex?'current':''} ${attempt.answers?.[item.id]?.selectedOptionId?'answered':''} ${attempt.answers?.[item.id]?.flagged?'flagged':''}" data-quiz-action="jump" data-index="${j}" aria-label="Soal ${j+1}">${j+1}</button>`).join('')}</nav></details><div class="quiz-batch-questions">${attempt.questions.slice(start,end).map((q,j)=>renderQuizQuestion(q,start+j)).join('')}</div><div class="quiz-player-controls"><button class="button secondary" data-quiz-action="prev" ${start===0?'disabled':''}>← ${size} soal sebelumnya</button><button class="button secondary" data-quiz-action="next" ${end===total?'disabled':''}>${size} soal berikutnya →</button></div><div class="quiz-submit-panel"><span data-quiz-submit-count>${answered} dari ${total} terjawab · ${flagged} ditandai</span><button class="button secondary" data-quiz-action="reset" title="Kosongkan jawaban sesi ini tanpa menghapus soalnya">↺ Reset jawaban</button><button class="button primary" data-quiz-action="submit" ${state.quizSyncError?'disabled':''}>Kirim & lihat hasil ✦</button></div><p class="quiz-muted">Kunci dan pembahasan tetap tersembunyi hingga sesi dikirim.</p></div>`;}
function renderQuizHistory(){const rows=state.quizAttempts;return `<div class="screen narrow"><div style="padding-top:35px"><span class="kicker">YOUR QUIZ JOURNAL</span><h1 class="page-title">Riwayat Quiz ◷</h1><p class="page-intro">Nilai, jawaban yang keliru, dan versi soal saat dikerjakan tetap tersimpan. ChatGPT bisa membacanya lewat MCP setelah sesi dikirim.</p></div><div class="quiz-section-nav"><button class="button secondary" data-quiz-action="library">← Bank soal</button><button class="button primary" data-quiz-action="create-chat">✧ Buat quiz lagi</button></div>${rows.length?`<div class="quiz-history-list">${rows.map(x=>`<article class="quiz-history-row"><div><strong>${safe(x.quizTitle)}</strong><small>${safe(new Date(x.startedAt).toLocaleString('id-ID'))} · ${x.status==='submitted'?'Selesai':'Belum disubmit'} · Versi soal ${x.quizRevision}</small></div><div class="quiz-history-score">${x.status==='submitted'?`${x.score}/${x.total}`:'—'}</div><button class="button ${x.status==='submitted'?'secondary':'primary'}" data-quiz-action="${x.status==='submitted'?'view-attempt':'resume'}" data-id="${safe(x.attemptId)}">${x.status==='submitted'?'Analisis':'Lanjutkan'}</button></article>`).join('')}${rows.length>=30&&!state.quizHistoryExhausted?'<button class="button secondary full" data-quiz-action="more-history">Muat 30 sesi lebih lama ↓</button>':''}</div>`:'<div class="empty"><h3>Belum ada sesi quiz</h3><p>Kerjakan satu paket soal; riwayat jawaban akan muncul di sini.</p></div>'}</div>`;}
function renderQuizResult(){const result=state.quizResult;if(!result)return '<p>Belum ada hasil.</p>';const m=result.summary,items=result.items||[],pageSize=20,totalPages=Math.max(1,Math.ceil((result.totalItems??items.length)/pageSize)),page=Math.max(0,Math.min(state.quizResultPage||0,totalPages-1)),visible=result.offset===undefined?items.slice(page*pageSize,(page+1)*pageSize):items;return `<div class="screen narrow"><div class="quiz-results-head"><span class="kicker">Sudah dikirim · ${safe(new Date(m.submittedAt).toLocaleString('id-ID'))}</span><h1 class="page-title">Hasil Quiz</h1><div class="quiz-result-score">${m.score}<span> / ${m.total}</span></div><p class="page-intro">${m.percent}% jawaban benar · ${m.unanswered} belum dijawab. Ini hasil dari jawaban yang tersimpan, bukan perkiraan ChatGPT.</p></div><div class="quiz-section-nav"><button class="button primary" data-quiz-action="discuss" data-id="${safe(m.attemptId)}">✧ Bahas kesalahan dengan ChatGPT</button><button class="button secondary" data-quiz-action="history">◷ Riwayat</button><button class="button secondary" data-quiz-action="library">Bank soal</button></div><h2 class="section-heading" style="margin:28px 0 12px">Pembahasan per soal · Halaman ${page+1}/${totalPages}</h2>${result.loadError?'<button class="button secondary" data-quiz-action="result-retry">Muat ulang pembahasan</button>':''}${visible.map((x,j)=>{const i=page*pageSize+j;return ({x,i});}).map(({x,i})=>{const chosen=x.options.find(o=>o.id===x.selectedOptionId),correct=x.options.find(o=>o.id===x.correctOptionId);return `<article class="quiz-analysis ${x.isCorrect?'correct':'incorrect'}"><div class="quiz-analysis-top"><span class="chip">Soal ${i+1}</span><strong>${x.isCorrect?'✓ Benar':x.unanswered?'○ Tidak dijawab':'× Keliru'}</strong></div><h3>${safe(x.stem)}</h3><div class="quiz-answer-comparison"><p><span>Jawabanmu</span><b>${chosen?safe(chosen.text):'Tidak dijawab'}</b></p><p><span>Jawaban terbaik</span><b>${correct?safe(correct.text):'—'}</b></p></div>${!x.isCorrect&&x.distractorExplanations?.[x.selectedOptionId]?`<p class="quiz-why-wrong">Kenapa pilihanmu kurang tepat: ${safe(x.distractorExplanations[x.selectedOptionId])}</p>`:''}<div class="quiz-explanation"><strong>Pembahasan</strong><p>${safe(x.explanation)}</p></div>${x.source?`<small class="quiz-source">Sumber: ${safe(x.source.document)}${x.source.page?' · Hal. '+x.source.page:''}</small>`:''}</article>`;}).join('')}${totalPages>1?`<div class="quiz-result-pagination"><button class="button secondary" data-quiz-action="result-prev" ${page===0?'disabled':''}>← 20 soal sebelumnya</button><span>${page*pageSize+1}–${Math.min(result.totalItems??items.length,(page+1)*pageSize)} dari ${result.totalItems??items.length} pembahasan</span><button class="button secondary" data-quiz-action="result-next" ${page===totalPages-1?'disabled':''}>20 soal berikutnya →</button></div>`:''}<div class="notice">Pembahasan otomatis bukan bukti kualitas soal. Untuk soal medis, periksa kembali sumber dan kemungkinan adanya lebih dari satu jawaban yang sama-sama masuk akal.</div></div>`;}
async function quizCall(name,args={}){
 if(state.backend==='embedded'){
  const tools={historyPage:'list_quiz_attempts',snapshot:'app_quiz_snapshot',createFolder:'create_quiz_folder',renameFolder:'rename_quiz_folder',moveFolder:'move_quiz_folder',deleteFolder:'delete_quiz_folder',moveSet:'move_quiz_to_folder',start:'app_start_quiz_attempt',getAttempt:'app_get_quiz_attempt',answers:'app_save_quiz_answers',answer:'app_answer_quiz_question',submit:'app_submit_quiz_attempt',reset:'app_reset_quiz_attempt',analysis:'app_get_quiz_attempt_analysis'};
  return hostCall(tools[name],args);
 }
 if(state.backend==='web'){
  const routes={historyPage:['GET','/api/quizzes/history?offset='+encodeURIComponent(args.offset||0)+'&limit=30'],snapshot:['GET','/api/quizzes'],createFolder:['POST','/api/quizzes/folders'],renameFolder:['POST','/api/quizzes/folders/rename'],moveFolder:['POST','/api/quizzes/folders/move'],deleteFolder:['POST','/api/quizzes/folders/delete'],moveSet:['POST','/api/quizzes/move'],start:['POST','/api/quizzes/start'],getAttempt:['GET','/api/quizzes/attempts/'+encodeURIComponent(args.attemptId)],answers:['POST','/api/quizzes/answers'],answer:['POST','/api/quizzes/answer'],submit:['POST','/api/quizzes/submit'],reset:['POST','/api/quizzes/reset'],analysis:['GET','/api/quizzes/attempts/'+encodeURIComponent(args.attemptId)+'/analysis?offset='+Number(args.offset||0)+'&limit='+Number(args.limit||20)]};
  const [method,url]=routes[name];const r=await fetch(url,{method,credentials:'same-origin',headers:{'Content-Type':'application/json'},...(method==='POST'?{body:JSON.stringify(args)}:{})});if(!r.ok){
   const error = await r.json().catch(() => ({}));
   throw Error(`HTTP ${r.status}: ${error.error || r.statusText}`);
  }
  return r.json();
 }
 return localQuizCall(name,args);
}
function localQuizCall(name,args){if(name==='snapshot')return {quizSets:state.quizzes,quizFolders:state.quizFolders,quizAttempts:state.quizAttempts};if(name==='historyPage')return {attempts:state.quizAttempts.slice(args.offset||0,(args.offset||0)+30)};
 if(['createFolder','renameFolder','moveFolder','deleteFolder','moveSet'].includes(name)){
  if(name==='createFolder'){const row={id:uuid(),name:args.name,parentId:args.parentId??null,revision:1};if(state.quizFolders.some(f=>f.name.toLowerCase()===row.name.toLowerCase()&&f.parentId===row.parentId))throw Error('Nama folder sudah dipakai');state.quizFolders.push(row);return {folderId:row.id};}
  if(name==='moveSet'){const q=state.quizzes.find(q=>q.id===args.quizId);if(!q)throw Error('Quiz tidak ditemukan');if(q.revision!==args.expectedRevision)throw Error('Revisi berubah');q.folderId=args.folderId??null;q.revision++;return {revision:q.revision};}
  const f=state.quizFolders.find(x=>x.id===args.folderId);if(!f)throw Error('Folder tidak ditemukan');if(f.revision!==args.expectedRevision)throw Error('Revisi folder berubah');
  if(name==='renameFolder'){if(state.quizFolders.some(x=>x.id!==f.id&&x.name.toLowerCase()===args.name.toLowerCase()&&x.parentId===f.parentId))throw Error('Nama sudah dipakai');f.name=args.name;f.revision++;return {revision:f.revision};}
  if(name==='moveFolder'){const parentId=args.parentId??null;if(parentId===f.id||quizFolderPath(parentId).some(x=>x.id===f.id))throw Error('Tidak boleh memindahkan folder ke turunannya');if(quizFolderPath(parentId).length>=6)throw Error('Folder terlalu dalam');f.parentId=parentId;f.revision++;return {revision:f.revision};}
  const p=f.parentId;state.quizFolders.filter(x=>x.parentId===f.id).forEach(x=>{x.parentId=p;x.revision++;});state.quizzes.filter(x=>x.folderId===f.id).forEach(x=>{x.folderId=p;x.revision++;});state.quizFolders=state.quizFolders.filter(x=>x!==f);return {deleted:true};
 }
 if(name==='start'){const set=state.quizzes.find(x=>x.id===args.quizId);if(!set)throw Error('Quiz tidak ditemukan');const at=new Date().toISOString(),questions=set.questions.slice(args.questionOffset??0,(args.questionOffset??0)+(args.questionLimit??set.questions.length)).map(x=>({...x,options:[...x.options]}));const attempt={attemptId:uuid(),quizId:set.id,quizTitle:set.title,quizRevision:set.revision,status:'in_progress',revision:1,questions:questions.map(({correctOptionId,explanation,distractorExplanations,...rest})=>rest),answers:{},startedAt:at};state.quizHistoryRecords??=[];state.quizHistoryRecords.push({attemptId:attempt.attemptId,questions,answers:{},status:'in_progress',quizTitle:set.title,quizId:set.id,quizRevision:set.revision,startedAt:at});state.quizAttempts.unshift({attemptId:attempt.attemptId,quizId:set.id,quizTitle:set.title,quizRevision:set.revision,status:'in_progress',revision:1,score:null,total:questions.length,startedAt:at});return attempt;}
 const raw=state.quizHistoryRecords?.find(x=>x.attemptId===args.attemptId);if(!raw)throw Error('Riwayat lokal tidak ditemukan');const summary=state.quizAttempts.find(x=>x.attemptId===raw.attemptId);if(name==='getAttempt')return {...summary,questions:raw.status==='submitted'?raw.questions:raw.questions.map(({correctOptionId,explanation,distractorExplanations,...rest})=>rest),answers:raw.answers,results:raw.result?.items};
 if(name==='reset'){
  if(raw.status!=='in_progress'||summary.revision!==args.expectedRevision)throw Error('Sesi berubah. Buka kembali quiz ini.');
  raw.answers={};
  return {revision:++summary.revision};
 }
 if(name==='answer'){if(raw.status==='submitted')throw Error('Sesi sudah selesai');if(summary.revision!==args.expectedRevision)throw Error('Revisi berubah');const q=raw.questions.find(q=>q.id===args.questionId);if(!q||args.selectedOptionId&&!q.options.some(o=>o.id===args.selectedOptionId))throw Error('Jawaban tidak valid');raw.answers[q.id]={selectedOptionId:args.selectedOptionId??null,flagged:!!args.flagged,confidence:args.confidence??null,answeredAt:new Date().toISOString()};summary.revision++;return {revision:summary.revision,questionId:q.id,answer:raw.answers[q.id]};}
 if(name==='submit'){if(raw.status==='submitted')return {summary};if(summary.revision!==args.expectedRevision)throw Error('Revisi berubah');const items=raw.questions.map(q=>{const a=raw.answers[q.id]||{},chosen=a.selectedOptionId??null;return {...q,questionId:q.id,selectedOptionId:chosen,isCorrect:chosen===q.correctOptionId,unanswered:!chosen,flagged:!!a.flagged,confidence:a.confidence??null};});const score=items.filter(x=>x.isCorrect).length;raw.result={items};raw.status='submitted';summary.status='submitted';summary.score=score;summary.total=items.length;summary.unanswered=items.filter(x=>x.unanswered).length;summary.percent=Math.round(score/items.length*100);summary.submittedAt=new Date().toISOString();summary.revision++;return {summary};}
 if(name==='analysis'){if(raw.status!=='submitted')throw Error('Selesaikan quiz dahulu');return {summary,items:raw.result.items.filter(x=>!args.onlyMistakes||!x.isCorrect)};}
 throw Error('Unsupported local quiz operation '+name);
}
async function quizUpdateSnapshot(){if(state.backend==='local'){await persist();return;}const r=await quizCall('snapshot');state.quizzes=r.quizSets||[];state.quizFolders=r.quizFolders||[];state.quizAttempts=r.quizAttempts||[];await persist();}
function quizScrollTo(index,behavior='auto'){const target=document.getElementById(`quiz-question-${index+1}`);target?.scrollIntoView({block:'start',behavior});}
function quizJump(index){const a=state.quizAttempt;if(!a)return;const next=Math.max(0,Math.min(a.questions.length-1,index)),oldPage=Math.floor(state.quizIndex/state.quizPageSize),newPage=Math.floor(next/state.quizPageSize);state.quizIndex=next;if(oldPage!==newPage)render();quizRefreshVisible();quizScrollTo(next);void persist();}
function quizStep(delta){const a=state.quizAttempt;if(!a)return;const {start,size}=quizPageRange();quizJump(start+delta*size);}
function quizNextUnanswered(){const a=state.quizAttempt;if(!a)return;const n=a.questions.length;for(let k=1;k<=n;k++){const i=(state.quizIndex+k)%n;if(!a.answers?.[a.questions[i].id]?.selectedOptionId){quizJump(i);return;}}toast('Semua soal sudah dijawab. Periksa yang ditandai sebelum kirim.');}
function quizRefreshVisible(){updateQuizSaveDialog();const a=state.quizAttempt;if(!a||state.route!=='quiz-player')return;const {answered,flagged,total}=quizCounts();const counter=$('[data-quiz-counter]');if(counter)counter.textContent=`${answered} / ${total} terjawab`;const flags=$('[data-quiz-flags]');if(flags)flags.textContent=`${flagged} ditandai`;const progress=$('[data-quiz-progress]');if(progress)progress.style.width=`${Math.round(answered/Math.max(1,total)*100)}%`;const sub=$('[data-quiz-submit-count]');if(sub)sub.textContent=`${answered} dari ${total} terjawab · ${flagged} ditandai`;const status=$('.quiz-save-indicator');if(status)status.textContent=quizSaveStatus();const retry=$('[data-quiz-action="retry-save"]');if(retry){retry.hidden=!state.quizSyncError;retry.disabled=!!quizSaveInFlight;}const submit=$('[data-quiz-action="submit"]');if(submit)submit.disabled=!!state.quizSyncError;for(const el of $$('.quiz-batch-question')){const q=a.questions[Number(el.dataset.questionIndex)],ans=a.answers?.[q.id]||{};for(const b of el.querySelectorAll('[data-quiz-action="answer"]')){const on=ans.selectedOptionId===b.dataset.option;b.classList.toggle('selected',on);b.setAttribute('aria-pressed',String(on));const mark=b.querySelector('.quiz-selection');if(mark)mark.textContent=on?'✓':'';}const fl=el.querySelector('[data-quiz-action="flag"]');if(fl){fl.setAttribute('aria-pressed',String(!!ans.flagged));fl.textContent=ans.flagged?'⚑ Ditandai':'⚐ Tandai';}for(const b of el.querySelectorAll('[data-quiz-action="confidence"]')){const on=ans.confidence===Number(b.dataset.value);b.classList.toggle('selected',on);b.setAttribute('aria-pressed',String(on));}}for(const el of $$('.quiz-number')){const q=a.questions[Number(el.dataset.index)],ans=a.answers?.[q.id]||{};el.classList.toggle('answered',!!ans.selectedOptionId);el.classList.toggle('flagged',!!ans.flagged);el.classList.toggle('current',Number(el.dataset.index)===state.quizIndex);}}
let quizSaveInFlight=null;
let quizRetryTimer;
let quizRetryDelay = 1500;
let quizSaveDialogDismissed = false;

function quizSaveStatus(){
 if(state.quizSyncError==='local')return 'Gagal menyimpan di perangkat';
 if(state.quizSyncError)return 'Gagal sinkronisasi jawaban';
 if(state.quizPendingActions.length){
  const target=state.backend==='local'?'disimpan':'disinkronkan';
  return `${state.quizPendingActions.length} perubahan menunggu ${target}`;
 }
 return 'Semua jawaban tersimpan';
}
function updateQuizSaveDialog(){
 if(!quizSaveDialog)return;
 if(!state.quizSyncError)quizSaveDialogDismissed=false;
 if(!state.quizSyncError||state.route!=='quiz-player'){
  if(quizSaveDialog.open)quizSaveDialog.close();
  return;
 }
 if(quizSaveDialogDismissed)return;
 const local=state.quizSyncError==='local';
 $('#quizSaveTitle').textContent=local?'Jawaban gagal disimpan':'Jawaban gagal disinkronkan';
 $('#quizSaveMessage').textContent=local
  ?'Jawaban masih ada di layar ini. Biarkan halaman tetap terbuka, lalu pilih Ulangi simpan.'
  :'Jawaban masih menunggu sinkronisasi. Periksa koneksi lalu pilih Ulangi simpan.';
 quizSaveRetry.disabled=!!quizSaveInFlight;
 quizSaveRetry.textContent=quizSaveInFlight?'Menyimpan…':'Ulangi simpan';
 if(!quizSaveDialog.open)quizSaveDialog.showModal();
}
function dismissQuizSaveDialog(){
 quizSaveDialogDismissed=true;
 quizSaveDialog.close();
}
async function retryQuizSave(){
 quizSaveDialogDismissed=false;
 await quizFlushPending();
}
async function persistQuizProgress(){
 try{await persist();return true;}
 catch{
  state.quizSyncError='local';
  quizRefreshVisible();
  return false;
 }
}
function scheduleQuizRetry(error){
 const transient = /network|fetch|connection|disconnect|timed? ?out|timeout|offline|rate limit|too many requests|temporar|gateway|HTTP (408|429|5[0-9]{2})/i.test(error.message);
 if(!transient || navigator.onLine === false) return;
 clearTimeout(quizRetryTimer);
 quizRetryTimer = setTimeout(() => { if(state.quizPendingActions.length) void quizFlushPending(); }, quizRetryDelay);
 quizRetryDelay = Math.min(30000, quizRetryDelay * 2);
}
window.addEventListener('online', () => {
 clearTimeout(quizRetryTimer);
 quizRetryDelay = 1500;
 if(state.quizPendingActions.length) void quizFlushPending();
});
function acceptRemoteQuizReset(previous, latest){
 if(!previous || previous.attemptId!==latest.attemptId || latest.status!=='in_progress' ||
    latest.revision<=previous.revision || Object.keys(latest.answers).length) return false;
 state.quizPendingActions=state.quizPendingActions.filter(job=>job.attemptId!==latest.attemptId);
 state.quizAttempt=latest;
 state.quizIndex=0;
 state.quizSyncError=null;
 clearTimeout(quizRetryTimer);
 return true;
}
async function quizFlushPending(){
 if(quizSaveInFlight)return quizSaveInFlight;
 const a=state.quizAttempt;
 if(!a||(!state.quizPendingActions.length&&!state.quizSyncError))return;
 quizSaveInFlight=(async()=>{
  if(!state.quizPendingActions.length){
   if(await persistQuizProgress()&&!state.quizPendingActions.length)state.quizSyncError=null;
  }
  while(state.quizPendingActions.length){
   const job=state.quizPendingActions[0];
   if(job.attemptId!==a.attemptId){
    state.quizSyncError='sync';
    break;
   }
   try{
    let count=1,res;
    if(state.backend==='local'){
     const saved=await quizCall('answer',{...job,expectedRevision:a.revision});
     res={revision:saved.revision,answers:[{questionId:job.questionId,answer:saved.answer}]};
    }else{
     const operationId=job.operationId||uuid();
     const batch=[];
     for(const queued of state.quizPendingActions){
      if(batch.length===20||queued.attemptId!==a.attemptId||queued.operationId!==job.operationId)break;
      batch.push(queued);
     }
     for(const entry of batch)entry.operationId=operationId;
     if(!await persistQuizProgress())break;
     const unique=new Map(batch.map(entry=>[entry.questionId,entry]));
     const changes=[...unique.values()].map(({questionId,selectedOptionId,flagged,confidence})=>({questionId,selectedOptionId,flagged,confidence}));
     res=await quizCall('answers',{attemptId:a.attemptId,operationId,changes,expectedRevision:a.revision});
     count=batch.length;
    }
    if(!Number.isInteger(res?.revision)||!Array.isArray(res.answers))throw Error('Connection interrupted before save confirmation');
    a.revision=res.revision;
    for(const {questionId,answer} of res.answers)if(a.answers[questionId])a.answers[questionId].answeredAt=answer.answeredAt;
    clearTimeout(quizRetryTimer);quizRetryDelay=1500;
    state.quizPendingActions.splice(0,count);
    if(!await persistQuizProgress())break;
    if(!state.quizPendingActions.length)state.quizSyncError=null;
    quizRefreshVisible();
   }catch(err){
    if(/revision changed/i.test(err.message)){
     try{
      const latest=await quizCall('getAttempt',{attemptId:a.attemptId});
      if(acceptRemoteQuizReset(a,latest)){
       if(await persistQuizProgress())toast('Progres sesi telah direset.');
       render();
       break;
      }
     }catch(refreshError){err=refreshError;}
    }
    if(/Quiz attempt not found/i.test(err.message)){
     state.quizPendingActions=state.quizPendingActions.filter(item=>item.attemptId!==a.attemptId);
     state.quizAttempts=state.quizAttempts.filter(item=>item.attemptId!==a.attemptId);
     state.quizAttempt=null;
     state.quizSyncError=null;
     clearTimeout(quizRetryTimer);
     if(state.route==='quiz-player')navigate('quiz');
     toast('Sesi ini sudah tidak tersedia.');
     await persist();
     break;
    }
    state.quizSyncError=state.backend==='local'?'local':'sync';
    quizRefreshVisible();
    if(state.backend!=='local')scheduleQuizRetry(err);
    break;
   }
  }
 })().finally(()=>{quizSaveInFlight=null;quizRefreshVisible();});
 quizRefreshVisible();
 return quizSaveInFlight;
}
function lastSavedQuizIndex(attempt){
 const pending = state.quizPendingActions.filter(job=>job.attemptId===attempt.attemptId).at(-1);
 if(pending){
  const index = attempt.questions.findIndex(question=>question.id===pending.questionId);
  if(index>=0) return index;
 }
 let index = 0;
 let latest = -Infinity;
 attempt.questions.forEach((question,position)=>{
  const time = Date.parse(attempt.answers?.[question.id]?.answeredAt);
  if(time>latest){latest=time;index=position;}
 });
 return index;
}
async function quizOpenAttempt(id){if(quizSaveInFlight)await quizSaveInFlight;
 if(state.quizSyncError||state.quizPendingActions.length){
  if(state.quizAttempt?.attemptId!==id)throw Error('Ada jawaban belum tersimpan; ulangi simpan dahulu');
  if(state.quizSyncError==='local'&&!state.quizPendingActions.length){
   navigate('quiz-player');quizScrollTo(state.quizIndex,'instant');void quizFlushPending();return;
  }
 }
 const attempt=await quizCall('getAttempt',{attemptId:id});if(attempt.status==='submitted'){state.quizResult=await quizCall('analysis',{attemptId:id,offset:0,limit:20});state.quizResultPage=0;navigate('quiz-result');}else{acceptRemoteQuizReset(state.quizAttempt,attempt);if(state.quizPendingActions.length&&state.quizAttempt?.attemptId===id){for(const [qid,answer] of Object.entries(state.quizAttempt.answers||{}))if(state.quizPendingActions.some(j=>j.questionId===qid))attempt.answers[qid]=answer;}state.quizAttempt=attempt;state.quizIndex=lastSavedQuizIndex(attempt);navigate('quiz-player');quizScrollTo(state.quizIndex,'instant');if(state.quizPendingActions.length)void quizFlushPending();}await persist();}
async function quizStart(setId){if(state.quizBusy)return;if(state.quizSyncError||state.quizPendingActions.length)throw Error('Selesaikan sinkronisasi jawaban sesi sebelumnya dahulu');
 const range=document.querySelector(`.quiz-range-select[data-quiz-id="${CSS.escape(setId)}"]`)?.value||'all';
 const [offset,count]=range==='all'?[null,null]:range.split(':').map(Number);
 const rangeArgs=range==='all'?{}:{questionOffset:offset,questionLimit:count};
 state.quizBusy=true;try{const attempt=await quizCall('start',{quizId:setId,operationId:uuid(),shuffleQuestions:false,shuffleOptions:true,...rangeArgs});state.quizAttempt=attempt;state.quizIndex=0;await quizUpdateSnapshot();state.quizBusy=false;navigate('quiz-player');await persist();}finally{state.quizBusy=false;}}
async function quizAnswer(selected,flagOnly=false,confidenceOnly=null,index=state.quizIndex){const a=state.quizAttempt;if(!a||state.quizBusy||a.status!=='in_progress')return;const q=a.questions[index];if(!q)return;if(q.requiresImage&&(!q.imageAssetId||!mediaSrc(q.imageAssetId)||state.quizBrokenImages.has(q.imageAssetId)))return;const old=a.answers?.[q.id]||{};const next=flagOnly||confidenceOnly!==null?old.selectedOptionId??null:selected;const payload={attemptId:a.attemptId,questionId:q.id,selectedOptionId:next,flagged:flagOnly?!old.flagged:!!old.flagged,confidence:confidenceOnly??old.confidence??null};a.answers??={};a.answers[q.id]={...old,...payload};state.quizIndex=index;state.quizPendingActions.push(payload);quizRefreshVisible();if(await persistQuizProgress()&&!state.quizSyncError)void quizFlushPending();}
function confirmQuizReset(){
 const attempt = state.quizAttempt;
 if(!attempt || state.quizBusy) return;
 state.modal = {kind:'quiz-reset'};
 modalRoot.innerHTML = `<div class="preview-modal" role="dialog" aria-modal="true" aria-labelledby="resetTitle"><div class="modal-panel folder-dialog">
  <h2 id="resetTitle">Reset progres sesi ini?</h2><p>Jawaban, tanda ragu, dan soal yang ditandai akan dikosongkan. Kamu akan kembali ke soal pertama. Isi quiz dan hasil sesi sebelumnya tetap tersimpan.</p>
  <div class="modal-footer"><button class="button ghost" id="cancelReset">Batal</button><button class="button danger" id="confirmReset">Ya, reset progres</button></div></div></div>`;
 $('#cancelReset').focus();
 $('#cancelReset').onclick = closeModal;
 $('#confirmReset').onclick = async () => {
  if(state.quizBusy || state.quizAttempt !== attempt) return;
  state.quizBusy = true;
  $('#confirmReset').disabled = true;
  $('#cancelReset').disabled = true;
  try {
   await quizFlushPending();
   if(state.quizSyncError||state.quizPendingActions.length) throw Error('Simpan jawaban sebelum mereset sesi.');
   const result = await quizCall('reset',{attemptId:attempt.attemptId,expectedRevision:attempt.revision});
   if(result?.revision !== attempt.revision+1) throw Error('Konfirmasi reset belum diterima. Coba lagi.');
   attempt.revision = result.revision;
   attempt.answers = {};
   state.quizSyncError = null;
   state.quizIndex = 0;
   await persist();
   closeModal();
   render();
   quizScrollTo(0);
   toast('Progres sesi sudah direset.');
  } catch(error) { closeModal(); toast(error.message); }
  finally { state.quizBusy = false; quizRefreshVisible(); }
 };
}
async function loadQuizAnalysis(id,page){
 try{
  const result=await quizCall('analysis',{attemptId:id,offset:page*20,limit:20});
  if(state.quizResult?.summary.attemptId!==id||state.quizResultPage!==page)return;
  state.quizResult=result;
 }catch{
  if(state.quizResult?.summary.attemptId!==id||state.quizResultPage!==page)return;
  state.quizResult={...state.quizResult,items:[],loadError:true};
 }
 if(state.route==='quiz-result')render();
}
async function quizSubmit(){const a=state.quizAttempt;if(!a||state.quizBusy)return;await quizFlushPending();if(state.quizAttempt!==a)return;if(state.quizSyncError||state.quizPendingActions.length)throw Error('Ada jawaban belum berhasil tersimpan. Ulangi simpan sebelum mengirim ujian.');const blank=a.questions.filter(q=>!a.answers?.[q.id]?.selectedOptionId).length;if(blank&&!window.confirm(`${blank} soal belum dijawab. Kirim tetap?`))return;state.quizBusy=true;try{
 const submit=()=>quizCall('submit',{attemptId:a.attemptId,expectedRevision:a.revision});
 let receipt;
 try{receipt=await submit();}catch(error){
  if(!/network|fetch|connection|disconnect|timeout|HTTP 5/i.test(error.message))throw error;
  receipt=await submit();
 }
 const summary=receipt.summary;
 state.quizResult={summary,totalItems:summary.total,items:[],offset:0};
 state.quizResultPage=0;state.quizAttempt=null;
 state.quizAttempts=[summary,...state.quizAttempts.filter(row=>row.attemptId!==summary.attemptId)];
 navigate('quiz-result');await persist();
 await loadQuizAnalysis(a.attemptId,0);
}finally{state.quizBusy=false;}}
async function quizDiscuss(attemptId){const message=`Bahas kesalahan quiz Noodl dari attemptId ${attemptId}. Gunakan tool get_quiz_attempt_analysis dengan onlyMistakes=true, baca semua halaman memakai offset/limit selama hasMore=true; jelaskan kenapa pilihan saya salah, mekanisme alasan jawaban terbaik, dan cara membedakan opsi. Kutip sumber yang benar-benar tersedia, jangan menebak riwayat atau mengarang diagnosis. Prioritaskan kesalahan dengan confidence tinggi. Jangan mengubah atau menghapus riwayat pengerjaan.`;if(window.openai?.sendFollowUpMessage){await window.openai.sendFollowUpMessage({prompt:message});return;}try{await navigator.clipboard.writeText(message);toast('Prompt diskusi disalin. Tempel di ChatGPT yang terhubung ke Noodl.');}catch{window.prompt('Salin permintaan ini ke ChatGPT:',message);}}
async function createQuizWithChatGPT(){const f=state.quizFolders.find(x=>x.id===state.quizFolderId);const message=`Buat batch quiz multiple choice di Noodl, bukan flashcard. Tanyakan topik, tingkat kesulitan, jumlah soal, dan materi sumber bila belum tersedia. Gunakan satu jawaban terbaik dengan opsi pengecoh yang masuk akal, penjelasan alasan dan sumber asli bila ada. Sertakan clue singkat tanpa menyebut jawabannya. Simpan 1-100 soal pertama dengan MCP create_quiz_set. Jika jumlah lebih besar, lanjutkan dengan append_quiz_questions per 25-50 soal sampai maksimal 1000; terus gunakan revision terbaru dan operationId baru setiap batch. Jangan mengganti seluruh bank soal saat menambahkan. Cantumkan correctOptionId dan explanation untuk setiap soal; jangan mengarang rujukan.${f?` Simpan ke folder Quiz ${f.name} dengan folderId ${f.id}.`:''} Tampilkan paket setelah pembuatan. Setelah saya selesai, gunakan get_quiz_attempt_analysis untuk membahas jawaban salah.`;if(window.openai?.sendFollowUpMessage){await window.openai.sendFollowUpMessage({prompt:message});return;}try{await navigator.clipboard.writeText(message);toast('Instruksi membuat Quiz disalin untuk ChatGPT.');}catch{window.prompt('Salin permintaan ini ke ChatGPT:',message);}}
function quizFolderForm(action,id){const folder=state.quizFolders.find(x=>x.id===id),quiz=state.quizzes.find(x=>x.id===id),isSet=action==='set-move';const heading={create:'Folder Quiz baru',rename:'Ubah nama folder Quiz',move:'Pindahkan folder Quiz',delete:'Hapus folder Quiz saja','set-move':'Pindahkan paket soal'}[action];if(!heading)return;const options=`<option value="">⌂ Root Quiz</option>`+state.quizFolders.filter(f=>!(!isSet&&folder&&(f.id===folder.id||quizFolderPath(f.id).some(p=>p.id===folder.id)))).map(f=>`<option value="${safe(f.id)}" ${(isSet?quiz?.folderId:action==='create'?state.quizFolderId:folder?.parentId)===f.id?'selected':''}>${'　'.repeat(quizFolderPath(f.id).length-1)}${safe(f.name)}</option>`).join('');const isName=action==='create'||action==='rename';const body=action==='delete'?`<div class="notice">Hanya folder <b>${safe(folder.name)}</b> yang dihapus. Quiz dan subfolder dipindah ke induknya. Seluruh riwayat ujian tetap ada.</div>`:`${isName?`<label class="folder-label" for="quizFolderName">Nama folder</label><input class="search folder-input" id="quizFolderName" name="name" required maxlength="72" value="${safe(folder?.name||'')}" placeholder="Contoh: Blok Gastro"/>`:''}${action!=='rename'?`<label class="folder-label" for="quizFolderParent">Lokasi</label><select class="search folder-input" id="quizFolderParent" name="parentId">${options}</select>`:''}`;
 state.modal={kind:'quiz-folder-form'};modalRoot.innerHTML=`<div class="preview-modal" role="dialog" aria-modal="true" aria-label="${safe(heading)}"><div class="modal-panel folder-dialog"><h2>${safe(heading)}</h2><form id="quizFolderForm">${body}<div class="modal-footer"><button class="button ghost" id="quizFolderCancel" type="button">Batal</button><button class="button ${action==='delete'?'danger':'primary'}" type="submit">${action==='delete'?'Hapus folder':'Simpan'}</button></div></form></div></div>`;
 $('#quizFolderCancel').onclick=closeModal;$('#quizFolderForm').onsubmit=async e=>{e.preventDefault();const button=e.target.querySelector('[type=submit]');button.disabled=true;const values=new FormData(e.target);try{let args,name;if(isName){name=String(values.get('name')||'').trim();if(!name||name.length>72||/[/\\\u0000-\u001f]/.test(name))throw Error('Nama folder tidak valid');}if(action==='create')args={name,parentId:values.get('parentId')||null};else if(action==='rename')args={folderId:id,expectedRevision:folder.revision,name};else if(action==='move')args={folderId:id,expectedRevision:folder.revision,parentId:values.get('parentId')||null};else if(action==='delete')args={folderId:id,expectedRevision:folder.revision};else args={quizId:id,expectedRevision:quiz.revision,folderId:values.get('parentId')||null};await quizCall(({create:'createFolder',rename:'renameFolder',move:'moveFolder',delete:'deleteFolder','set-move':'moveSet'})[action],args);if(action==='delete'&&state.quizFolderId===id)state.quizFolderId=folder.parentId;await quizUpdateSnapshot();closeModal();render();toast('Folder Quiz diperbarui.');}catch(err){button.disabled=false;toast('Gagal: '+err.message);}};$('#quizFolderName')?.focus();}
async function handleQuizAction(node){const action=node.dataset.quizAction,id=node.dataset.id,index=Number(node.dataset.index);if(['folder-create','folder-rename','folder-move','folder-delete','set-move'].includes(action)){quizFolderForm(action.replace('folder-',''),id);return;}
 if(action==='folder-open'){state.quizFolderId=id||null;state.quizSearch='';render();return;}
 if(action==='more-history'){const older=await quizCall('historyPage',{offset:state.quizAttempts.length,limit:30});if(!older.attempts?.length)state.quizHistoryExhausted=true;else{const known=new Set(state.quizAttempts.map(x=>x.attemptId));state.quizAttempts.push(...older.attempts.filter(x=>!known.has(x.attemptId)));}render();return;}if(action==='library'){navigate('quiz');return;}if(action==='history'){await quizUpdateSnapshot();navigate('quiz-history');return;}if(action==='create-chat'){await createQuizWithChatGPT();return;}
 if(action==='share'){await shareQuiz(id);return;}
 if(action==='start'){await quizStart(id);return;}if(action==='resume'||action==='view-attempt'){await quizOpenAttempt(id);return;}
 if(['result-prev','result-next','result-retry'].includes(action)){
 const count=state.quizResult?.totalItems??state.quizResult?.items?.length??0,limit=Math.max(0,Math.ceil(count/20)-1);
 state.quizResultPage=Math.max(0,Math.min(limit,(state.quizResultPage||0)+(action==='result-next'?1:action==='result-prev'?-1:0)));
 await loadQuizAnalysis(state.quizResult.summary.attemptId,state.quizResultPage);window.scrollTo?.({top:0,behavior:'instant'});return;
 }
 if(action==='reset'){confirmQuizReset();return;}
 if(action==='prev'){quizStep(-1);return;}if(action==='next'){quizStep(1);return;}if(action==='jump'){quizJump(index);return;}if(action==='next-unanswered'){quizNextUnanswered();return;}if(action==='retry-save'){await retryQuizSave();return;}
 if(action==='leave'){navigate('quiz');await persist();return;}if(action==='answer'){await quizAnswer(node.dataset.option,false,null,index);return;}if(action==='flag'){await quizAnswer(null,true,null,index);return;}if(action==='confidence'){await quizAnswer(null,false,Number(node.dataset.value),index);return;}if(action==='submit'){await quizSubmit();return;}if(action==='discuss'){await quizDiscuss(id);return;}}

document.addEventListener('change',e=>{if(e.target.id==='quizBatchSize'){const count=Number(e.target.value);if(![10,20,50].includes(count))return;state.quizPageSize=count;render();void persist();}});
document.addEventListener('click',e=>{
 const nav=e.target.closest('[data-nav]');if(nav){e.preventDefault();navigate(nav.dataset.nav);return;}
 if(e.target.closest('[data-app-back]')){backInApp();return;}
 if(e.target.closest('#endPrevious')){previousCard();return;}
 const vmExpand=e.target.closest('[data-vm-expand]');if(vmExpand){e.preventDefault();e.stopPropagation();void handleVisualMapAction({dataset:{vm:'expand',id:vmExpand.dataset.vmExpand}}).catch(err=>toast(err.message));return;}
 const vm=e.target.closest('[data-vm]');if(vm){void handleVisualMapAction(vm).catch(err=>toast(err.message));return;}
 const qAction=e.target.closest('[data-quiz-action]');if(qAction){void handleQuizAction(qAction).catch(err=>{state.quizBusy=false;toast(err.message||'Quiz gagal');render();});return;}
 const share=e.target.closest('[data-share-deck]');if(share){void shareDeck(share.dataset.shareDeck);return;}
 const revoke=e.target.closest('[data-revoke-share]');if(revoke){const id=revoke.dataset.revokeShare;const deckId=state.modal?.deckId;void shareCloud('revoke',{shareId:id}).then(()=>{const link=$('#shareNewLink');if(link)link.innerHTML='<p class="note">Tautan lama telah dicabut dan tidak bisa digunakan lagi.</p>';toast('Tautan sudah dicabut.');return loadSharesForModal(deckId)}).catch(err=>toast('Gagal mencabut: '+err.message));return;}
 const folderOpen=e.target.closest('[data-open-folder]');if(folderOpen){state.activeFolderId=folderOpen.dataset.openFolder||null;state.search='';if(state.route!=='library')navigate('library');else render();return;}
 const folderAction=e.target.closest('[data-folder-action]');if(folderAction){folderForm(folderAction.dataset.folderAction,folderAction.dataset.folderId);return;}
 const moveDeckButton=e.target.closest('[data-move-deck]');if(moveDeckButton){folderForm('move-deck',moveDeckButton.dataset.moveDeck);return;}
 const deck=e.target.closest('[data-open-deck],[data-start-deck]');if(deck){startDeck(deck.dataset.openDeck||deck.dataset.startDeck);return;}
 const procedureMode=e.target.closest('[data-procedure-view]');if(procedureMode&&state.session?.procedure){const mode=procedureMode.dataset.procedureView;if(!['technique','sequence'].includes(mode)||state.session.processing)return;state.session.procedureView=mode;initCard();renderPlayer();return;}
 if(e.target.closest('[data-chat]')){void createWithChatGPT();return;}
 const loadEmbed=e.target.closest('[data-load-embed]');if(loadEmbed){
  const src=loadEmbed.dataset.loadEmbed;
  try{const u=new URL(src);if(u.protocol!=='https:'||!['www.youtube-nocookie.com','player.vimeo.com'].includes(u.hostname))throw Error('Invalid embed host');
   const iframe=document.createElement('iframe');iframe.src=u.href;iframe.title='Video materi flashcard';iframe.referrerPolicy='no-referrer';iframe.loading='lazy';iframe.allow='autoplay; encrypted-media; picture-in-picture';iframe.setAttribute('allowfullscreen','');iframe.setAttribute('sandbox','allow-scripts allow-same-origin allow-presentation');iframe.style.cssText='display:block;width:100%;aspect-ratio:16/9;border:0;border-radius:12px;margin-top:10px;';
   loadEmbed.parentElement.append(iframe);loadEmbed.remove();
  }catch{toast('Video eksternal tidak dapat dimuat dengan aman.');}return;
 }
 const rating=e.target.closest('[data-rating]');if(rating){void rate(Number(rating.dataset.rating));return;}
 const prev=e.target.closest('[data-preview]');if(prev){void previewMedia(prev.dataset.preview);return;}
 const attach=e.target.closest('[data-attach-image]');if(attach){pickTargetCard(attach.dataset.attachImage);return;}
 const visual=e.target.closest('[data-review-binding]');if(visual){void previewCardBinding(visual.dataset.reviewBinding);return;}
 const approved=e.target.closest('[data-attach-binding]');if(approved){void attachApprovedBinding(approved.dataset.attachBinding);return;}
 const zoom=e.target.closest('[data-zoom]');if(zoom){const id=zoom.dataset.zoom;if(state.media.some(m=>m.id===id))void previewMedia(id,zoom.getAttribute('alt')||'Gambar materi');return;}
 if(e.target.closest('#uploadMedia')){void uploadMedia();return;}
 if(e.target.closest('#refreshData')){void refresh();return;}
 if(e.target.closest('#exportLocal')){exportLocal();return;}
});
document.addEventListener('input',e=>{if(e.target.id==='vmSearch'){state.visualMapSearch=e.target.value;const start=e.target.selectionStart;render();const input=$('#vmSearch');if(input){input.focus();input.setSelectionRange(start,start)}return;}if(e.target.id==='quizSearch'){state.quizSearch=e.target.value;const node=$('#quizListing');if(node)node.innerHTML=renderQuizListing();return;}if(e.target.id==='deckSearch'){state.search=e.target.value;const area=$('#libraryContents');if(area)area.innerHTML=renderLibraryContents();}});
document.addEventListener('change',e=>{if(e.target.matches('[data-setting]')){state.settings[e.target.dataset.setting]=e.target.checked;applySettings();void persist();}});
$('#headerChat').addEventListener('click',()=>void (state.route.startsWith('visual-map')?createVisualMapWithChatGPT():state.route.startsWith('quiz')?createQuizWithChatGPT():createWithChatGPT()));
$('#headerRefresh').addEventListener('click',()=>void refresh());
$('#headerBack').addEventListener('click',backInApp);
window.addEventListener('popstate',()=>{if(state.initialized)navigate(location.hash.slice(1)||'home',{historyMode:'none'});});
window.addEventListener('hashchange',()=>{if(state.initialized&&state.route!==location.hash.slice(1))navigate(location.hash.slice(1)||'home',{historyMode:'none'});});
window.addEventListener('online',()=>{void flushQueue();for(const j of canvasJournals.values())void j.retry();});
document.addEventListener('visibilitychange',()=>{const s=state.session;if(!s||!s.clock||s.flipped||!playerTimerEnabled(s))return;if(document.hidden||state.modal)s.clock.pause(clockMs());else s.clock.resume(clockMs());});
window.addEventListener('keydown',e=>{
 if(quizSaveDialog?.open)return;
 if(state.modal){if(e.key==='Escape')closeModal();return;}
 if(state.route==='quiz-player'&&(e.key==='ArrowLeft'||e.key==='ArrowRight')){e.preventDefault();quizStep(e.key==='ArrowLeft'?-1:1);return;}
 if(state.route!=='player')return;
 if(e.target.closest('input,textarea,select,[contenteditable="true"],a,button,[role="dialog"]')||e.altKey||e.metaKey||e.ctrlKey||e.shiftKey||e.repeat)return;
 if(e.key==='Escape'){e.preventDefault();backInApp();return;}
 if(e.key===' '||e.key==='Enter'){e.preventDefault();flip();return;}
 if(e.key.toLowerCase()==='z'){e.preventDefault();void undo();return;}
 if(e.key.toLowerCase()==='p'){e.preventDefault();previousCard();return;}
 if(e.key==='ArrowLeft'||e.key==='ArrowRight'){e.preventDefault();if(state.session?.flipped&&hasDeepPages(playerCard()))moveDeepPage(e.key==='ArrowLeft'?-1:1);else void rate(e.key==='ArrowLeft'?0:3);return;}
 if(state.session?.flipped&&/^[1-4]$/.test(e.key)){e.preventDefault();void rate(Number(e.key)-1);}
});
$('#quizSaveDismiss')?.addEventListener('click',dismissQuizSaveDialog);
quizSaveDialog?.addEventListener('cancel',e=>{e.preventDefault();dismissQuizSaveDialog();});
quizSaveRetry?.addEventListener('click',()=>void retryQuizSave());
try{if(location.protocol==='https:'&&window.top===window&&'serviceWorker' in navigator)navigator.serviceWorker.register('/sw.js').catch(()=>{});}catch{}
void initialize();
