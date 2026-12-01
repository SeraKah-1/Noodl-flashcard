const VERSION='noodl-v0.19-spatial-r3';
const SHELL=['/','/index.html','/styles.css','/canvas.css','/canvasView.js','/elkLayout.js','/vendor/elk-api-0.11.1.js','/vendor/elk-worker-0.11.1.js','/stickyView.js','/shared/stickyLogic.js','/canvasRenderer.js','/canvasJournal.js','/shared/canvasLogic.js','/mermaid-render.html','/mermaid-render.js','/vendor/svg-pan-zoom-3.6.2.min.js','/vendor/mermaid-10.9.6.min.js','/app.js','/shared/logic.js','/shared/mediaPolicy.js','/manifest.webmanifest','/shared.html','/shared.js','/shared.css'];
self.addEventListener('install',event=>event.waitUntil(caches.open(VERSION).then(c=>c.addAll(SHELL)).then(()=>self.skipWaiting())));
self.addEventListener('activate',event=>event.waitUntil(Promise.all([caches.keys().then(keys=>Promise.all(keys.filter(k=>k!==VERSION).map(k=>caches.delete(k)))),self.clients.claim()])));
self.addEventListener('fetch',event=>{
 const req=event.request,url=new URL(req.url);
 if(req.method!=='GET'||url.origin!==self.location.origin||url.pathname.startsWith('/api/')||url.pathname.startsWith('/s/')||url.pathname==='/mcp')return;
 if(!SHELL.includes(url.pathname))return;
 event.respondWith(caches.match(req).then(cached=>cached||fetch(req).then(resp=>{if(resp.ok)caches.open(VERSION).then(c=>c.put(req,resp.clone()));return resp;})));
});
