// Public read-only viewer: one card at a time. Never execute imported HTML, scripts, or embeds.
const $=s=>document.querySelector(s);
const token=location.pathname.match(/^\/s\/([0-9a-f]{64})\/?$/i)?.[1];
let lastRevision=null,currentIndex=0,revealed=false,cachedDeck=null;
function el(tag,cls='',text=''){const node=document.createElement(tag);if(cls)node.className=cls;if(text!==undefined)node.textContent=String(text);return node;}
function appendBlocks(target,blocks){for(const b of blocks||[]){
 if(b.type==='text'||b.type==='math')target.append(el('p','block',b.type==='math'?b.latex:b.text));
 else if(b.type==='image'&&/^[0-9a-f-]{36}$/i.test(b.assetId||'')){
  const fig=el('figure'),img=el('img');img.alt=b.alt||'Gambar materi';img.loading='lazy';img.src=`/s/${token}/media/${encodeURIComponent(b.assetId)}`;
  const cap=el('figcaption','',b.alt||'Gambar sumber');fig.append(img,cap);target.append(fig);
 }
}}
function render(){const deck=cachedDeck;if(!deck)return;
 $('#deckTitle').textContent=deck.title;$('#deckDescription').textContent=deck.description||`${deck.cards.length} kartu · dibagikan sebagai materi belajar`;
 const root=$('#deckContents');root.replaceChildren();if(!deck.cards.length){root.append(el('p','','Belum ada kartu dalam deck ini.'));return;}
 currentIndex=Math.max(0,Math.min(currentIndex,deck.cards.length-1));const card=deck.cards[currentIndex];
 const container=el('article','card'+(revealed?' revealed':'')),header=el('h2','',`Kartu ${currentIndex+1} dari ${deck.cards.length}`),front=el('div','side'),back=el('div','side answer'),button=el('button','reveal',revealed?'Sembunyikan jawaban':'Tampilkan jawaban');
 front.append(el('h3','','Pertanyaan'));appendBlocks(front,card.front);
 back.append(el('h3','','Jawaban'));appendBlocks(back,card.back);
 (card.backPages||[]).forEach(p=>{const section=el('div','deep-section');section.append(el('h4','',p.title||'Halaman tambahan'));appendBlocks(section,p.blocks);back.append(section)});
 (card.explanation?.sections||[]).forEach(p=>{const section=el('div','deep-section');section.append(el('h4','',p.heading||'Pembahasan'));appendBlocks(section,p.blocks);back.append(section)});
 button.addEventListener('click',()=>{revealed=!revealed;container.classList.toggle('revealed',revealed);button.textContent=revealed?'Sembunyikan jawaban':'Tampilkan jawaban';});
 container.append(header,front,back,button);root.append(container);
 const pager=el('nav','pager');pager.setAttribute('aria-label','Navigasi flashcard bersama');
 const previous=el('button','','← Kartu sebelumnya'),next=el('button','','Kartu berikutnya →');previous.disabled=currentIndex===0;next.disabled=currentIndex>=deck.cards.length-1;
 previous.addEventListener('click',()=>{currentIndex--;revealed=false;render();});next.addEventListener('click',()=>{currentIndex++;revealed=false;render();});
 pager.append(previous,el('span','',`${currentIndex+1} / ${deck.cards.length}`),next);root.append(pager);
}
async function refresh(){if(!token){$('#status').textContent='Tautan tidak valid.';return;}
 $('#refreshShared').disabled=true;try{const response=await fetch(`/s/${token}/deck`,{cache:'no-store',credentials:'omit'});if(!response.ok)throw Error('Tautan dibatalkan, kedaluwarsa, atau deck tidak tersedia.');
 const data=await response.json();if(lastRevision!==data.deck.revision){const currentId=cachedDeck?.cards[currentIndex]?.id;cachedDeck=data.deck;const same=cachedDeck.cards.findIndex(c=>c.id===currentId);if(same>=0)currentIndex=same;else currentIndex=0;revealed=false;render();lastRevision=data.deck.revision;}
 $('#status').classList.remove('error');$('#status').textContent=`${data.deck.cards.length} kartu · revisi ${data.deck.revision} · terakhir diperbarui ${new Date(data.deck.updatedAt).toLocaleString('id-ID')}`;
 }catch(e){$('#status').textContent=e.message;$('#status').classList.add('error');$('#deckContents').replaceChildren();}finally{$('#refreshShared').disabled=false;}}
$('#refreshShared').addEventListener('click',refresh);void refresh();
