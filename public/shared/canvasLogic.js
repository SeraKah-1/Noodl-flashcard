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
export function move(blocks,id,x,y){const b=blocks.find(v=>v.id===id);if(!b||b.locked)throw Error('Missing or locked block');const selected=new Set(blocks.filter(v=>v.id===id||b.type==='group'&&v.groupId===id).map(v=>v.id));if(blocks.some(v=>selected.has(v.id)&&v.locked))throw Error('Group has locked children');return blocks.map(v=>selected.has(v.id)?{...v,x:v.x+x-b.x,y:v.y+y-b.y}:v);}
export function expandGroups(bs){return bs.map(g=>{if(g.type!=='group'||g.locked)return g;const kids=bs.filter(b=>b.groupId===g.id);if(!kids.length)return g;const box=bounds(kids),x=Math.min(g.x,box.x-GAP),y=Math.min(g.y,box.y-64);return {...g,x,y,width:Math.max(g.x+g.width,box.x+box.width+GAP)-x,height:Math.max(g.y+g.height,box.y+box.height+GAP)-y};});}
export function inspectBlocks(bs){const hits=[];const sorted=bs.slice().sort((a,b)=>a.x-b.x);for(let i=0;i<sorted.length;i++){const a=sorted[i];for(let j=i+1;j<sorted.length&&sorted[j].x<a.x+a.width;j++){const b=sorted[j];if(a.groupId===b.id||b.groupId===a.id)continue;if(overlaps(a,b,0))hits.push([a.id,b.id]);if(hits.length===200)return {overlaps:hits,truncated:true};}}return {overlaps:hits,truncated:false};}
export function edgeEndpoints(a,b){const ax=a.x+a.width/2,ay=a.y+a.height/2,bx=b.x+b.width/2,by=b.y+b.height/2,dx=bx-ax,dy=by-ay;if(!dx&&!dy)return [ax,ay,bx,by];const ra=1/Math.max(Math.abs(dx)/(a.width/2),Math.abs(dy)/(a.height/2)),rb=1/Math.max(Math.abs(dx)/(b.width/2),Math.abs(dy)/(b.height/2));return [ax+dx*ra,ay+dy*ra,bx-dx*rb,by-dy*rb];}
