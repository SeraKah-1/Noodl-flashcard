import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {callTool,TOOLS} from '../worker/index.js';
import {visualMapLibrary,visualMapReader} from '../public/visualMapsView.js';
const M=['0001.sql','0002_visual_validation.sql','0003_chunked_media_upload.sql','0004_folders.sql','0005_deep_cards.sql','0006_retire_media_approval.sql','0007_deck_shares.sql','0008_batch_quiz.sql','0009_visual_maps.sql','0010_quiz_items.sql','0011_map_parts.sql'];
function fixture(){const sqlite=new DatabaseSync(':memory:');sqlite.exec('PRAGMA foreign_keys=ON');for(const name of M)sqlite.exec(readFileSync('migrations/'+name,'utf8'));
 const DB={prepare(sql){return {bind(...args){return {sql,args,first:async()=>sqlite.prepare(sql).get(...args),all:async()=>({results:sqlite.prepare(sql).all(...args)}),run:async()=>({meta:{changes:sqlite.prepare(sql).run(...args).changes}})}}}},async batch(st){sqlite.exec('BEGIN');try{const results=st.map(p=>({meta:{changes:sqlite.prepare(p.sql).run(...p.args).changes}}));sqlite.exec('COMMIT');return results;}catch(e){sqlite.exec('ROLLBACK');throw e;}}};return {DB,sqlite};}
const nodes=()=>[{id:'root',label:'Topic',summary:'Overview'},{id:'cause',label:'Cause',parentId:'root',summary:'Mechanism'},{id:'sign',label:'Sign',parentId:'root',summary:'Symptoms'}];
const args=(operationId='map-create')=>({operationId,title:'Study map',layout:'mindmap',nodes:nodes(),edges:[{from:'root',to:'cause',label:'because'},{from:'root',to:'sign',label:'causes'}]});
const call=(env,name,payload,owner='alice')=>callTool(name,env,owner,payload);

test('Visual Maps are separate from Deck and Quiz and declare MCP capabilities',async()=>{const env=fixture();const c=await call(env,'get_capabilities');assert.equal(c.version,'0.15.0');assert.deepEqual(c.visualMaps.layouts,['mindmap','flowchart','comparison']);for(const name of ['create_visual_map','get_visual_map','list_visual_maps','patch_visual_map','delete_visual_map','create_visual_map_folder','list_visual_map_folders'])assert(TOOLS.some(x=>x.name===name));const result=await call(env,'create_visual_map',args());const map=await call(env,'get_visual_map',{mapId:result.mapId});assert.equal(map.nodes.length,3);assert.equal(map.edges.length,2);assert.equal((await call(env,'list_visual_maps')).maps.length,1);assert.equal((await call(env,'list_decks')).decks.length,0);assert.equal((await call(env,'list_quiz_sets')).quizSets.length,0);assert.equal(env.sqlite.prepare('SELECT COUNT(*) AS n FROM visual_maps').get().n,1);});

test('text-only maps require no media and map images remain optional by default',async()=>{const env=fixture();const a=await call(env,'create_visual_map',{...args('no-image'),nodes:nodes().map(n=>({...n,imageRequirement:'optional'}))});const map=await call(env,'get_visual_map',{mapId:a.mapId});assert.equal(map.nodes[0].imageAssetId,null);const b=await call(env,'create_visual_map',{...args('needs-image'),nodes:[{id:'root',label:'Image identification',imageRequirement:'required_for_node'}],edges:[]});assert.equal((await call(env,'get_visual_map',{mapId:b.mapId})).nodes[0].imageAssetId,null);});

test('reject cross-user maps, nonexistent source images, children and cycles',async()=>{const env=fixture();const a=await call(env,'create_visual_map',args());await assert.rejects(call(env,'get_visual_map',{mapId:a.mapId},'bob'),/not found/i);await assert.rejects(call(env,'patch_visual_map',{operationId:'bob-op',mapId:a.mapId,expectedRevision:1,changes:[{op:'set_title',title:'Stolen'}]},'bob'),/not found/i);
 await assert.rejects(call(env,'create_visual_map',{...args('image-bogus'),nodes:[{id:'x',label:'Picture',imageAssetId:'unowned'}],edges:[]}),/authorized stored image/);
 await assert.rejects(call(env,'create_visual_map',{...args('missing-parent'),nodes:[{id:'a',label:'A',parentId:'b'}],edges:[]}),/root|parent/i);
 await assert.rejects(call(env,'create_visual_map',{...args('loop'),nodes:[{id:'a',label:'A',parentId:'b'},{id:'b',label:'B',parentId:'a'}],edges:[]}),/root|cycle/i);
 await assert.rejects(call(env,'create_visual_map',{...args('bad-edge'),edges:[{from:'root',to:'unknown'}]}),/unknown node/i);
 await assert.rejects(call(env,'create_visual_map',{...args('bad-layout'),layout:'mermaid'}),/layout/i);
 assert.equal((await call(env,'list_visual_maps')).maps.length,1);});

test('patching a node preserves others and rejects stale revisions atomically',async()=>{const env=fixture();const a=await call(env,'create_visual_map',args());const patch={operationId:'change-1',mapId:a.mapId,expectedRevision:1,changes:[{op:'update_node',nodeId:'cause',fields:{summary:'Revised mechanism'}}]};const b=await call(env,'patch_visual_map',patch);assert.equal(b.revision,2);const latest=await call(env,'get_visual_map',{mapId:a.mapId});assert.equal(latest.nodes[1].summary,'Revised mechanism');assert.equal(latest.nodes[2].summary,'Symptoms');assert.deepEqual(await call(env,'patch_visual_map',patch),b);await assert.rejects(call(env,'patch_visual_map',{...patch,operationId:'stale',changes:[{op:'remove_node',nodeId:'sign'}]}),/revision changed/i);assert.equal((await call(env,'get_visual_map',{mapId:a.mapId})).nodes.length,3);});

test('same operation ID with a different payload is rejected, not silently reused',async()=>{const env=fixture();const a=await call(env,'create_visual_map',args('same'));assert.deepEqual(await call(env,'create_visual_map',args('same')),a);await assert.rejects(call(env,'create_visual_map',{...args('same'),title:'Other title'}),/reused/i);assert.equal(env.sqlite.prepare('SELECT COUNT(*) AS n FROM visual_maps').get().n,1);});

test('remove requires explicit cascade and retains hierarchy/edges on failure',async()=>{const env=fixture();const a=await call(env,'create_visual_map',args());await assert.rejects(call(env,'patch_visual_map',{mapId:a.mapId,operationId:'no-cascade',expectedRevision:1,changes:[{op:'remove_node',nodeId:'root'}]}),/explicit cascade/i);assert.equal((await call(env,'get_visual_map',{mapId:a.mapId})).revision,1);await assert.rejects(call(env,'patch_visual_map',{mapId:a.mapId,operationId:'cascade-root',expectedRevision:1,changes:[{op:'remove_node',nodeId:'root',cascade:true}]}),/at least one node/);assert.equal((await call(env,'get_visual_map',{mapId:a.mapId})).nodes.length,3);});

test('folder hierarchy is separate and validated, snapshots expose only owner data',async()=>{const env=fixture();const folder=await call(env,'create_visual_map_folder',{operationId:crypto.randomUUID(),name:'Respirasi'});const nested=await call(env,'create_visual_map_folder',{operationId:crypto.randomUUID(),name:'Asma',parentId:folder.folderId});const p=await call(env,'create_visual_map',{...args('foldered'),folderId:nested.folderId});assert.equal((await call(env,'get_visual_map',{mapId:p.mapId})).folderId,nested.folderId);assert.equal((await call(env,'list_visual_map_folders')).folders.length,2);await assert.rejects(call(env,'create_visual_map_folder',{operationId:crypto.randomUUID(),name:'Asma',parentId:folder.folderId}),/already exists/);await assert.rejects(call(env,'create_visual_map',{...args('not-owned'),folderId:nested.folderId},'bob'),/not found/);assert.equal((await call(env,'app_visual_map_snapshot',{},'bob')).visualMaps.length,0);assert.equal((await call(env,'app_snapshot',{})).visualMaps.length,1);});

test('image references are owner-scoped and single image can be reused on nodes',async()=>{const env=fixture();const imageId='10101010-0000-4000-9000-000000000001';env.sqlite.prepare("INSERT INTO media(id,owner_id,storage_key,mime,width,height,bytes,hash,status,provenance_json,visual_review_json,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)").run(imageId,'alice','map/image','image/png',10,10,100,'x','approved','{}','{}',new Date().toISOString());const refNodes=nodes().map(n=>({...n,imageAssetId:imageId}));const r=await call(env,'create_visual_map',{...args('with-image'),nodes:refNodes});assert.equal((await call(env,'get_visual_map',{mapId:r.mapId})).nodes.filter(n=>n.imageAssetId).length,3);await assert.rejects(call(env,'create_visual_map',{...args('wrong-owner'),nodes:refNodes},'bob'),/authorized stored image/);});

test('cross-map submap cycle rejected and delete soft-preserves other data',async()=>{const env=fixture();const child=await call(env,'create_visual_map',{...args('child'),title:'Child'});const main=await call(env,'create_visual_map',{...args('main'),nodes:[{id:'root',label:'Parent',childMapId:child.mapId}],edges:[]});await assert.rejects(call(env,'patch_visual_map',{operationId:'cycle',mapId:child.mapId,expectedRevision:1,changes:[{op:'update_node',nodeId:'root',fields:{childMapId:main.mapId}}]}),/submap cycle/);const deleted=await call(env,'delete_visual_map',{operationId:'delete',mapId:main.mapId,expectedRevision:1});assert.equal(deleted.deleted,true);assert.deepEqual(await call(env,'delete_visual_map',{operationId:'delete',mapId:main.mapId,expectedRevision:1}),deleted);assert.equal((await call(env,'list_visual_maps')).maps.length,1);assert.equal((await call(env,'get_visual_map',{mapId:child.mapId})).title,'Child');});

test('renderer escapes model text and keeps learn/quick review distinct',()=>{const map={id:'x',title:'<script>alert(1)</script>',layout:'mindmap',nodes:[{id:'root',label:'<img onerror=alert(1)>',summary:'Secret answer',detail:'Details',imageAssetId:null,source:null},{id:'child',parentId:'root',label:'Child',summary:'More'}],edges:[]};const a=visualMapReader(map,{mode:'quick_review',openNodes:new Set(['root']),selectedId:'root'});assert(!a.includes('<script>'));assert(!a.includes('<img onerror='));assert(!a.includes('Secret answer'));assert(a.includes('Tampilkan penjelasan'));const b=visualMapReader(map,{mode:'learn',openNodes:new Set(['root']),selectedId:'root'});assert(b.includes('Secret answer'));assert(visualMapLibrary({maps:[{id:'1',title:'<svg/onload=bad>',layout:'mindmap',nodeCount:2}]}).includes('&lt;svg/onload=bad&gt;'));});

test('HTTP API and MCP registry expose the same new Visual Map operations',async()=>{
 const env=fixture();env.TRUSTED_SITES_PROXY='true';const {default:worker}=await import('../worker/index.js');
 const api=async(path,method='GET',data=null,owner='alice')=>{const headers={'oai-authenticated-user-id':owner};if(data)headers['content-type']='application/json';const r=await worker.fetch(new Request('https://noodl.example'+path,{method,headers,body:data?JSON.stringify(data):undefined}),env,{});return {status:r.status,json:await r.json()};};
 const wrong=await worker.fetch(new Request('https://noodl.example/api/visual-maps'),{...env,TRUSTED_SITES_PROXY:'false'},{});assert.equal(wrong.status,401);
 const created=await api('/api/visual-maps','POST',args('api-map'));assert.equal(created.status,201);
 const id=created.json.mapId;const own=await api('/api/visual-maps/'+id);assert.equal(own.json.nodes.length,3);
 assert.equal((await api('/api/visual-maps/'+id,'GET',null,'bob')).status,404);
 const body=await api('/api/visual-maps');assert.equal(body.json.visualMaps[0].id,id);
 const rpc=await api('/mcp','POST',{jsonrpc:'2.0',id:1,method:'tools/list',params:{}});assert.equal(rpc.status,200);const tools=rpc.json.result.tools;assert(tools.some(t=>t.name==='create_visual_map'));assert(tools.some(t=>t.name==='patch_visual_map'));const declared=tools.find(t=>t.name==='create_visual_map');assert.deepEqual(declared.inputSchema.properties.layout.enum,['mindmap','flowchart','comparison']);
});

test('revisions changing between read and atomic write cannot corrupt map',async()=>{
 const env=fixture();const created=await call(env,'create_visual_map',args('concurrent'));
 const realBatch=env.DB.batch;env.DB.batch=async statements=>{env.DB.batch=realBatch;env.sqlite.prepare('UPDATE visual_maps SET revision=revision+1 WHERE id=?').run(created.mapId);return realBatch(statements);};
 await assert.rejects(call(env,'patch_visual_map',{mapId:created.mapId,operationId:'race',expectedRevision:1,changes:[{op:'set_title',title:'Should not happen'}]}),/revision changed/i);
 const result=await call(env,'get_visual_map',{mapId:created.mapId});assert.equal(result.title,'Study map');assert.equal(result.revision,2);
});

test('Visual Map folder create is idempotent and rejects altered operation IDs',async()=>{
 const env=fixture(),first={operationId:'folder-op',name:'Pathophysiology'};
 const a=await call(env,'create_visual_map_folder',first),b=await call(env,'create_visual_map_folder',first);assert.deepEqual(a,b);
 await assert.rejects(call(env,'create_visual_map_folder',{...first,name:'Other'}),/reused/);
 assert.equal((await call(env,'list_visual_map_folders')).folders.length,1);
});


test('a missing image required only for one node is visibly marked without harming plain nodes',()=>{const map={id:'draft',title:'Image-dependent area',layout:'comparison',nodes:[{id:'root',label:'Topic'},{id:'image',label:'Identify structure',parentId:'root',imageRequirement:'required_for_node'},{id:'text',label:'Text concept',parentId:'root',imageRequirement:'none'}],edges:[]};const image=visualMapReader(map,{mode:'learn',selectedId:'image'});assert(image.includes('Gambar inti simpul ini belum tersedia'));const text=visualMapReader(map,{mode:'learn',selectedId:'text'});assert(!text.includes('Gambar inti simpul ini belum tersedia'));});

test('large canvas accepts deep graphs, native Mermaid and coordinate updates across storage parts',async()=>{
 const env=fixture(),nodes=Array.from({length:160},(_,i)=>({id:'n'+i,label:'Node '+i,detail:'🌎'.repeat(650),parentId:i?'n'+(i-1):null}));
 nodes[0].mermaid='sequenceDiagram\n A->>B: Kirim';
 const edges=nodes.slice(1).map(n=>({from:'n0',to:n.id}));
 const created=await call(env,'create_visual_map',{...args(),nodes,edges});
 const mapId=created.mapId,changes=nodes.map((n,i)=>({op:'update_node',nodeId:n.id,fields:{position:{x:-i*500,y:i*800}}}));
 await call(env,'patch_visual_map',{mapId,expectedRevision:1,operationId:'move',changes});
 const saved=await call(env,'get_visual_map',{mapId});assert.equal(saved.nodes.length,160);assert.equal(saved.nodes[0].mermaid,nodes[0].mermaid);assert.deepEqual(saved.nodes[159].position,{x:-79500,y:127200});assert.equal(saved.nodes[159].detail,nodes[159].detail);
 assert.equal((await call(env,'list_visual_maps')).maps[0].nodeCount,160);
 await call(env,'patch_visual_map',{mapId,expectedRevision:2,operationId:'auto',changes:[{op:'update_node',nodeId:'n0',fields:{position:null,mermaid:null}}]});
 const root=(await call(env,'get_visual_map',{mapId})).nodes[0];assert.equal(root.position,undefined);assert.equal(root.mermaid,undefined);
});
