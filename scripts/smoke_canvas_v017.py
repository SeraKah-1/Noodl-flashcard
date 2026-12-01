"""Browser smoke test: actual app + local Mermaid, controlled owner API."""
import asyncio, json, subprocess, os, urllib.request
from pathlib import Path
from playwright.async_api import async_playwright
ROOT=Path(__file__).resolve().parent.parent
ID='00000000-0000-4000-8000-000000000001'
IMAGE='00000000-0000-4000-8000-000000000009'
PNG='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jR1sAAAAASUVORK5CYII='
# explicit dictionaries avoid duplicate default keys
def fixture():
 base=dict(x=0,y=0,width=640,height=420,order=0,review=True,locked=False,code='',text='',source='',imageAssetId=None,groupId=None)
 return dict(id=ID,canvasId=ID,title='Canvas smoke',revision=1,blocks=[dict(base,id='m',type='mermaid',title='Overview',code='flowchart TD\nA[Start] --> B[End]'),dict(base,id='n',type='note',title='Extra',text='Detail',x=700,review=False)],edges=[dict(from_='m',to='n',label='related')])
async def scenario(browser,width,height):
 doc=fixture()
 doc['edges'][0]['from']=doc['edges'][0].pop('from_')
 ctx=await browser.new_context(viewport={'width':width,'height':height},has_touch=width<500,is_mobile=width<500)
 page=await ctx.new_page(); errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
 sent=[];reports=[]
 async def api(route):
  p=route.request.url.split('/api/',1)[-1]
  if p=='snapshot': data=dict(ownerId='smoke-'+str(width),decks=[],folders=[],reviews=[],media=[dict(id=IMAGE,status='approved',name='Example image',mime='image/png',dataUrl='data:image/png;base64,'+PNG)],visualBindings=[],quizSets=[],quizFolders=[],quizAttempts=[],canvases=[dict(id=ID,title=doc['title'],revision=doc['revision'],blockCount=2,folderId=None)],canvasFolders=[])
  elif p=='canvases/'+ID: data=doc
  elif p=='canvases/report': reports.append(route.request.post_data_json);data={'recorded':True}
  elif p=='canvases/patch':
   req=route.request.post_data_json;sent.append(req);assert req['expectedRevision']==doc['revision'];doc['revision']+=1
   for op in req['changes']:
    if op['op']=='move_block':
     target=next(b for b in doc['blocks'] if b['id']==op['blockId']);target.update(x=op['x'],y=op['y'])
    elif op['op']=='update_block': next(b for b in doc['blocks'] if b['id']==op['blockId']).update(op['fields'])
    elif op['op']=='add_block': doc['blocks'].append(op['block'])
    elif op['op']=='set_structure':
     for item in op['items']: next(b for b in doc['blocks'] if b['id']==item['id']).update(item)
    elif op['op']=='set_positions':
     for item in op['positions']: next(b for b in doc['blocks'] if b['id']==item['id']).update(item)
   data={'revision':doc['revision']}
  else: data={}
  await route.fulfill(status=200,content_type='application/json',body=json.dumps(data))
 await page.route('**/api/**',api)
 await page.goto('http://127.0.0.1:3097/')
 await page.locator('.dock [data-nav="visual-maps"]').click()
 await page.get_by_role('button',name='Canvas smoke',exact=False).click()
 await page.locator('.cv-root').wait_for()
 assert await page.locator('.cv-root').get_attribute('data-mode')=='learn'
 assert await page.locator('.cv-viewport').evaluate('(el)=>el.getBoundingClientRect().height >= innerHeight * .95')
 assert not await page.locator('.cv-top').evaluate('(el)=>el.getBoundingClientRect().height > 65')
 await page.locator('[data-cv="outline"]').first.click()
 await page.locator('.cv-jump').select_option('m')
 await page.locator('[data-cv="outline"]').first.click()
 await page.locator('.cv-block[data-id="m"] img').wait_for(timeout=35000)
 assert await page.locator('.cv-block[data-id="m"] img').evaluate('(e)=>e.complete && e.naturalWidth>0')
 await page.locator('[data-cv="review"]').click()
 assert await page.locator('.cv-dialog textarea').count()==0
 assert await page.get_by_role('button',name='Next →').is_disabled()
 await page.get_by_role('button',name='Tutup',exact=True).click()
 await page.locator('[data-cv="mode"]').click()
 await page.locator('.cv-block[data-id="m"] header strong').click()
 await page.locator('[data-edit="m"]').click()
 await page.locator('.cv-dialog textarea').fill('flowchart LR\nA[New] --> B[End]')
 await page.locator('.cv-dialog').get_by_text('Valid',exact=True).wait_for(timeout=35000)
 await page.get_by_role('button',name='Simpan source').click()
 await page.wait_for_function("document.querySelector('.cv-status')?.textContent.includes('Tersinkron')")
 assert sent and sent[-1]['changes'][0]['fields']['code'].startswith('flowchart LR')
 await page.get_by_role('button',name='Tutup',exact=True).click()
 await page.locator('[data-cv="undo"]').click()
 await page.wait_for_function("document.querySelector('.cv-status')?.textContent.includes('Tersinkron')")
 assert doc['blocks'][0]['code'].startswith('flowchart TD')
 await page.locator('[data-cv="redo"]').click()
 await page.wait_for_function("document.querySelector('.cv-status')?.textContent.includes('Tersinkron')")
 assert doc['blocks'][0]['code'].startswith('flowchart LR')
 await page.locator('[data-cv="menu"]').click()
 await page.locator('[data-cv="fullscreen"]').click()
 assert await page.locator('.cv-fullscreen').count()==1
 await page.locator('[data-cv="fullscreen"]').click()
 await page.locator('[data-cv="menu"]').click()
 await page.locator('[data-cv="minimap"]').click()
 assert await page.locator('.cv-minimap').is_visible()
 assert reports,'expected actual Mermaid render report'
 await page.locator('[data-cv="add-note"]').click()
 editor=page.locator('.cv-note-editor')
 await editor.get_by_label('Judul',exact=True).fill('ATP sticky')
 await editor.get_by_label('Kategori',exact=True).select_option('mechanism')
 await editor.get_by_label('Tempel ke diagram').select_option('m')
 await editor.get_by_label('1 · Ringkas',exact=True).fill('**ATP** $E=mc^2$')
 await editor.get_by_label('Gambar layer 1 (maks. 4, media tersimpan)',exact=True).select_option(IMAGE)
 await editor.get_by_label('2 · Pahami',exact=True).fill('Mechanism details')
 await editor.get_by_label('3 · Detail',exact=True).fill('Hidden mitochondrial detail')
 await editor.get_by_role('button',name='Simpan sticky').click()
 await page.locator('.cv-dialog').wait_for(state='hidden')
 await page.wait_for_function("document.querySelector('.cv-status')?.textContent.includes('Tersinkron')")
 sticky=page.locator('.cv-sticky').first
 await sticky.wait_for()
 assert await sticky.get_attribute('data-depth')=='0'
 await sticky.get_by_role('button',name='Expand sticky').click()
 await sticky.locator('math').wait_for()
 assert await sticky.locator('.cv-markdown strong').inner_text()=='ATP'
 await sticky.locator('.cv-layer-image img').wait_for()
 assert await sticky.locator('.cv-layer-image img').evaluate('(e)=>e.complete && e.naturalWidth>0')
 assert doc['blocks'][-1]['anchor']['blockId']=='m'
 assert doc['blocks'][-1]['x']>=doc['blocks'][0]['x']+doc['blocks'][0]['width']
 await page.locator('.cv-disclosure').select_option('deep')
 await sticky.locator('[data-level="3"]').wait_for()
 await sticky.get_by_role('button',name='Collapse sticky').click()
 await page.locator('[data-cv="search"]').click()
 await page.locator('.cv-note-search').fill('mitochondrial')
 await page.locator('.cv-note-hit').click()
 assert await page.locator('.cv-dialog').get_by_text('Hidden mitochondrial detail',exact=True).is_visible()
 await page.get_by_role('button',name='Tutup',exact=True).click()
 await page.locator('[data-cv="search"]').click()
 await sticky.locator('header strong').click()
 await sticky.get_by_role('button',name='Edit',exact=True).click()
 await page.locator('.cv-note-editor').get_by_label('Judul',exact=True).fill('Edited sticky')
 await page.locator('.cv-note-editor').get_by_role('button',name='Simpan sticky').click()
 await page.locator('.cv-dialog').wait_for(state='hidden')
 await page.wait_for_function("document.querySelector('.cv-status')?.textContent.includes('Tersinkron')")
 assert doc['blocks'][-1]['title']=='Edited sticky'
 await page.locator('[data-cv="search"]').click()
 await page.locator('.cv-note-search').fill('')
 await page.locator('[data-cv="search"]').click()
 await page.locator('.cv-disclosure').select_option('learn')
 await sticky.locator('[data-level="1"]').wait_for()
 await page.reload()
 await page.locator('.dock [data-nav="visual-maps"]').click()
 await page.get_by_role('button',name='Canvas smoke',exact=False).click()
 await page.locator('.cv-disclosure').wait_for()
 await page.wait_for_function("document.querySelector('.cv-disclosure')?.value==='learn'")
 await page.locator('[data-cv="outline"]').first.click()
 await page.locator('.cv-jump').select_option(doc['blocks'][-1]['id'])
 await page.locator('[data-cv="outline"]').first.click()
 await page.locator('.cv-sticky .cv-layer-image img').wait_for()
 assert await page.locator('.cv-sticky .cv-layer-image img').evaluate('(e)=>e.complete && e.naturalWidth>0')
 await page.locator('[data-cv="mode"]').click()
 page.once('dialog',lambda d:d.accept('Cardiovascular section'))
 await page.locator('[data-cv="add-section"]').click()
 await page.wait_for_function("document.querySelector('.cv-status')?.textContent.includes('Tersinkron')")
 assert doc['blocks'][-1]['section'] is True
 section_id=doc['blocks'][-1]['id']
 result=await page.evaluate("""async ()=>{const {elkSectionLayout}=await import('/elkLayout.js');const base={type:'mermaid',x:0,y:0,width:200,height:120,order:0,locked:false};const blocks=[{...base,id:'section',type:'group',section:true,width:1000,height:800},{...base,id:'c',sectionId:'section'},{...base,id:'a',sectionId:'section'},{...base,id:'b',sectionId:'section'}];const laid=await elkSectionLayout(blocks,'section',[{from:'c',to:'a'},{from:'a',to:'b'}]);return Object.fromEntries(laid.map(n=>[n.id,n.y]));}""")
 assert result['c']<result['a']<result['b'],result
 await page.locator('[data-cv="outline"]').first.click()
 assert await page.locator('.cv-outline-tree').get_by_text('Cardiovascular section',exact=True).is_visible()
 await page.locator('.cv-outline-tree').get_by_text('Overview',exact=True).click()
 if await page.locator('.cv-outline').is_visible(): await page.locator('[data-cv="outline"]').first.click()
 await page.locator('[data-cv="arrange"]').click()
 await page.locator('[data-cv="move-section"]').click()
 await page.locator('.cv-dialog select').select_option(section_id)
 await page.get_by_role('button',name='Pindahkan',exact=True).click()
 await page.wait_for_function("document.querySelector('.cv-status')?.textContent.includes('Tersinkron')")
 assert doc['blocks'][0]['sectionId']==section_id
 assert next(b for b in doc['blocks'] if b.get('display')=='sticky')['sectionId']==section_id
 await page.locator('[data-cv="undo"]').click()
 await page.wait_for_function("document.querySelector('.cv-status')?.textContent.includes('Tersinkron')")
 assert doc['blocks'][0]['sectionId'] is None
 await page.locator('[data-cv="redo"]').click()
 await page.wait_for_function("document.querySelector('.cv-status')?.textContent.includes('Tersinkron')")
 assert doc['blocks'][0]['sectionId']==section_id
 await page.locator('[data-cv="outline"]').first.click()
 await page.locator('.cv-outline-tree').get_by_text('Cardiovascular section',exact=True).click()
 if await page.locator('.cv-outline').is_visible(): await page.locator('[data-cv="outline"]').first.click()
 await page.locator('[data-cv="arrange"]').click()
 await page.locator('[data-cv="layout"]').click()
 await page.get_by_label('Layout preset').select_option('elk')
 await page.get_by_role('button',name='Apply layout').click()
 await page.locator('.cv-dialog').wait_for(state='hidden')
 assert not errors,errors
 await ctx.close();print('PASS real Canvas browser',width,height)
async def main():
 proc=subprocess.Popen(['node','scripts/dev.mjs'],cwd=ROOT,env={**os.environ,'PORT':'3097'})
 try:
  for _ in range(100):
   try:
    with urllib.request.urlopen('http://127.0.0.1:3097/',timeout=1): break
   except OSError: await asyncio.sleep(.1)
  else: raise RuntimeError('dev server did not start')
  async with async_playwright() as p:
   browser=await p.chromium.launch(headless=True,args=['--no-sandbox'])
   for width,height in [(1366,900),(390,844),(320,568)]: await scenario(browser,width,height)
   await browser.close()
 finally:proc.terminate();proc.wait(timeout=10)
if __name__=='__main__': asyncio.run(main())
