#!/usr/bin/env python3
"""Chromium interaction smoke test using the same controlled inline harness as older Noodl tests."""
import asyncio
from pathlib import Path
from playwright.async_api import async_playwright
ROOT=Path(__file__).resolve().parent.parent
HTML=(ROOT/'public/index.html').read_text().replace('<link rel="stylesheet" href="/styles.css" />','').replace('<link rel="stylesheet" href="/visual-maps.css" />','').replace('<script type="module" src="/app.js"></script>','')
CSS=(ROOT/'public/styles.css').read_text().split('\n',1)[1]+'\n'+(ROOT/'public/visual-maps.css').read_text()
SHARED=(ROOT/'shared/logic.js').read_text().replace('export ','')+'\n'+(ROOT/'shared/mediaPolicy.js').read_text().replace('export ','')
VISUAL=(ROOT/'public/visualMapsView.js').read_text().replace('export ','')
APP=(ROOT/'public/app.js').read_text().replace("import {visualMapLibrary,visualMapReader} from '/visualMapsView.js';",'').replace("import {CardClock,dueClues,dragRating,replayReviews,isProcedureDeck,orderedProcedureCards,backPagesFor,nextBackPage} from '/shared/logic.js';",'').replace("import {mediaRequirementOf,frontImageIds,knownFrontMediaReady} from '/shared/mediaPolicy.js';",'')
INIT="""state.initialized=true;state.backend='local';state.ownerId='local';state.decks=[demoDeck()];state.folders=[];state.reviews=[];state.quizzes=[demoQuiz()];state.quizFolders=[];state.quizAttempts=[];state.visualMaps=[{id:'demo-map-001',title:'DEMO — Peta asma (konsep)',layout:'mindmap',nodeCount:5,folderId:null,revision:1}];state.visualMapFolders=[];window.__mapTestState=state;window.__mapTestRender=render;renderStatus();render();"""
async def scenario(browser,width,height):
 ctx=await browser.new_context(viewport={'width':width,'height':height},is_mobile=width<500,has_touch=width<500)
 page=await ctx.new_page();errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
 await page.set_content(HTML);await page.add_style_tag(content=CSS)
 await page.add_script_tag(content="let _uuid=0;Object.defineProperty(window.crypto,'randomUUID',{configurable:true,value:()=>('00000000-0000-4000-8000-'+String(++_uuid).padStart(12,'0'))});")
 await page.add_script_tag(type='module',content=SHARED+'\n'+VISUAL+'\n'+APP.replace('void initialize();',INIT))
 await page.locator('.dock [data-nav="visual-maps"]').click()
 await page.locator('.vm-heading h1').wait_for(timeout=8000)
 assert await page.locator('.vm-library-card').count()==1
 await page.locator('.vm-library-card').first.click()
 await page.locator('.vm-node').first.wait_for(timeout=5000)
 assert await page.locator('.vm-node').count()==5
 assert await page.locator('.vm-details').get_by_text('Penyakit saluran napas').count()==1
 await page.locator('[data-vm="mode"][data-value="quick_review"]').click()
 assert await page.locator('.vm-memory-prompt').count()==1
 assert await page.locator('.vm-details').get_by_text('Penyakit saluran napas').count()==0
 await page.locator('[data-vm="reveal"]').click()
 assert await page.locator('.vm-details').get_by_text('Penyakit saluran napas').count()==1
 await page.locator('[data-vm="zoom-in"]').click()
 assert (await page.locator('.vm-zoom').inner_text()).strip().startswith('−\n115%')
 await page.locator('[data-vm-expand="root"]').click()
 assert await page.locator('.vm-node').count()==1
 await page.locator('[data-vm-expand="root"]').click()
 assert await page.locator('.vm-node').count()==5
 await page.locator('.vm-node[data-vm="select"][data-id="gejala"]').click()
 assert await page.locator('.vm-details h2').inner_text()=='Gejala'
 await page.wait_for_timeout(450)
 await page.screenshot(path=str(ROOT.parent/f'noodl-v0.15-visual-maps-{width}.png'),full_page=True)
 assert await page.evaluate('document.documentElement.scrollWidth<=window.innerWidth+2'),f'horizontal document overflow {width}'
 assert not errors,errors
 # Reuse the same semantic data in both other layout renderers.
 await page.evaluate("window.__mapTestState.visualMap.layout='flowchart';window.__mapTestState.visualMode='learn';window.__mapTestRender()")
 assert await page.locator('.vm-flow-card').count()==5
 assert await page.locator('.vm-flow-links').count()==1
 if width==390:
  await page.wait_for_timeout(400)
  await page.screenshot(path=str(ROOT.parent/'noodl-v0.15-visual-flowchart-390.png'),full_page=True)
 await page.evaluate("window.__mapTestState.visualMap.layout='comparison';window.__mapTestRender()")
 assert await page.locator('.vm-compare-card').count()==4
 if width==390:
  await page.wait_for_timeout(400)
  await page.screenshot(path=str(ROOT.parent/'noodl-v0.15-visual-comparison-390.png'),full_page=True)
 await page.locator('[data-vm="back"]').click()
 assert await page.locator('.vm-library-card').count()==1
 if width==390:
  await page.wait_for_timeout(400)
  await page.screenshot(path=str(ROOT.parent/'noodl-v0.15-visual-library-390.png'),full_page=True)
 await ctx.close();print('PASS Visual Maps',width,height)
async def main():
 async with async_playwright() as p:
  browser=await p.chromium.launch(headless=True,executable_path='/usr/bin/chromium',args=['--no-sandbox'])
  for width,height in [(1366,900),(390,844),(320,568)]:await scenario(browser,width,height)
  await browser.close()
if __name__=='__main__':asyncio.run(main())
