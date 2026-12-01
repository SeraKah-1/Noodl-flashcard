/* Classic worker; local pinned ELK bundle, no network services. */
importScripts('/vendor/elk-0.11.1.js');
self.onmessage=async e=>{try{const engine=new self.ELK();const graph=await engine.layout(e.data);self.postMessage({graph});}catch(err){self.postMessage({error:String(err.message||err)});}};
