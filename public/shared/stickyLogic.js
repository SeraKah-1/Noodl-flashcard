export const NOTE_KINDS={definition:'Definition',mechanism:'Why?',clinical:'Clinical',exception:'Exception',compare:'Compare',memory:'Memory',general:'Note'};
export const MODES=['overview','learn','deep'];
export const isSticky=b=>b?.type==='note'&&b.display==='sticky';
export function normalizeSticky(raw){
 if(!isSticky(raw))return {};
 const kind=raw.kind??'general';if(!Object.hasOwn(NOTE_KINDS,kind))throw Error('Invalid sticky category');
 if(raw.anchor!=null&&(typeof raw.anchor!=='object'||Array.isArray(raw.anchor)||Object.keys(raw.anchor).some(k=>k!=='blockId')||typeof raw.anchor.blockId!=='string'||!/^[a-zA-Z0-9][\w.-]{0,119}$/.test(raw.anchor.blockId)))throw Error('Sticky anchor requires a Mermaid blockId');
 const source=raw.layers??[{level:1,text:raw.text??'',imageAssetIds:[]}];
 if(!Array.isArray(source)||source.length<1||source.length>3)throw Error('Sticky requires 1–3 layers');
 const layers=source.map((l,i)=>{if(!l||l.level!==i+1||typeof l.text!=='string'||l.text.length>4000)throw Error('Sticky layers must be sequential 1–3; max 4000 characters each');const ids=l.imageAssetIds??[];if(!Array.isArray(ids)||ids.length>4||new Set(ids).size!==ids.length||ids.some(id=>typeof id!=='string'||!id.trim()||id.length>120))throw Error('Invalid layer image IDs (max 4 per layer)');if(!l.text.trim()&&!ids.length)throw Error('Empty sticky layer');return {level:i+1,text:l.text.trim(),imageAssetIds:[...ids]};});
 return {display:'sticky',kind,collapsed:raw.collapsed!==false,anchor:raw.anchor?{blockId:raw.anchor.blockId}:null,layers};
}
export function noteLayers(b){return isSticky(b)?b.layers||[]:[{level:1,text:b.text||'',imageAssetIds:[]}];}
export function disclosureDepth(b,mode,overrides={},zoom=1){if(!isSticky(b))return 1;const max=noteLayers(b).length,v=Object.hasOwn(overrides,b.id)?overrides[b.id]:null;return zoom<.16?0:Math.max(0,Math.min(max,Number.isInteger(v)?v:mode==='deep'?max:mode==='learn'?1:b.collapsed===false?1:0));}
export function searchNotes(blocks,query){const q=String(query||'').trim().toLocaleLowerCase();if(!q)return [];const hits=[];for(const b of blocks){if(b.type!=='note')continue;let match;for(const l of noteLayers(b)){const at=l.text.toLocaleLowerCase().indexOf(q);if(at>=0){match={level:l.level,snippet:l.text.slice(Math.max(0,at-35),at+q.length+65)};break;}}if(match||b.title.toLocaleLowerCase().includes(q)||String(b.source||'').toLocaleLowerCase().includes(q))hits.push({id:b.id,title:b.title,kind:b.kind||'general',level:match?.level||1,snippet:match?.snippet||b.title});}return hits;}
export function stickyMediaIds(b){return isSticky(b)?noteLayers(b).flatMap(l=>l.imageAssetIds||[]):[];}
export function readDisclosure(raw){const mode=MODES.includes(raw?.mode)?raw.mode:'overview',overrides=Object.create(null);if(raw?.overrides&&typeof raw.overrides==='object')for(const [k,v] of Object.entries(raw.overrides))if(/^[a-zA-Z0-9][\w.-]{0,119}$/.test(k)&&Number.isInteger(v)&&v>=0&&v<=3)overrides[k]=v;return {mode,overrides};}
