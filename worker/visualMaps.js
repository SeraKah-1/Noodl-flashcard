// v0.15 Visual Maps: model writes semantic JSON; the Noodl player renders it.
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
async function folder(env,owner,id){if(!id)return null;const row=await one(env.DB,'SELECT id,parent_id FROM visual_map_folders WHERE owner_id=? AND id=? AND deleted_at IS NULL',owner,id);if(!row)fail('Visual Map folder not found',404);return row;}
async function folderDepth(env,owner,parentId){let depth=0;const seen=new Set();while(parentId){if(seen.has(parentId)||++depth>6)fail('Invalid Visual Map folder cycle or depth');seen.add(parentId);parentId=(await folder(env,owner,parentId)).parent_id;}return depth;}
export async function listVisualMapFolders(env,owner){const rows=await many(env.DB,'SELECT id,name,parent_id,revision,updated_at FROM visual_map_folders WHERE owner_id=? AND deleted_at IS NULL ORDER BY name_key LIMIT 1000',owner);return {folders:rows.map(r=>({id:r.id,name:r.name,parentId:r.parent_id,revision:r.revision,updatedAt:r.updated_at}))};}
export async function createVisualMapFolder(env,owner,args={}){
 const operationId=string(args.operationId,'operationId',120);
 const name=string(args.name,'folder name',72).replace(/\s+/g,' '),parentId=nullableId(args.parentId,'parentId');
 if(name==='.'||name==='..'||/[/\\\u0000-\u001f\u007f]/.test(name))fail('Invalid folder name');
 const hash=await fingerprint({type:'create-folder',name,parentId});
 const previous=await receipt(env,owner,operationId,hash);if(previous)return previous;
 if(parentId&&(await folderDepth(env,owner,parentId))>=6)fail('Maximum six Visual Map folder levels');
 const at=now(),id=uid(),result={folderId:id,name,parentId,revision:1};
 try{await env.DB.batch([opInsert(env.DB,owner,operationId,hash,result,at),env.DB.prepare('INSERT INTO visual_map_folders(id,owner_id,parent_id,name,name_key,created_at,updated_at) VALUES(?,?,?,?,?,?,?)').bind(id,owner,parentId,name,nameKey(name),at,at)]);}
 catch(e){const duplicate=await receipt(env,owner,operationId,hash);if(duplicate)return duplicate;if(/UNIQUE/i.test(String(e)))fail('Visual Map folder name already exists here',409);throw e;}
 return result;
}
function node(raw){
 if(!plain(raw))fail('Each Visual Map node must be an object');
 const id=string(raw.id,'node.id',120),label=string(raw.label,'node.label',Infinity);
 if(!/^[a-zA-Z0-9][\w.-]{0,119}$/.test(id))fail('Invalid node.id format');
 const parentId=nullableId(raw.parentId,'node.parentId');
 const imageAssetId=nullableId(raw.imageAssetId,'node.imageAssetId');
 const imageRequirement=raw.imageRequirement??'none';
 if(!REQUIRES.includes(imageRequirement))fail('Invalid imageRequirement: none | optional | required_for_node');
 const source=raw.source===undefined||raw.source===null?null:(()=>{
  if(!plain(raw.source))fail('Invalid node.source');
  const document=string(raw.source.document,'source.document',300);
  const page=raw.source.page==null?null:raw.source.page;
  if(page!==null&&(!Number.isInteger(page)||page<1||page>100000))fail('Invalid source.page');
  return {document,...(page===null?{}:{page})};
 })();
 const childMapId=nullableId(raw.childMapId,'node.childMapId');
 const position=raw.position;
 if(position!=null&&(!plain(position)||!Number.isFinite(position.x)||!Number.isFinite(position.y)))fail('position needs finite x and y');
 if(raw.mermaid!=null&&(typeof raw.mermaid!=='string'||!raw.mermaid.trim()))fail('Invalid Mermaid source');
 return {id,parentId,label,...(position?{position:{x:position.x,y:position.y}}:{}),...(raw.mermaid?{mermaid:raw.mermaid}:{}),summary:string(raw.summary,'node.summary',Infinity,true),detail:string(raw.detail,'node.detail',Infinity,true),imageAssetId,imageRequirement,source,childMapId};
}
function edge(raw){
 if(!plain(raw))fail('Invalid edge');
 return {from:string(raw.from,'edge.from',120),to:string(raw.to,'edge.to',120),label:string(raw.label,'edge.label',Infinity,true)};
}
export function validateVisualMapContent(value){
 if(!plain(value))fail('Invalid Visual Map content');
 const layout=string(value.layout,'layout',30);if(!LAYOUTS.includes(layout))fail('Invalid layout; expected mindmap|flowchart|comparison');
 if(!Array.isArray(value.nodes)||value.nodes.length<1)fail('Visual Map requires at least one node');
 if(!Array.isArray(value.edges))fail('Expected edges array');
 const nodes=value.nodes.map(node),edges=value.edges.map(edge),ids=new Set(nodes.map(n=>n.id));
 if(ids.size!==nodes.length)fail('Duplicate Visual Map node ID');
 const roots=nodes.filter(n=>!n.parentId);
 if(layout==='mindmap'&&roots.length!==1)fail('Mindmap requires exactly one root node');
 if(!roots.length)fail('Visual Map needs at least one root node');
 const parentOf=new Map(nodes.map(n=>[n.id,n.parentId]));
 const checked=new Set();
 for(const n of nodes){
  if(n.parentId&&!ids.has(n.parentId))fail(`Unknown parent node ${n.parentId}`);
  if(n.parentId===n.id)fail('Node cannot be its own parent');
  const seen=new Set([n.id]);let p=n.parentId;
  while(p&&!checked.has(p)){if(seen.has(p))fail('Visual Map parent cycle');seen.add(p);p=parentOf.get(p);}
  for(const id of seen)checked.add(id);
 }
 const edgeKeys=new Set();
 for(const e of edges){
  if(!ids.has(e.from)||!ids.has(e.to))fail('Edge references an unknown node');
  if(e.from===e.to)fail('A node cannot link to itself');
  const k=e.from+'\0'+e.to+'\0'+e.label;if(edgeKeys.has(k))fail('Duplicate edge');edgeKeys.add(k);
 }
 return {layout,nodes,edges};
}
async function verifyReferences(env,owner,mapId,content){
 const mediaIds=[...new Set(content.nodes.map(n=>n.imageAssetId).filter(Boolean))];
 // Same image can be used by many nodes; the media remains stored only once.
 for(const id of mediaIds){const m=await one(env.DB,"SELECT id FROM media WHERE id=? AND owner_id=? AND status='approved'",id,owner);if(!m)fail(`Visual Map image ${id} is not an authorized stored image`,409);}
 for(const id of new Set(content.nodes.map(n=>n.childMapId).filter(Boolean))){
  if(id===mapId)fail('Visual Map cannot link to itself');
  const m=await one(env.DB,'SELECT id FROM visual_maps WHERE id=? AND owner_id=? AND deleted_at IS NULL',id,owner);
  if(!m)fail(`Child map ${id} not found for this account`,409);
 }
 // Reusing maps as submaps is allowed, but never form a cross-map cycle.
 const seen=new Set();async function reach(source,target){if(source===target)return true;if(seen.has(source))return false;seen.add(source);
  const row=await one(env.DB,'SELECT id,revision,content_json FROM visual_maps WHERE id=? AND owner_id=? AND deleted_at IS NULL',source,owner);if(!row)return false;
  for(const child of (await readContent(env,row)).nodes.map(n=>n.childMapId).filter(Boolean))if(await reach(child,target))return true;
  return false;
 }
 if(mapId){for(const id of new Set(content.nodes.map(n=>n.childMapId).filter(Boolean))){seen.clear();if(await reach(id,mapId))fail('Visual Map submap cycle');}}
}
function documentWrite(db,id,revision,content){
 const json=JSON.stringify(content);
 if(json.length<=48000)return {body:json,parts:[]};
 const parts=[];
 for(let start=0;start<json.length;){
  let end=Math.min(start+48000,json.length);
  if(end<json.length&&/[\uD800-\uDBFF]/.test(json[end-1]))end--;
  parts.push(db.prepare('INSERT INTO visual_map_parts(map_id,revision,part,body) VALUES(?,?,?,?)').bind(id,revision,parts.length,json.slice(start,end)));
  start=end;
 }
 return {body:JSON.stringify({chunked:true,nodeCount:content.nodes.length}),parts};
}
async function readContent(env,row){
 const content=JSON.parse(row.content_json);
 if(!content.chunked)return content;
 const rows=await many(env.DB,'SELECT body FROM visual_map_parts WHERE map_id=? AND revision=? ORDER BY part',row.id,row.revision);
 if(!rows.length)fail('Visual Map revision changed; read again',409);
 return JSON.parse(rows.map(r=>r.body).join(''));
}
async function owned(env,owner,id){const r=await one(env.DB,'SELECT * FROM visual_maps WHERE id=? AND owner_id=? AND deleted_at IS NULL',id,owner);if(!r)fail('Visual Map not found',404);return r;}
async function present(env,row){return {id:row.id,mapId:row.id,title:row.title,layout:row.layout,folderId:row.folder_id,revision:row.revision,createdAt:row.created_at,updatedAt:row.updated_at,...await readContent(env,row)};}
export async function listVisualMaps(env,owner,args={}){
 const folderId=nullableId(args.folderId,'folderId'),query=typeof args.query==='string'?args.query.trim().slice(0,100):'';
 const limit=args.limit===undefined?100:args.limit,offset=args.offset===undefined?0:args.offset;
 if(!Number.isInteger(limit)||limit<1||limit>100||!Number.isInteger(offset)||offset<0||offset>10000)fail('Invalid list pagination');
 const where=['owner_id=?','deleted_at IS NULL'],params=[owner];
 if(folderId!==null){where.push('folder_id=?');params.push(folderId);}
 if(query){where.push('title LIKE ?');params.push('%'+query.replace(/[\\%_]/g,m=>'\\'+m)+'%');}
 const condition=where.join(' AND ');
 const total=(await one(env.DB,`SELECT COUNT(*) AS n FROM visual_maps WHERE ${condition}`,...params)).n;
 const rows=await many(env.DB,`SELECT id,title,layout,folder_id,revision,updated_at,COALESCE(json_extract(content_json,'$.nodeCount'),json_array_length(json_extract(content_json,'$.nodes'))) AS node_count FROM visual_maps WHERE ${condition} ORDER BY updated_at DESC,id LIMIT ? OFFSET ?`,...params,limit,offset);
 const items=rows.map(r=>({id:r.id,mapId:r.id,title:r.title,layout:r.layout,folderId:r.folder_id,revision:r.revision,updatedAt:r.updated_at,nodeCount:r.node_count}));
 return {maps:items,total,offset,nextOffset:offset+limit<total?offset+limit:null};
}
export async function getVisualMap(env,owner,args){return present(env,await owned(env,owner,string(args.mapId,'mapId',120)));}
export async function visualMapSnapshot(env,owner){const [maps,folders]=await Promise.all([listVisualMaps(env,owner,{limit:100}),listVisualMapFolders(env,owner)]);return {visualMaps:maps.maps,visualMapFolders:folders.folders};}
async function receipt(env,owner,id,hash){if(!id)return null;const r=await one(env.DB,'SELECT result_json FROM operations WHERE owner_id=? AND id=?',owner,id);if(!r)return null;const saved=JSON.parse(r.result_json);if(saved.__payloadHash!==hash)fail('operationId was reused with different Visual Map arguments',409);const {__payloadHash,...result}=saved;return result;}
function opInsert(db,owner,id,hash,result,at,guard){
 const nonce=uid();const sql=guard?`INSERT INTO operations(owner_id,id,result_json,nonce,created_at) VALUES(?,?,?,CASE WHEN EXISTS(SELECT 1 FROM visual_maps WHERE id=? AND owner_id=? AND revision=? AND deleted_at IS NULL) THEN ? ELSE NULL END,?)`:'INSERT INTO operations(owner_id,id,result_json,nonce,created_at) VALUES(?,?,?,?,?)';
 return guard?db.prepare(sql).bind(owner,id,JSON.stringify({...result,__payloadHash:hash}),guard.mapId,owner,guard.revision,nonce,at):db.prepare(sql).bind(owner,id,JSON.stringify({...result,__payloadHash:hash}),nonce,at);
}
export async function createVisualMap(env,owner,args={}){
 const operationId=string(args.operationId,'operationId',120),title=string(args.title,'title',160),folderId=nullableId(args.folderId,'folderId');
 const content=validateVisualMapContent({layout:args.layout,nodes:args.nodes,edges:args.edges??[]});
 const hash=await fingerprint({type:'create',title,folderId,content});
 const previous=await receipt(env,owner,operationId,hash);if(previous)return previous;
 await folder(env,owner,folderId);const id=uid(),at=now();await verifyReferences(env,owner,id,content);
 const result={mapId:id,id,title,layout:content.layout,revision:1,nodeCount:content.nodes.length,edgeCount:content.edges.length,createdAt:at};
 const doc=documentWrite(env.DB,id,1,content);
 try{await env.DB.batch([opInsert(env.DB,owner,operationId,hash,result,at),env.DB.prepare('INSERT INTO visual_maps(id,owner_id,folder_id,title,layout,content_json,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?)').bind(id,owner,folderId,title,content.layout,doc.body,at,at),...doc.parts]);}
 catch(e){const duplicate=await receipt(env,owner,operationId,hash);if(duplicate)return duplicate;throw e;}
 return result;
}
function patched(before,changes){
 if(!Array.isArray(changes)||!changes.length)fail('Patch requires at least one operation');
 const next=clone(before);let title=undefined,folderId=undefined;
 for(const c of changes){if(!plain(c))fail('Invalid Visual Map patch action');switch(c.op){
  case 'add_node':{const n=node(c.node);if(next.nodes.some(v=>v.id===n.id))fail('Node ID already exists');next.nodes.push(n);break;}
  case 'update_node':{const id=string(c.nodeId,'nodeId',120),n=next.nodes.find(v=>v.id===id);if(!n)fail('Node not found');if(!plain(c.fields))fail('Invalid node fields');const allowed=['label','parentId','summary','detail','imageAssetId','imageRequirement','source','childMapId','position','mermaid'];if(Object.keys(c.fields).some(k=>!allowed.includes(k)))fail('Unsupported node field');next.nodes[next.nodes.indexOf(n)]=node({...n,...c.fields});break;}
  case 'remove_node':{const id=string(c.nodeId,'nodeId',120);if(!next.nodes.some(n=>n.id===id))fail('Node not found');const removed=new Set([id]);if(c.cascade===true){let old=0;while(old!==removed.size){old=removed.size;for(const n of next.nodes)if(removed.has(n.parentId))removed.add(n.id);}}else if(next.nodes.some(n=>n.parentId===id))fail('Node has children: explicit cascade=true required');next.nodes=next.nodes.filter(n=>!removed.has(n.id));next.edges=next.edges.filter(e=>!removed.has(e.from)&&!removed.has(e.to));break;}
  case 'add_edge':{next.edges.push(edge(c.edge));break;}
  case 'remove_edge':{const e=edge(c.edge),i=next.edges.findIndex(x=>x.from===e.from&&x.to===e.to&&x.label===e.label);if(i<0)fail('Edge not found');next.edges.splice(i,1);break;}
  case 'set_layout':next.layout=c.layout;break;
  case 'set_title':title=string(c.title,'title',160);break;
  case 'set_folder':folderId=nullableId(c.folderId,'folderId');break;
  default:fail('Unsupported Visual Map patch operation: '+String(c.op));
 }}
 return {content:validateVisualMapContent(next),title,folderId};
}
export async function patchVisualMap(env,owner,args={}){
 const operationId=string(args.operationId,'operationId',120),mapId=string(args.mapId,'mapId',120),rev=args.expectedRevision;
 if(!Number.isInteger(rev)||rev<1)fail('Invalid expectedRevision');
 const hash=await fingerprint({type:'patch',mapId,rev,changes:args.changes});const previous=await receipt(env,owner,operationId,hash);if(previous)return previous;
 const old=await owned(env,owner,mapId);if(old.revision!==rev)fail('Visual Map revision changed; read the latest map first',409);
 const {content,title,folderId}=patched(await readContent(env,old),args.changes);
 const finalFolder=folderId===undefined?old.folder_id:folderId;await folder(env,owner,finalFolder);await verifyReferences(env,owner,mapId,content);
 const at=now(),result={mapId,revision:rev+1,layout:content.layout,title:title??old.title,nodeCount:content.nodes.length,edgeCount:content.edges.length,updatedAt:at};
 const doc=documentWrite(env.DB,mapId,rev+1,content);
 try{await env.DB.batch([opInsert(env.DB,owner,operationId,hash,result,at,{mapId,revision:rev}),...doc.parts,env.DB.prepare('UPDATE visual_maps SET content_json=?,title=?,layout=?,folder_id=?,revision=revision+1,updated_at=? WHERE id=? AND owner_id=? AND revision=? AND deleted_at IS NULL').bind(doc.body,title??old.title,content.layout,finalFolder,at,mapId,owner,rev),env.DB.prepare('DELETE FROM visual_map_parts WHERE map_id=? AND revision<?').bind(mapId,rev+1)]);}
 catch(e){const duplicate=await receipt(env,owner,operationId,hash);if(duplicate)return duplicate;if(/NOT NULL constraint failed: operations\.nonce/i.test(String(e)))fail('Visual Map revision changed; refresh and retry',409);throw e;}
 return result;
}
export async function deleteVisualMap(env,owner,args={}){
 const operationId=string(args.operationId,'operationId',120),mapId=string(args.mapId,'mapId',120),rev=args.expectedRevision;
 if(!Number.isInteger(rev)||rev<1)fail('Invalid expectedRevision');
 const hash=await fingerprint({type:'delete',mapId,rev}),previous=await receipt(env,owner,operationId,hash);if(previous)return previous;
 const old=await owned(env,owner,mapId);if(old.revision!==rev)fail('Visual Map revision changed',409);
 const at=now(),result={mapId,deleted:true,revision:rev+1};
 try{await env.DB.batch([opInsert(env.DB,owner,operationId,hash,result,at,{mapId,revision:rev}),env.DB.prepare('UPDATE visual_maps SET deleted_at=?,revision=revision+1,updated_at=? WHERE id=? AND owner_id=? AND revision=? AND deleted_at IS NULL').bind(at,at,mapId,owner,rev)]);}
 catch(e){const duplicate=await receipt(env,owner,operationId,hash);if(duplicate)return duplicate;if(/NOT NULL constraint failed: operations\.nonce/i.test(String(e)))fail('Visual Map revision changed',409);throw e;}
 return result;
}
