#!/usr/bin/env python3
"""Playwright UI regression, including a mocked trusted embedded host.
Does NOT assert cloud hosting is deployed or recipient links work in production.
"""
import asyncio,json
from pathlib import Path
from playwright.async_api import async_playwright
ROOT=Path(__file__).resolve().parents[1]
HTML=(ROOT/'public/index.html').read_text().replace('<link rel="stylesheet" href="/styles.css" />','').replace('<script type="module" src="/app.js"></script>','')
CSS=(ROOT/'public/styles.css').read_text().split('\n',1)[1]
SHARED=(ROOT/'shared/logic.js').read_text().replace('export ','')+'\n'+(ROOT/'shared/mediaPolicy.js').read_text().replace('export ','')+'\n'+(ROOT/'public/visualMapsView.js').read_text().replace('export ','')
APP=(ROOT/'public/app.js').read_text().replace("import {visualMapLibrary,visualMapReader} from '/visualMapsView.js';",'').replace("function looksEmbedded(){return window.parent!==window||new URLSearchParams(location.search).get('embedded')==='1'}","function looksEmbedded(){return true}").replace("import {CardClock,dueClues,dragRating,replayReviews,isProcedureDeck,orderedProcedureCards,backPagesFor,nextBackPage} from '/shared/logic.js';",'').replace("import {mediaRequirementOf,frontImageIds,knownFrontMediaReady} from '/shared/mediaPolicy.js';",'')
mock="""
let _number=0;
Object.defineProperty(window.crypto,'randomUUID',{configurable:true,value:()=>`00000000-0000-4000-8000-${String(++_number).padStart(12,'0')}`});
window._calls=[];window._links=[];
window.openai={callTool:async(name,args)=>{
 window._calls.push({name,args});
 if(name==='list_deck_shares')return {structuredContent:{shares:window._links}};
 if(name==='create_deck_share'){
  const s={id:'share-1',deckId:args.deckId,deckTitle:'Demo',active:true,expiresAt:'2027-01-01T00:00:00.000Z'};
  window._links=[s];return {structuredContent:{shareId:s.id,url:'https://noodl.example.org/s/'+'a'.repeat(64),expiresAt:s.expiresAt}};
 }
 if(name==='revoke_deck_share'){window._links=[];return {structuredContent:{revoked:true}};}
 if(name==='app_snapshot')return {structuredContent:{ownerId:'alice',decks:window._testDecks,reviews:[],media:[],folders:[],visualBindings:[]}};
 return {isError:true,content:[{type:'text',text:'Unexpected tool '+name}]};
}};
"""
async def run(browser,width,height):
 ctx=await browser.new_context(viewport={'width':width,'height':height},is_mobile=width<500,has_touch=width<500)
 page=await ctx.new_page();errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
 await page.set_content(HTML);await page.add_style_tag(content=CSS)
 await page.add_script_tag(content=mock)
 init="state.initialized=true;state.backend='embedded';state.ownerId='alice';state.decks=[demoDeck()];window._testDecks=state.decks;renderStatus();render();"
 await page.add_script_tag(type='module',content=SHARED+'\n'+APP.replace('void initialize();',init))
 assert await page.locator('#headerRefresh').count()==1
 assert await page.locator('#headerBack').count()==1
 await page.locator('.dock [data-nav="review"]').click()
 await page.locator('[data-start-deck]').first.click()
 assert '1 / 5' in await page.locator('.session-sub').inner_text()
 assert await page.locator('#playerPrevious').is_disabled()
 await page.go_back()
 await page.locator('.page-title').wait_for()
 assert 'Review' in await page.locator('.page-title').inner_text(), 'Browser back should stay in the app'
 await page.locator('[data-start-deck]').first.click()
 await page.locator('#playerFlip').click()
 await page.locator('[data-rating="2"]').click()
 assert '2 / 5' in await page.locator('.session-sub').inner_text()
 assert not await page.locator('#playerPrevious').is_disabled()
 await page.locator('#playerPrevious').click()
 assert '1 / 5' in await page.locator('.session-sub').inner_text()
 await page.locator('#playerFlip').click()
 assert await page.locator('[data-rating]').count()==0, 'Returning to an already-rated card must not duplicate review'
 assert 'sudah dinilai' in (await page.locator('#ratingControls').inner_text()).lower()
 await page.locator('#playerSkip').click()
 assert '2 / 5' in await page.locator('.session-sub').inner_text()
 assert await page.locator('#headerBack').is_enabled()
 await page.locator('#headerBack').click()
 assert await page.locator('.page-title').inner_text()=='Review ◈'
 assert await page.locator('#main').is_visible()
 await page.locator('#headerRefresh').click()
 await page.wait_for_function("window._calls.some(c=>c.name==='app_snapshot')",timeout=4000)
 await page.locator('.dock [data-nav="library"]').click()
 await page.locator('[data-share-deck]').first.click()
 await page.locator('#shareCreate').click()
 assert 'https://noodl.example.org/s/' in await page.locator('#shareLinkValue').input_value()
 await page.locator('[data-revoke-share]').click()
 assert await page.locator('[data-revoke-share]').count()==0
 if width in [1366,390]:
  await page.screenshot(path=f'/tmp/noodl-v0.12-share-{width}.png',full_page=True)
 await page.locator('#shareClose').click()
 assert errors==[],errors
 print('PASS',width,height,'previous no duplicate review, in-app back, refresh, create/revoke link')
 await ctx.close()
async def main():
 async with async_playwright() as p:
  browser=await p.chromium.launch(headless=True,executable_path='/usr/bin/chromium',args=['--no-sandbox'])
  for width,height in [(1366,900),(390,844),(320,568)]:await run(browser,width,height)
  await browser.close()
if __name__=='__main__':asyncio.run(main())
