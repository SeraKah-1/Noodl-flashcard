window.addEventListener('message',async event=>{
 if(event.source!==parent||typeof event.data!=='string')return;
 try{
  if(event.data.length>24000||/^\s*---|%%\s*\{|<\s*\/?\s*(?:script|iframe|img|object|embed)\b|^\s*click\s/im.test(event.data))throw Error('Unsafe or oversized Mermaid source');
  mermaid.initialize({startOnLoad:false,securityLevel:'strict',maxTextSize:24000,maxEdges:500,htmlLabels:false,flowchart:{htmlLabels:false,useMaxWidth:false}});
  const result=await mermaid.render('nativeGraph',event.data);
  const svg=new DOMParser().parseFromString(result.svg,'image/svg+xml').documentElement;
  const box=svg.getAttribute('viewBox').trim().split(/[ ,]+/).map(Number);
  parent.postMessage({svg:result.svg,width:box[2],height:box[3]},'*');
 }catch(error){parent.postMessage({error:String(error.message||error)},'*');}
});
