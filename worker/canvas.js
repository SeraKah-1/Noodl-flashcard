import {placeIncoming,move,expandGroups,bounds,inspectBlocks,changeBlock,layoutBlocks,isSection,SECTION_LAYOUTS,validateHierarchy,outlineBlocks,sectionLayout,setPositions,positions,setStructure} from '../shared/canvasLogic.js';
import {isSticky,normalizeSticky,stickyMediaIds,searchNotes} from '../shared/stickyLogic.js';
// v0.17 Canvas engine: native diagrams with per-block storage.
// Completely independent of flashcard review and the Batch Quiz engine.
const now=()=>new Date().toISOString(),uid=()=>crypto.randomUUID();
const LAYOUTS=['mindmap','flowchart','comparison'];
const REQUIRES=['none','optional','required_for_node'];

function fail(message,status=400){const e=new Error(message);e.status=status;throw e;}
function string(v,label,max=240,optional=false){if(optional&&(v===undefined||v===null))return '';if(typeof v!=='string'||(!optional&&!v.trim())||v.length>max)fail(`Invalid ${label}`);return v.trim();}
function nullableId(v,label='ID'){return v==null||v===''?null:string(v,label,120);}
function plain(v){return v!==null&&typeof v==='object'&&!Array.isArray(v);}
const one=(db,sql,...a)=>db.prepare(sql).bind(...a).first();
const many=async(db,sql,...a)=>(await db.prepare(sql).bind(...a).all()).results;

const fingerprint=async v=>{const bytes=new TextEncoder().encode(JSON.stringify(v));const hash=await crypto.subtle.digest('SHA-256',bytes);return [...new Uint8Array(hash)].map(x=>x.toString(16).padStart(2,'0')).join('');};
const clone=v=>JSON.parse(JSON.stringify(v));
function nameKey(name){return name.normalize('NFKC').toLocaleLowerCase('id');}
async function folder(env,owner,id){if(!id)return null;const row=await one(env.DB,'SELECT id,parent_id FROM canvas_folders WHERE owner_id=? AND id=? AND deleted_at IS NULL',owner,id);if(!row)fail('Canvas folder not found',404);return row;}
async function folderDepth(env,owner,parentId){let depth=0;const seen=new Set();while(parentId){if(seen.has(parentId)||++depth>6)fail('Invalid Canvas folder cycle or depth');seen.add(parentId);parentId=(await folder(env,owner,parentId)).parent_id;}return depth;}
export async function listCanvasFolders(env,owner){const rows=await many(env.DB,'SELECT id,name,parent_id,revision,updated_at FROM canvas_folders WHERE owner_id=? AND deleted_at IS NULL ORDER BY name_key LIMIT 1000',owner);return {folders:rows.map(r=>({id:r.id,name:r.name,parentId:r.parent_id,revision:r.revision,updatedAt:r.updated_at}))};}
export async function createCanvasFolder(env,owner,args={}){
 const operationId=string(args.operationId,'operationId',120);
 const name=string(args.name,'folder name',72).replace(/\s+/g,' '),parentId=nullableId(args.parentId,'parentId');
 if(name==='.'||name==='..'||/[/\\\u0000-\u001f\u007f]/.test(name))fail('Invalid folder name');
 const hash=await fingerprint({type:'canvas-create-folder',name,parentId});
 const previous=await receipt(env,owner,operationId,hash);if(previous)return previous;
 if(parentId&&(await folderDepth(env,owner,parentId))>=6)fail('Maximum six Canvas folder levels');
 const at=now(),id=uid(),result={folderId:id,name,parentId,revision:1};
 try{await env.DB.batch([opInsert(env.DB,owner,operationId,hash,result,at),env.DB.prepare('INSERT INTO canvas_folders(id,owner_id,parent_id,name,name_key,created_at,updated_at) VALUES(?,?,?,?,?,?,?)').bind(id,owner,parentId,name,nameKey(name),at,at)]);}
 catch(e){const duplicate=await receipt(env,owner,operationId,hash);if(duplicate)return duplicate;if(/UNIQUE/i.test(String(e)))fail('Canvas folder name already exists here',409);throw e;}
 return result;
}
function num(v,k,min,max,d){if(v===undefined)return d;if(!Number.isFinite(v)||v<min||v>max)fail('Invalid '+k);return v;}
function node(raw){
 if(!plain(raw))fail('Invalid block');const id=string(raw.id,'id',120),type=raw.type;
 if(!/^[a-zA-Z0-9][\w.-]{0,119}$/.test(id)||!['mermaid','note','image','group'].includes(type))fail('Invalid block ID or type');
 const code=string(raw.code,'code',24000,true);
 if(type==='mermaid'&&(!code||/^\s*---|%%\s*\{|<\s*\/?\s*(?:script|iframe|img|object|embed)\b|^\s*click\s/im.test(code)))fail('Unsafe or empty Mermaid source');
 const imageAssetId=nullableId(raw.imageAssetId);if(type==='image'?!imageAssetId:!!imageAssetId)fail('Use approved imageAssetId only in image blocks');
 if(raw.section===true&&type!=='group')fail('Section requires group type');if(raw.sectionLayout!=null&&!SECTION_LAYOUTS.includes(raw.sectionLayout))fail('Invalid section layout');let sticky={};if(raw.display!=null&&raw.display!=='sticky')fail('Invalid note display');if(raw.display==='sticky'&&type!=='note')fail('Sticky display requires a note');try{sticky=normalizeSticky(raw);}catch(e){fail(e.message);}return {id,type,title:string(raw.title,'title',160),code:type==='mermaid'?code:'',text:string(raw.text,'text',12000,true),source:string(raw.source,'source',500,true),imageAssetId,groupId:nullableId(raw.groupId),...(raw.section===true?{section:true,sectionLayout:raw.sectionLayout??'grid'}:{}),...(raw.sectionId!=null?{sectionId:nullableId(raw.sectionId)}:{}),...(raw.outlineOrder!=null?{outlineOrder:num(raw.outlineOrder,'outlineOrder',0,1e9,0)}:{}),x:num(raw.x,'x',-1e8,1e8,0),y:num(raw.y,'y',-1e8,1e8,0),width:num(raw.width,'width',160,10000,type==='group'?1000:isSticky(raw)?320:640),height:num(raw.height,'height',100,10000,type==='group'?800:isSticky(raw)?300:420),order:num(raw.order,'order',0,1e9,0),review:raw.review===undefined?!isSticky(raw):raw.review!==false,locked:raw.locked===true,...sticky};
}
function edge(v){if(!plain(v))fail('Invalid edge');return {from:string(v.from,'from',120),to:string(v.to,'to',120),label:string(v.label,'label',120,true)};}
export function validateCanvasContent(v){if(!plain(v)||!Array.isArray(v.blocks)||!Array.isArray(v.edges)||v.blocks.length>2000||v.edges.length>4000)fail('Invalid or oversized canvas');const blocks=v.blocks.map(node),edges=v.edges.map(edge),ids=new Map(blocks.map(b=>[b.id,b]));
 if(ids.size!==blocks.length)fail('Duplicate block ID');for(const b of blocks)if(b.groupId&&(b.type==='group'||ids.get(b.groupId)?.type!=='group'))fail('Invalid group membership');
 try{validateHierarchy(blocks);}catch(e){fail(e.message);}
 for(const b of blocks)if(isSticky(b)&&b.anchor){const a=ids.get(b.anchor.blockId);if(a?.type!=='mermaid'||b.groupId!==a.groupId||(b.sectionId??null)!==(a.sectionId??null))fail('Invalid sticky anchor or group');}
 const seen=new Set();for(const e of edges){const k=JSON.stringify(e);if(!ids.has(e.from)||!ids.has(e.to)||e.from===e.to||seen.has(k))fail('Invalid or duplicate edge');seen.add(k);}
 const result={layout:'canvas',blocks:expandGroups(blocks).map(node),edges};if(new TextEncoder().encode(JSON.stringify(result)).length>1800000)fail('Canvas storage limit reached');return result;}
async function verifyReferences(env,owner,id,doc){const ids=[...new Set(doc.blocks.flatMap(b=>[b.imageAssetId,...stickyMediaIds(b)]).filter(Boolean))];for(let i=0;i<ids.length;i+=50){const part=ids.slice(i,i+50),rows=await many(env.DB,"SELECT id FROM media WHERE owner_id=? AND status='approved' AND id IN ("+part.map(()=>'?').join(',')+")",owner,...part);if(rows.length!==part.length)fail('Image not authorized',409);}}
function incoming(raw,others){try{return node(placeIncoming(node(raw),others,raw.placement??{mode:raw.x!==undefined&&raw.y!==undefined?'absolute':'auto'}));}catch(e){fail(e.message);}}
function documentWrite(db,id,content,before=null){
 const parts=[];
 // Use bounded JSON batches with SQLite json_each; changed rows only. Legacy documents upgrade on first patch.
 function diff(table,key,items,prev,keyOf){
 const prior=new Map((prev||[]).map((v,i)=>[keyOf(v),{body:JSON.stringify(v),ordinal:i}]));
 const next=new Set(),changed=[];for(let i=0;i<items.length;i++){const v=items[i],k=keyOf(v),body=JSON.stringify(v);next.add(k);const p=prior.get(k);if(!p||p.body!==body||p.ordinal!==i)changed.push({k,body,ordinal:i});}
 const removed=[...prior.keys()].filter(k=>!next.has(k));
 if(!prev)parts.push(db.prepare('DELETE FROM '+table+' WHERE canvas_id=?').bind(id));
 function batches(rows,fn){let buf=[],size=2;for(const r of rows){const n=new TextEncoder().encode(JSON.stringify(r)).length+1;if(n>95000)fail('One stored item is too large');if(size+n>95000&&buf.length){fn(buf);buf=[];size=2;}buf.push(r);size+=n;}if(buf.length)fn(buf);}
 batches(removed,chunk=>parts.push(db.prepare('DELETE FROM '+table+' WHERE canvas_id=? AND '+key+' IN (SELECT value FROM json_each(?))').bind(id,JSON.stringify(chunk))));
 batches(changed,chunk=>parts.push(db.prepare('INSERT INTO '+table+'(canvas_id,'+key+',body,ordinal) SELECT ?,json_extract(value,\'$.k\'),json_extract(value,\'$.body\'),json_extract(value,\'$.ordinal\') FROM json_each(?) WHERE 1 ON CONFLICT(canvas_id,'+key+') DO UPDATE SET body=excluded.body,ordinal=excluded.ordinal').bind(id,JSON.stringify(chunk))));
 }
 diff('canvas_blocks','block_id',content.blocks,before?.blocks,b=>b.id);
 diff('canvas_edges','edge_key',content.edges,before?.edges,e=>JSON.stringify(e));
 return {body:JSON.stringify({rowStorage:true,blockCount:content.blocks.length}),parts};
}
async function readContent(env,row){
 const content=JSON.parse(row.content_json);
 if(content.rowStorage){const [blocks,edges]=await Promise.all([many(env.DB,'SELECT body FROM canvas_blocks WHERE canvas_id=? ORDER BY ordinal',row.id),many(env.DB,'SELECT body FROM canvas_edges WHERE canvas_id=? ORDER BY ordinal',row.id)]);const current=await one(env.DB,'SELECT revision FROM canvases WHERE id=?',row.id);if(current?.revision!==row.revision)fail('Canvas revision changed; read again',409);return {layout:'canvas',blocks:blocks.map(v=>JSON.parse(v.body)),edges:edges.map(v=>JSON.parse(v.body))};}
 if(!content.chunked)return content;
 const rows=await many(env.DB,'SELECT body FROM canvas_parts WHERE map_id=? AND revision=? ORDER BY part',row.id,row.revision);
 if(!rows.length)fail('Canvas revision changed; read again',409);
 return JSON.parse(rows.map(r=>r.body).join(''));
}
async function owned(env,owner,id){const r=await one(env.DB,'SELECT * FROM canvases WHERE id=? AND owner_id=? AND deleted_at IS NULL',id,owner);if(!r)fail('Canvas not found',404);return r;}
async function present(env,row){return {id:row.id,canvasId:row.id,title:row.title,layout:row.layout,folderId:row.folder_id,revision:row.revision,createdAt:row.created_at,updatedAt:row.updated_at,...await readContent(env,row)};}
export async function listCanvases(env,owner,args={}){
 const folderId=nullableId(args.folderId,'folderId'),query=typeof args.query==='string'?args.query.trim().slice(0,100):'';
 const limit=args.limit===undefined?100:args.limit,offset=args.offset===undefined?0:args.offset;
 if(!Number.isInteger(limit)||limit<1||limit>100||!Number.isInteger(offset)||offset<0||offset>10000)fail('Invalid list pagination');
 const where=['owner_id=?','deleted_at IS NULL'],params=[owner];
 if(folderId!==null){where.push('folder_id=?');params.push(folderId);}
 if(query){where.push("title LIKE ? ESCAPE '\\'");params.push('%'+query.replace(/[\\%_]/g,m=>'\\'+m)+'%');}
 const condition=where.join(' AND ');
 const total=(await one(env.DB,`SELECT COUNT(*) AS n FROM canvases WHERE ${condition}`,...params)).n;
 const rows=await many(env.DB,`SELECT id,title,layout,folder_id,revision,updated_at,COALESCE(json_extract(content_json,'$.blockCount'),json_array_length(json_extract(content_json,'$.blocks'))) AS node_count FROM canvases WHERE ${condition} ORDER BY updated_at DESC,id LIMIT ? OFFSET ?`,...params,limit,offset);
 const items=rows.map(r=>({id:r.id,canvasId:r.id,title:r.title,layout:r.layout,folderId:r.folder_id,revision:r.revision,updatedAt:r.updated_at,blockCount:r.node_count}));
 return {canvases:items,total,offset,nextOffset:offset+limit<total?offset+limit:null};
}
export async function getCanvasOutline(env,owner,args){const d=await getCanvasFull(env,owner,args);return {canvasId:d.id,revision:d.revision,outline:outlineBlocks(d.blocks)};}
export async function previewCanvasLayout(env,owner,args){const d=await getCanvasFull(env,owner,args);let bs;try{bs=args.sectionId?sectionLayout(d.blocks,args.sectionId,args.layout,d.edges):layoutBlocks(d.blocks);}catch(e){fail(e.message);}return {canvasId:d.id,revision:d.revision,positions:positions(bs),...inspectBlocks(bs)};}
export async function getCanvasFull(env,owner,args){return present(env,await owned(env,owner,string(args.canvasId,'canvasId',120)));}
export async function getCanvas(env,owner,args){const row=await owned(env,owner,string(args.canvasId,'canvasId',120)),offset=args.offset??0,limit=args.limit??50;if(!Number.isInteger(offset)||offset<0||!Number.isInteger(limit)||limit<1||limit>100)fail('Invalid pagination');const header=JSON.parse(row.content_json);let part,edges,total;if(header.rowStorage){const r=await many(env.DB,'SELECT body FROM canvas_blocks WHERE canvas_id=? ORDER BY ordinal LIMIT ? OFFSET ?',row.id,limit,offset);part=r.map(v=>JSON.parse(v.body));total=header.blockCount;const ids=part.map(v=>v.id);edges=ids.length?(await many(env.DB,"SELECT body FROM canvas_edges WHERE canvas_id=? AND json_extract(body,'$.from') IN (SELECT value FROM json_each(?)) ORDER BY ordinal",row.id,JSON.stringify(ids))).map(v=>JSON.parse(v.body)):[];const current=await one(env.DB,'SELECT revision FROM canvases WHERE id=?',row.id);if(current?.revision!==row.revision)fail('Canvas revision changed; read again',409);}else{const d=await readContent(env,row);part=d.blocks.slice(offset,offset+limit);total=d.blocks.length;const ids=new Set(part.map(b=>b.id));edges=d.edges.filter(e=>ids.has(e.from));}return {id:row.id,canvasId:row.id,title:row.title,layout:row.layout,folderId:row.folder_id,revision:row.revision,updatedAt:row.updated_at,blocks:part.map(({code,text,layers,...b})=>({...b,...(layers?{layerCount:layers.length}:{})})),edges,total,nextOffset:offset+limit<total?offset+limit:null};}
export async function searchCanvasNotes(env,owner,args){const d=await getCanvasFull(env,owner,args),q=string(args.query,'query',200),offset=args.offset??0,limit=args.limit??30;if(!Number.isInteger(offset)||offset<0||!Number.isInteger(limit)||limit<1||limit>100)fail('Invalid search pagination');const matches=searchNotes(d.blocks,q);return {canvasId:d.id,revision:d.revision,matches:matches.slice(offset,offset+limit),total:matches.length,nextOffset:offset+limit<matches.length?offset+limit:null};}
export async function getCanvasBlock(env,owner,args){const row=await owned(env,owner,string(args.canvasId,'canvasId',120));let block;if(JSON.parse(row.content_json).rowStorage){const r=await one(env.DB,'SELECT body FROM canvas_blocks WHERE canvas_id=? AND block_id=?',row.id,args.blockId);block=r&&JSON.parse(r.body);const current=await one(env.DB,'SELECT revision FROM canvases WHERE id=?',row.id);if(current?.revision!==row.revision)fail('Canvas revision changed; read again',409);}else block=(await readContent(env,row)).blocks.find(b=>b.id===args.blockId);if(!block)fail('Block not found',404);return {canvasId:row.id,revision:row.revision,block};}
export async function inspectCanvas(env,owner,args){const d=await getCanvasFull(env,owner,args),reports=await many(env.DB,'SELECT * FROM canvas_render_reports WHERE canvas_id=?',d.id),byId=new Map(reports.map(r=>[r.block_id,r]));const diagrams=[];for(const b of d.blocks.filter(v=>v.type==='mermaid')){const r=byId.get(b.id),current=r&&r.source_hash===await fingerprint(b.code);diagrams.push({id:b.id,status:current?r.status:'not_rendered',...(current?{width:r.width,height:r.height,error:r.error,reportedAt:r.reported_at,scaleToFit:r.width>0&&r.height>0?Math.min((b.width-20)/r.width,(b.height-50)/r.height):null}:{})});}return {canvasId:d.id,revision:d.revision,bounds:bounds(d.blocks),...inspectBlocks(d.blocks),diagrams,reportTrust:'client-reported, not server validation'};}
export async function reportCanvasRender(env,owner,args){const d=await getCanvasBlock(env,owner,args);if(d.block.type!=='mermaid'||typeof args.sourceHash!=='string'||args.sourceHash!==await fingerprint(d.block.code))fail('Stale render source',409);const status=args.status;if(!['ok','error'].includes(status))fail('Invalid render status');const width=status==='ok'?num(args.width,'width',1,1000000,0):null,height=status==='ok'?num(args.height,'height',1,1000000,0):null;if(status==='ok'&&(!width||!height))fail('Missing rendered size');const error=string(args.error,'error',500,true);await env.DB.prepare('INSERT INTO canvas_render_reports(canvas_id,block_id,source_hash,status,width,height,error,reported_at) VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(canvas_id,block_id) DO UPDATE SET source_hash=excluded.source_hash,status=excluded.status,width=excluded.width,height=excluded.height,error=excluded.error,reported_at=excluded.reported_at').bind(d.canvasId,d.block.id,args.sourceHash,status,width,height,error,now()).run();return {recorded:true};}

export async function canvasSnapshot(env,owner){const [maps,folders]=await Promise.all([listCanvases(env,owner,{limit:100}),listCanvasFolders(env,owner)]);return {canvases:maps.canvases,canvasFolders:folders.folders};}
async function receipt(env,owner,id,hash){if(!id)return null;const r=await one(env.DB,'SELECT result_json FROM operations WHERE owner_id=? AND id=?',owner,id);if(!r)return null;const saved=JSON.parse(r.result_json);if(saved.__payloadHash!==hash)fail('operationId was reused with different Canvas arguments',409);const {__payloadHash,...result}=saved;return result;}
function opInsert(db,owner,id,hash,result,at,guard){
 const nonce=uid();const sql=guard?`INSERT INTO operations(owner_id,id,result_json,nonce,created_at) VALUES(?,?,?,CASE WHEN EXISTS(SELECT 1 FROM canvases WHERE id=? AND owner_id=? AND revision=? AND deleted_at IS NULL) THEN ? ELSE NULL END,?)`:'INSERT INTO operations(owner_id,id,result_json,nonce,created_at) VALUES(?,?,?,?,?)';
 return guard?db.prepare(sql).bind(owner,id,JSON.stringify({...result,__payloadHash:hash}),guard.canvasId,owner,guard.revision,nonce,at):db.prepare(sql).bind(owner,id,JSON.stringify({...result,__payloadHash:hash}),nonce,at);
}
export async function createCanvas(env,owner,args={}){
 const operationId=string(args.operationId,'operationId',120),title=string(args.title,'title',160),folderId=nullableId(args.folderId,'folderId');
 if(!Array.isArray(args.blocks)||args.blocks.length>50)fail('Create at most 50 blocks');const blocks=[];for(const b of args.blocks)blocks.push(incoming(b,blocks));const content=validateCanvasContent({blocks,edges:args.edges??[]});
 const hash=await fingerprint({type:'canvas-create',title,folderId,content});
 const previous=await receipt(env,owner,operationId,hash);if(previous)return previous;
 await folder(env,owner,folderId);const id=uid(),at=now();await verifyReferences(env,owner,id,content);
 const result={canvasId:id,id,title,layout:content.layout,revision:1,blockCount:content.blocks.length,edgeCount:content.edges.length,createdAt:at};
 const doc=documentWrite(env.DB,id,content);
 try{await env.DB.batch([opInsert(env.DB,owner,operationId,hash,result,at),env.DB.prepare('INSERT INTO canvases(id,owner_id,folder_id,title,layout,content_json,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?)').bind(id,owner,folderId,title,content.layout,doc.body,at,at),...doc.parts]);}
 catch(e){const duplicate=await receipt(env,owner,operationId,hash);if(duplicate)return duplicate;throw e;}
 return result;
}
export function patched(before,changes){
 if(!Array.isArray(changes)||!changes.length||changes.length>100)fail('Patch requires 1–100 operations');
 const next=clone(before);let title,folderId;
 for(const c of changes){if(!plain(c))fail('Invalid operation');const b=next.blocks.find(v=>v.id===c.blockId);
 switch(c.op){
 case 'add_block':next.blocks.push(incoming(c.block,next.blocks));break;
 case 'update_block':if(!b||!plain(c.fields)||Object.keys(c.fields).some(k=>!['title','code','text','source','imageAssetId','groupId','x','y','width','height','order','review','locked','display','kind','anchor','layers','collapsed','section','sectionId','sectionLayout','outlineOrder'].includes(k)))fail('Invalid update');if(b.locked&&Object.keys(c.fields).some(k=>k!=='locked'))fail('Unlock before edit');if(b.type==='group'&&(c.fields.x!==undefined||c.fields.y!==undefined))fail('Use move_block for groups');try{next.blocks=changeBlock(next.blocks,b.id,{...node({...b,...c.fields}),...(Object.hasOwn(c.fields,'sectionId')?{sectionId:c.fields.sectionId??null}:{})});}catch(e){fail(e.message);}break;
 case 'move_block':try{next.blocks=move(next.blocks,c.blockId,num(c.x,'x',-1e8,1e8,0),num(c.y,'y',-1e8,1e8,0));}catch(e){fail(e.message);}break;
 case 'remove_block':if(!b||b.locked)fail('Missing or locked block');next.blocks=next.blocks.filter(v=>v.id!==b.id).map(v=>({...v,...(v.groupId===b.id?{groupId:null}:{}),...(v.sectionId===b.id?{sectionId:b.sectionId??null}:{}),...(isSticky(v)&&v.anchor?.blockId===b.id?{anchor:null}:{})}));next.edges=next.edges.filter(e=>e.from!==b.id&&e.to!==b.id);break;
 case 'add_edge':next.edges.push(edge(c.edge));break;
 case 'remove_edge':next.edges=next.edges.filter(v=>JSON.stringify(v)!==JSON.stringify(edge(c.edge)));break;
 case 'set_structure':try{next.blocks=setStructure(next.blocks,c.items);}catch(e){fail(e.message);}break;
 case 'set_positions':try{next.blocks=setPositions(next.blocks,c.positions);}catch(e){fail(e.message);}break;
 case 'layout_section':try{next.blocks=sectionLayout(next.blocks,c.sectionId,c.layout,next.edges).map(b=>b.id===c.sectionId?{...b,sectionLayout:c.layout??b.sectionLayout}:b);}catch(e){fail(e.message);}break;
 case 'auto_layout':{try{next.blocks=layoutBlocks(next.blocks,Array.isArray(c.blockIds)?c.blockIds:null);}catch(e){fail(e.message);}break;}
 case 'set_title':title=string(c.title,'title',160);break;
 case 'set_folder':folderId=nullableId(c.folderId);break;
 default:fail('Unsupported operation '+c.op);
 }}
 return {content:validateCanvasContent(next),title,folderId};
}
export async function patchCanvas(env,owner,args={}){
 const operationId=string(args.operationId,'operationId',120),canvasId=string(args.canvasId,'canvasId',120),rev=args.expectedRevision;
 if(!Number.isInteger(rev)||rev<1)fail('Invalid expectedRevision');
 const hash=await fingerprint({type:'canvas-patch',canvasId,rev,changes:args.changes});const previous=await receipt(env,owner,operationId,hash);if(previous)return previous;
 const old=await owned(env,owner,canvasId);if(old.revision!==rev)fail('Canvas revision changed; read the latest map first',409);
 const before=await readContent(env,old);const {content,title,folderId}=patched(before,args.changes);
 const finalFolder=folderId===undefined?old.folder_id:folderId;await folder(env,owner,finalFolder);await verifyReferences(env,owner,canvasId,content);
 const at=now(),result={canvasId,revision:rev+1,layout:content.layout,title:title??old.title,blockCount:content.blocks.length,edgeCount:content.edges.length,updatedAt:at};
 const doc=documentWrite(env.DB,canvasId,content,JSON.parse(old.content_json).rowStorage?before:null);
 try{await env.DB.batch([opInsert(env.DB,owner,operationId,hash,result,at,{canvasId,revision:rev}),...doc.parts,env.DB.prepare('UPDATE canvases SET content_json=?,title=?,layout=?,folder_id=?,revision=revision+1,updated_at=? WHERE id=? AND owner_id=? AND revision=? AND deleted_at IS NULL').bind(doc.body,title??old.title,content.layout,finalFolder,at,canvasId,owner,rev),env.DB.prepare('DELETE FROM canvas_parts WHERE map_id=? AND revision<?').bind(canvasId,rev+1)]);}
 catch(e){const duplicate=await receipt(env,owner,operationId,hash);if(duplicate)return duplicate;if(/NOT NULL constraint failed: operations\.nonce/i.test(String(e)))fail('Canvas revision changed; refresh and retry',409);throw e;}
 return result;
}
export async function deleteCanvas(env,owner,args={}){
 const operationId=string(args.operationId,'operationId',120),canvasId=string(args.canvasId,'canvasId',120),rev=args.expectedRevision;
 if(!Number.isInteger(rev)||rev<1)fail('Invalid expectedRevision');
 const hash=await fingerprint({type:'canvas-delete',canvasId,rev}),previous=await receipt(env,owner,operationId,hash);if(previous)return previous;
 const old=await owned(env,owner,canvasId);if(old.revision!==rev)fail('Canvas revision changed',409);
 const at=now(),result={canvasId,deleted:true,revision:rev+1};
 try{await env.DB.batch([opInsert(env.DB,owner,operationId,hash,result,at,{canvasId,revision:rev}),env.DB.prepare('UPDATE canvases SET deleted_at=?,revision=revision+1,updated_at=? WHERE id=? AND owner_id=? AND revision=? AND deleted_at IS NULL').bind(at,at,canvasId,owner,rev)]);}
 catch(e){const duplicate=await receipt(env,owner,operationId,hash);if(duplicate)return duplicate;if(/NOT NULL constraint failed: operations\.nonce/i.test(String(e)))fail('Canvas revision changed',409);throw e;}
 return result;
}
