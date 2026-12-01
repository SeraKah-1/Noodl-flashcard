export function createJournal({read,write,send,notify=()=>{},onAck=()=>{}}){
 let state={items:[]},running=false,hydrated=false,tail=Promise.resolve(),blocked=false;
 const persist=()=>write(structuredClone(state));
 const serial=fn=>{const p=tail.then(fn,fn);tail=p.catch(()=>{});return p;};
 async function init(){if(hydrated)return state;return serial(async()=>{if(!hydrated){state=(await read())||{items:[]};hydrated=true;}return state;});}
 async function enqueue(payload,optimistic){await init();await serial(async()=>{state.items.push({payload,optimistic});try{await persist();}catch(e){state.items.pop();throw e;}});void flush();return true;}
 async function flush(){await init();if(running||blocked)return;running=true;try{while(state.items.length){const item=state.items[0];let result;try{result=await send(item.payload);}catch(e){blocked=true;notify('Belum tersinkron: '+e.message);return;}try{await serial(async()=>{const previous=state.lastAck;state.items.shift();state.lastAck={...item.optimistic,revision:result.revision};try{await persist();}catch(e){state.items.unshift(item);state.lastAck=previous;throw e;}});}catch(e){blocked=true;notify('Gagal menyimpan status antrean: '+e.message);return;}onAck(result,item);}}finally{running=false;}}
 return {init,enqueue,flush,retry:()=>{blocked=false;return flush();},pending:()=>state.items.slice(),lastAck:()=>state.lastAck,discard:async()=>{await init();if(running)throw Error('Sinkronisasi sedang berlangsung');await serial(async()=>{const previous=state;state={items:[],lastAck:previous.lastAck};try{await persist();}catch(e){state=previous;throw e;}blocked=false;});}};
}
