mermaid.initialize({startOnLoad:false,securityLevel:'strict',maxTextSize:24000,maxEdges:500,htmlLabels:false,flowchart:{htmlLabels:false,useMaxWidth:false}});
let sequence=0;
window.addEventListener('message',async event=>{
 if(event.source!==parent)return;const raw=event.data,source=typeof raw==='string'?raw:raw?.source,id=raw?.id;
 if(typeof source!=='string')return;
 try{
  if(source.length>24000||/^\s*---|%%\s*\{|<\s*\/?\s*(?:script|iframe|img|object|embed)\b|^\s*click\s/im.test(source))throw Error('Unsafe or oversized Mermaid source');
  await mermaid.parse(source);const result=await mermaid.render('nativeGraph'+(++sequence),source);
  const svg=new DOMParser().parseFromString(result.svg,'image/svg+xml').documentElement,box=svg.getAttribute('viewBox').trim().split(/[ ,]+/).map(Number);
  parent.postMessage({id,svg:result.svg,width:box[2],height:box[3]},'*');
 }catch(error){parent.postMessage({id,error:String(error.message||error).slice(0,500)},'*');}
});