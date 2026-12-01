window.addEventListener('message',async event=>{
 if(event.source!==parent||typeof event.data!=='string')return;
 try{
  mermaid.initialize({startOnLoad:false,securityLevel:'strict',maxTextSize:Number.MAX_SAFE_INTEGER,maxEdges:Number.MAX_SAFE_INTEGER,htmlLabels:false,flowchart:{htmlLabels:false,useMaxWidth:false}});
  const result=await mermaid.render('nativeGraph',event.data);
  const svg=new DOMParser().parseFromString(result.svg,'image/svg+xml').documentElement;
  const box=svg.getAttribute('viewBox').trim().split(/[ ,]+/).map(Number);
  parent.postMessage({svg:result.svg,width:box[2],height:box[3]},'*');
 }catch(error){parent.postMessage({error:String(error.message||error)},'*');}
});
