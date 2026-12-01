// Mermaid lays out the graph once. The camera moves independently of its bounds.
let library;
let serial = 0;
const cameras = new WeakMap();
const diagrams = new WeakMap();
function loadMermaid(){
 if(!library) library = new Promise((resolve,reject)=>{
  const script=document.createElement('script');
  script.src='/vendor/mermaid-10.9.6.min.js';
  script.onload=()=>{
   window.mermaid.initialize({startOnLoad:false,securityLevel:'strict',flowchart:{htmlLabels:false,useMaxWidth:false}});
   resolve(window.mermaid);
  };
  script.onerror=()=>{library=null;reject(Error('Mermaid gagal dimuat'));};
  document.head.append(script);
 });
 return library;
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
export async function mountViewer(host,map,selectedId){
 const mermaid=await loadMermaid();
 if(!host.isConnected)return;
 if(!diagrams.has(map)) diagrams.set(map,mermaid.render('vmGraph'+(++serial),diagram(map)));
 let result;
 try{result=await diagrams.get(map);}catch(error){diagrams.delete(map);throw error;}
 if(!host.isConnected)return;
 host.innerHTML='<div class="vm-plane"></div><div class="vm-camera"><button aria-label="Perkecil">−</button><button aria-label="Perbesar">+</button><button>Pas peta</button></div>';
 const plane=host.firstElementChild;
 plane.innerHTML=result.svg;
 const svg=plane.firstElementChild,box=svg.viewBox.baseVal;
 svg.style.maxWidth='none';svg.style.width=box.width+'px';svg.style.height=box.height+'px';
 for(const group of svg.querySelectorAll('g.node')){
  const i=Number(group.id.match(/-n(\d+)-/)?.[1]);
  if(!map.nodes[i])continue;
  group.dataset.vm='select';group.dataset.id=map.nodes[i].id;
  group.setAttribute('tabindex','0');group.setAttribute('role','button');
  group.classList.toggle('vm-picked',map.nodes[i].id===selectedId);
  group.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();group.dispatchEvent(new MouseEvent('click',{bubbles:true}));}};
 }
 let camera=cameras.get(map)||{};
 function draw(){plane.style.transform='translate('+camera.x+'px,'+camera.y+'px) scale('+camera.k+')';cameras.set(map,camera);}
 function fit(){camera.k=Math.min(1,(host.clientWidth-32)/box.width,(host.clientHeight-32)/box.height);camera.x=(host.clientWidth-box.width*camera.k)/2;camera.y=(host.clientHeight-box.height*camera.k)/2;draw();}
 function zoom(factor,x,y){const k=Math.max(.015,Math.min(12,camera.k*factor)),ratio=k/camera.k;camera.x=x-(x-camera.x)*ratio;camera.y=y-(y-camera.y)*ratio;camera.k=k;draw();}
 if(camera.k)draw();else fit();
 const buttons=host.lastElementChild.children;
 buttons[0].onclick=()=>zoom(.8,host.clientWidth/2,host.clientHeight/2);
 buttons[1].onclick=()=>zoom(1.25,host.clientWidth/2,host.clientHeight/2);
 buttons[2].onclick=fit;
 host.onwheel=e=>{e.preventDefault();const r=host.getBoundingClientRect();zoom(Math.exp(-e.deltaY*.0015),e.clientX-r.left,e.clientY-r.top);};
 let drag,moved=false;
 host.onpointerdown=e=>{if(e.target.closest('button')||!e.isPrimary)return;moved=false;drag={id:e.pointerId,x:e.clientX,y:e.clientY};};
 host.onpointermove=e=>{if(!drag||e.pointerId!==drag.id)return;const dx=e.clientX-drag.x,dy=e.clientY-drag.y;if(!moved&&Math.hypot(dx,dy)<4)return;moved=true;host.setPointerCapture(e.pointerId);camera.x+=dx;camera.y+=dy;drag.x=e.clientX;drag.y=e.clientY;draw();};
 host.onpointerup=host.onpointercancel=()=>{drag=null;};
 host.addEventListener('click',e=>{if(moved&&!e.target.closest('button')){e.stopPropagation();moved=false;}},true);
}
