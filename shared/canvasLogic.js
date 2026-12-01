import {isSticky} from './stickyLogic.js';
export const GAP=40;
export function overlaps(a,b,g=GAP){return a.x<b.x+b.width+g&&a.x+a.width+g>b.x&&a.y<b.y+b.height+g&&a.y+a.height+g>b.y;}
export function bounds(bs){if(!bs.length)return {x:0,y:0,width:600,height:400};let x=Infinity,y=Infinity,r=-Infinity,d=-Infinity;for(const b of bs){x=Math.min(x,b.x);y=Math.min(y,b.y);r=Math.max(r,b.x+b.width);d=Math.max(d,b.y+b.height);}return {x,y,width:r-x,height:d-y};}
export function place(b,others,p={mode:'auto'}){
 b={...b};if(p.mode==='absolute')return b;
 const a=others.find(v=>v.id===p.anchorId);
 if(['right_of','below','inside_group'].includes(p.mode)&&!a)throw Error('Missing placement anchor');
 if(p.mode==='inside_group'){if(a.type!=='group')throw Error('Expected group');b.groupId=a.id;b.x=a.x+GAP;b.y=a.y+64;}
 else if(p.mode==='right_of'){b.x=a.x+a.width+GAP;b.y=a.y;}
 else if(p.mode==='below'){b.x=a.x;b.y=a.y+a.height+GAP;}
 else if(p.mode==='auto'){b.x=0;b.y=0;}else throw Error('Unknown placement');
 const fixed=others.filter(v=>v.id!==b.id&&v.id!==b.groupId&&v.groupId!==b.id);
 // Candidate corners are finite; choose the closest compact placement, not an endless vertical strip.
 const origin={x:b.x,y:b.y},pts=[origin];
 for(const v of fixed){pts.push({x:v.x+v.width+GAP,y:v.y},{x:v.x,y:v.y+v.height+GAP},{x:origin.x,y:v.y+v.height+GAP},{x:v.x+v.width+GAP,y:origin.y});}
 const extent=bounds(fixed);const score=q=>{const w=Math.max(extent.x+extent.width,q.x+b.width)-Math.min(extent.x,q.x),h=Math.max(extent.y+extent.height,q.y+b.height)-Math.min(extent.y,q.y);return Math.max(w,h)+.25*(w+h)+.2*(Math.abs(q.x-origin.x)+Math.abs(q.y-origin.y));};
 if(!fixed.some(v=>overlaps(v,b)))return b;
 const candidates=pts.filter(q=>p.mode==='auto'||q.x>=origin.x&&q.y>=origin.y).sort((a,b)=>score(a)-score(b)||a.y-b.y||a.x-b.x);
 for(const q of candidates){const n={...b,...q};if(!fixed.some(v=>overlaps(v,n)))return n;}throw Error('No free placement');
}
export function anchoredTo(b,id){return isSticky(b)&&b.anchor?.blockId===id;}
export function move(blocks,id,x,y){const b=blocks.find(v=>v.id===id);if(!b||b.locked)throw Error('Missing or locked block');const selected=new Set(blocks.filter(v=>v.id===id||b.type==='group'&&v.groupId===id).map(v=>v.id));for(const v of blocks)if(isSticky(v)&&selected.has(v.anchor?.blockId))selected.add(v.id);if(blocks.some(v=>selected.has(v.id)&&v.locked))throw Error('Group or attached note is locked');return blocks.map(v=>selected.has(v.id)?{...v,x:v.x+x-b.x,y:v.y+y-b.y}:v);}
export function placeIncoming(b,others,p){if(isSticky(b)&&b.anchor){const a=others.find(v=>v.id===b.anchor.blockId&&v.type==='mermaid');if(!a)throw Error('Sticky anchor must reference an existing Mermaid block');b={...b,groupId:a.groupId??null};return place(b,others,p?.mode==='absolute'?p:{mode:'right_of',anchorId:a.id});}return place(b,others,p);}
export function changeBlock(blocks,id,fields){const old=blocks.find(b=>b.id===id);if(!old)throw Error('Block not found');let out=blocks,b={...old,...fields};if(old.type==='mermaid'&&(b.x!==old.x||b.y!==old.y))out=move(blocks,id,b.x,b.y);if(old.type==='mermaid'&&(b.width!==old.width||b.height!==old.height||b.groupId!==old.groupId)){out=out.map(n=>{if(!anchoredTo(n,id))return n;if(n.locked)throw Error('Attached note is locked');const original=blocks.find(v=>v.id===n.id);return {...n,x:n.x+(original.x>=old.x+old.width?b.width-old.width:0),y:n.y+(original.y>=old.y+old.height?b.height-old.height:0),groupId:b.groupId??null};});}
 if(isSticky(b)&&b.anchor?.blockId!==old.anchor?.blockId&&b.anchor)b=placeIncoming(b,out.filter(n=>n.id!==id),{mode:'auto'});
 if(isSticky(b)&&b.anchor){const a=out.find(n=>n.id===b.anchor.blockId&&n.type==='mermaid');if(!a)throw Error('Sticky anchor not found');b.groupId=a.groupId??null;}
 return out.map(n=>n.id===id?b:n);}
export function layoutBlocks(bs,ids){const chosen=ids?new Set(ids):null;const attached=b=>isSticky(b)&&!!b.anchor;const movable=bs.filter(b=>!b.locked&&b.type!=='group'&&!b.groupId&&!attached(b)&&(!chosen||chosen.has(b.id))&&!bs.some(n=>anchoredTo(n,b.id)&&n.locked));const moving=new Set(movable.map(b=>b.id));const fixed=bs.filter(b=>!moving.has(b.id)&&!(attached(b)&&moving.has(b.anchor.blockId)));for(const b of movable){const notes=bs.filter(n=>anchoredTo(n,b.id)),cluster=[b];for(const note of notes){cluster.push(cluster.some(n=>overlaps(n,note,0))?place(note,cluster,{mode:'right_of',anchorId:b.id}):note);}const box=bounds(cluster),pos=place({...box,id:b.id},fixed,{mode:'auto'}),dx=pos.x-box.x,dy=pos.y-box.y;fixed.push(...cluster.map(n=>({...n,x:n.x+dx,y:n.y+dy})));}return expandGroups(fixed);}
export function expandGroups(bs){return bs.map(g=>{if(g.type!=='group'||g.locked)return g;const kids=bs.filter(b=>b.groupId===g.id);if(!kids.length)return g;const box=bounds(kids),x=Math.min(g.x,box.x-GAP),y=Math.min(g.y,box.y-64);return {...g,x,y,width:Math.max(g.x+g.width,box.x+box.width+GAP)-x,height:Math.max(g.y+g.height,box.y+box.height+GAP)-y};});}
export function inspectBlocks(bs){const hits=[];const sorted=bs.slice().sort((a,b)=>a.x-b.x);for(let i=0;i<sorted.length;i++){const a=sorted[i];for(let j=i+1;j<sorted.length&&sorted[j].x<a.x+a.width;j++){const b=sorted[j];if(a.groupId===b.id||b.groupId===a.id)continue;if(overlaps(a,b,0))hits.push([a.id,b.id]);if(hits.length===200)return {overlaps:hits,truncated:true};}}return {overlaps:hits,truncated:false};}
export function edgeEndpoints(a,b){const ax=a.x+a.width/2,ay=a.y+a.height/2,bx=b.x+b.width/2,by=b.y+b.height/2,dx=bx-ax,dy=by-ay;if(!dx&&!dy)return [ax,ay,bx,by];const ra=1/Math.max(Math.abs(dx)/(a.width/2),Math.abs(dy)/(a.height/2)),rb=1/Math.max(Math.abs(dx)/(b.width/2),Math.abs(dy)/(b.height/2));return [ax+dx*ra,ay+dy*ra,bx-dx*rb,by-dy*rb];}
