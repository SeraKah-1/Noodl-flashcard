export function overlaps(a,b,g=40){return a.x<b.x+b.width+g&&a.x+a.width+g>b.x&&a.y<b.y+b.height+g&&a.y+a.height+g>b.y;}
export function place(b,others,p={mode:'auto'}){
 b={...b};if(p.mode==='absolute')return b;
 const a=others.find(v=>v.id===p.anchorId);
 if(['right_of','below','inside_group'].includes(p.mode)&&!a)throw Error('Missing placement anchor');
 if(p.mode==='inside_group'){if(a.type!=='group')throw Error('Expected group');b.groupId=a.id;b.x=a.x+40;b.y=a.y+64;}
 else if(p.mode==='right_of'){b.x=a.x+a.width+40;b.y=a.y;}
 else if(p.mode==='below'){b.x=a.x;b.y=a.y+a.height+40;}
 else if(p.mode==='auto'){b.x=0;b.y=0;}else throw Error('Unknown placement');
 const fixed=others.filter(v=>v.id!==b.id&&v.id!==b.groupId&&v.groupId!==b.id);
 for(let i=0;i<=fixed.length;i++){const hits=fixed.filter(v=>overlaps(v,b));if(!hits.length)return b;b.y=Math.max(...hits.map(v=>v.y+v.height+40));}throw Error('No free placement');
}
export function move(blocks,id,x,y){const b=blocks.find(v=>v.id===id);if(!b||b.locked)throw Error('Missing or locked block');const selected=blocks.filter(v=>v.id===id||b.type==='group'&&v.groupId===id);if(selected.some(v=>v.locked))throw Error('Group has locked children');return blocks.map(v=>selected.includes(v)?{...v,x:v.x+x-b.x,y:v.y+y-b.y}:v);}
export function bounds(bs){if(!bs.length)return {x:0,y:0,width:600,height:400};const x=Math.min(...bs.map(b=>b.x)),y=Math.min(...bs.map(b=>b.y));return {x,y,width:Math.max(...bs.map(b=>b.x+b.width))-x,height:Math.max(...bs.map(b=>b.y+b.height))-y};}
