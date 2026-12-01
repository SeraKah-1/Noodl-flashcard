let library, serial=0, active;
const cameras=new WeakMap(), diagrams=new WeakMap();
const NS='http://www.w3.org/2000/svg';
const mermaidUrl=new URL('./vendor/mermaid-10.9.6.min.js',import.meta.url).href;
function script(src){
 return new Promise((resolve,reject)=>{
  const tag=document.createElement('script');tag.src=src;tag.onload=resolve;
  tag.onerror=()=>{tag.remove();reject(Error('Pustaka viewer gagal dimuat'));};
  document.head.append(tag);
 });
}
function loadViewer(){
 return library??=Promise.all([script(mermaidUrl),script(new URL('./vendor/svg-pan-zoom-3.6.2.min.js',import.meta.url))]).then(()=>{
  window.mermaid.initialize({startOnLoad:false,securityLevel:'strict',maxTextSize:Number.MAX_SAFE_INTEGER,maxEdges:Number.MAX_SAFE_INTEGER,flowchart:{htmlLabels:false,useMaxWidth:false}});
 }).catch(error=>{library=null;throw error;});
}
function label(value){
 return Array.from(value,c=>/[\p{L}\p{N} ]/u.test(c)?c:'#'+c.codePointAt(0)+';').join('');
}
function diagram(map){
 const ids=new Map(map.nodes.map((node,i)=>[node.id,'n'+i]));
 const lines=['flowchart '+(map.layout==='flowchart'?'TD':'LR')];
 for(const node of map.nodes) lines.push(ids.get(node.id)+'["'+label(node.label)+'"]');
 for(const node of map.nodes) if(ids.has(node.parentId)) lines.push(ids.get(node.parentId)+' --> '+ids.get(node.id));
 for(const edge of map.edges||[]) if(ids.has(edge.from)&&ids.has(edge.to))
  lines.push(ids.get(edge.from)+' -->'+(edge.label?'|"'+label(edge.label)+'"|':'')+' '+ids.get(edge.to));
 return lines.join('\n');
}
// Render authored Mermaid in an isolated document. Only inert SVG images enter the host.
function renderBlock(source){
 return new Promise((resolve,reject)=>{
  const frame=document.createElement('iframe');
  frame.setAttribute('sandbox','allow-scripts');
  frame.style.cssText='position:absolute;left:-100000px;width:1200px;height:800px;border:0';
  frame.src=new URL('./mermaid-render.html',import.meta.url);
  function finish(error,data){clearTimeout(timer);window.removeEventListener('message',receive);frame.remove();error?reject(error):resolve(data);}
  function receive(event){if(event.source!==frame.contentWindow)return;const data=event.data;
   if(data?.error||!(data?.width>0&&data?.height>0))finish(Error(data?.error||'Ukuran diagram tidak valid'));
   else finish(null,data);
  }
  const timer=setTimeout(()=>finish(Error('Mermaid terlalu lama merender diagram')),120000);
  window.addEventListener('message',receive);
  frame.onload=()=>frame.contentWindow.postMessage(source,'*');
  document.body.append(frame);
 });
}
async function graph(map){
 const result=await window.mermaid.render('vmGraph'+(++serial),diagram(map));
 const blocks=new Map();
 for(const node of map.nodes)if(node.mermaid)blocks.set(node.id,await renderBlock(node.mermaid));
 return {svg:result.svg,blocks};
}
function applyLayout(svg,map,blocks,selected){
 const centers=new Map();
 const groups=Array.from(svg.querySelectorAll('g.node'));
 let spacingX=1,spacingY=1;
 for(const block of blocks.values()){
  spacingX=Math.max(spacingX,1+block.width/50);spacingY=Math.max(spacingY,1+block.height/50);
 }
 for(const group of groups){
  const index=Number(group.id.match(/-n(\d+)-/)?.[1]),node=map.nodes[index];if(!node)continue;
  const t=group.transform.baseVal.consolidate().matrix;
  const x=node.position?.x??t.e*spacingX,y=node.position?.y??t.f*spacingY;
  const block=blocks.get(node.id);
  if(block){
   const img=document.createElementNS(NS,'image');
   img.setAttribute('href','data:image/svg+xml;charset=utf-8,'+encodeURIComponent(block.svg));
   for(const [key,value] of Object.entries({width:block.width,height:block.height,x:-block.width/2,y:-block.height/2}))img.setAttribute(key,value);
   group.replaceChildren(img);
  }
  group.setAttribute('transform','translate('+x+' '+y+')');
  const bounds=group.getBBox();centers.set('n'+index,{x,y,w:bounds.width,h:bounds.height,changed:!!node.position||blocks.size>0});
  group.dataset.vm='select';group.dataset.id=node.id;group.setAttribute('role','button');group.setAttribute('aria-label',node.label);
  group.setAttribute('tabindex','0');group.classList.toggle('vm-picked',node.id===selected);
  group.onkeydown=e=>{if(['Enter',' '].includes(e.key)){e.preventDefault();group.dispatchEvent(new MouseEvent('click',{bubbles:true}));}};
 }
 const labels=svg.querySelectorAll('g.edgeLabels > g.edgeLabel');
 svg.querySelectorAll('path.flowchart-link').forEach((path,index)=>{
  const match=path.id.match(/^L-(n\d+)-(n\d+)-/);if(!match)return;
  const a=centers.get(match[1]),b=centers.get(match[2]);if(!a?.changed&&!b?.changed)return;
  const dx=b.x-a.x,dy=b.y-a.y;
  const boundary=p=>Math.min(dx?p.w/2/Math.abs(dx):Infinity,dy?p.h/2/Math.abs(dy):Infinity,.5);
  const u=boundary(a),v=boundary(b);
  path.setAttribute('d',`M${a.x+dx*u},${a.y+dy*u} L${b.x-dx*v},${b.y-dy*v}`);
  labels[index]?.setAttribute('transform',`translate(${(a.x+b.x)/2} ${(a.y+b.y)/2})`);
 });
}
export async function mountViewer(host,map,selected){
 await loadViewer();if(!host.isConnected)return;
 if(!diagrams.has(map))diagrams.set(map,graph(map));
 let rendered;try{rendered=await diagrams.get(map);}catch(e){diagrams.delete(map);throw e;}
 if(!host.isConnected)return;
 active?.dispose();
 host.innerHTML='<div class="vm-plane"></div>';
 const plane=host.firstElementChild;plane.innerHTML=rendered.svg;
 const svg=plane.firstElementChild;
 svg.style.cssText='width:100%;height:100%;max-width:none';
 applyLayout(svg,map,rendered.blocks,selected);
 // Let the upstream viewer measure the final world bounds, including negative positions.
 svg.removeAttribute('viewBox');
 const viewport=document.createElementNS(NS,'g');viewport.setAttribute('class','svg-pan-zoom_viewport');
 for(const g of Array.from(svg.children))if(g.localName==='g')viewport.append(g);
 svg.append(viewport);
 const viewer=window.svgPanZoom(svg,{controlIconsEnabled:true,fit:true,center:true,minZoom:1e-9,maxZoom:1e9});
 const camera=cameras.get(map);
 if(camera){viewer.zoom(camera.zoom);viewer.pan(camera.pan);}
 const remember=()=>cameras.set(map,{zoom:viewer.getZoom(),pan:viewer.getPan()});
 viewer.setOnUpdatedCTM(remember);
 const resize=new ResizeObserver(()=>viewer.resize());resize.observe(host);
 const observer=new MutationObserver(()=>{if(!host.isConnected)controller.dispose();});
 observer.observe(host.closest('main')||document.body,{childList:true,subtree:true});
 const controller={dispose(){if(active!==controller)return;remember();resize.disconnect();observer.disconnect();viewer.destroy();active=null;}};
 active=controller;
}
