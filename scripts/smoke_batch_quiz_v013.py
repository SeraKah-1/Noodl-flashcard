#!/usr/bin/env python3
"""Real Chromium click test for v0.13 quiz UI in local mode; cloud tests use SQLite.
No assertion that live plugin/server is deployed.
"""
import asyncio
from pathlib import Path
from playwright.async_api import async_playwright
ROOT=Path(__file__).resolve().parents[1]
HTML=(ROOT/'public/index.html').read_text().replace('<link rel="stylesheet" href="/styles.css" />','').replace('<script type="module" src="/app.js"></script>','')
CSS=(ROOT/'public/styles.css').read_text().split('\n',1)[1] # No external font network during test
SHARED=(ROOT/'shared/logic.js').read_text().replace('export ','')+'\n'+(ROOT/'shared/mediaPolicy.js').read_text().replace('export ','')+'\n'+(ROOT/'public/visualMapsView.js').read_text().replace('export ','')
APP=(ROOT/'public/app.js').read_text().replace("import {visualMapLibrary,visualMapReader} from '/visualMapsView.js';",'').replace("import {CardClock,dueClues,dragRating,replayReviews,isProcedureDeck,orderedProcedureCards,backPagesFor,nextBackPage} from '/shared/logic.js';",'').replace("import {mediaRequirementOf,frontImageIds,knownFrontMediaReady} from '/shared/mediaPolicy.js';",'')
INIT="state.initialized=true;state.backend='local';state.ownerId='local';state.decks=[demoDeck()];state.folders=[];state.reviews=[];state.quizzes=[demoQuiz()];state.quizFolders=[];state.quizAttempts=[];state.quizHistoryRecords=[];renderStatus();render();"
async def run(browser,width,height):
 ctx=await browser.new_context(viewport={'width':width,'height':height},is_mobile=width<500,has_touch=width<500)
 page=await ctx.new_page();errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
 await page.set_content(HTML);await page.add_style_tag(content=CSS)
 await page.add_script_tag(content="let _uuid=0;Object.defineProperty(window.crypto,'randomUUID',{configurable:true,value:()=>('00000000-0000-4000-8000-'+String(++_uuid).padStart(12,'0'))});")
 await page.add_script_tag(type='module',content=SHARED+'\n'+APP.replace('void initialize();',INIT))
 await page.locator('.dock [data-nav="quiz"]').click()
 assert 'Batch Quiz' in await page.locator('.page-title').inner_text()
 assert await page.locator('.dock [data-nav="quiz"]').count()==1
 assert await page.locator('[data-quiz-action="start"]').count()==1
 # Folder creation and navigation independent of flashcards.
 await page.locator('[data-quiz-action="folder-create"]').click()
 await page.locator('#quizFolderName').fill('Ujian Blok 9')
 await page.locator('#quizFolderForm button[type="submit"]').click()
 assert await page.locator('[data-quiz-action="folder-open"][data-id]').count()>=1
 await page.wait_for_timeout(350)
 await page.screenshot(path=f'/tmp/noodl-v0.13-quiz-library-{width}.png',full_page=True)
 await page.locator('[data-quiz-action="start"]').click()
 assert 'Soal 1 / 3' in await page.locator('.session-sub').inner_text()
 assert await page.locator('.quiz-option').count()==4 or await page.locator('.quiz-option').count()==3
 assert await page.locator('.quiz-explanation').count()==0, 'Do not leak explanation before submit'
 await page.locator('.quiz-option').first.click()
 assert await page.locator('.quiz-option.selected').count()==1
 await page.locator('[data-quiz-action="flag"]').click()
 assert 'Ditandai' in await page.locator('.quiz-flag').inner_text()
 await page.locator('[data-quiz-action="next"]').click()
 assert 'Soal 2 / 3' in await page.locator('.session-sub').inner_text()
 # Back should preserve a draft.
 await page.locator('[data-quiz-action="leave"]').click()
 await page.locator('[data-quiz-action="resume"]').click()
 assert await page.locator('.quiz-option.selected').count() in [0,1]
 await page.locator('[data-quiz-action="jump"][data-index="0"]').click()
 assert await page.locator('.quiz-option.selected').count()==1
 await page.locator('[data-quiz-action="jump"][data-index="2"]').click()
 await page.wait_for_timeout(350)
 await page.screenshot(path=f'/tmp/noodl-v0.13-quiz-player-{width}.png',full_page=True)
 # Unanswered allowed only after explicit confirmation.
 page.once('dialog',lambda dlg: asyncio.create_task(dlg.accept()))
 await page.locator('[data-quiz-action="submit"]').click()
 await page.locator('.quiz-result-score').wait_for()
 assert await page.locator('.quiz-analysis').count()==3
 assert await page.locator('.quiz-analysis .quiz-explanation').count()==3
 await page.wait_for_timeout(350)
 await page.screenshot(path=f'/tmp/noodl-v0.13-quiz-result-{width}.png',full_page=True)
 await page.locator('[data-quiz-action="history"]').first.click()
 assert await page.locator('.quiz-history-row').count()==1
 await page.locator('[data-quiz-action="view-attempt"]').click()
 assert await page.locator('.quiz-analysis').count()==3
 assert not errors,errors
 print(f'PASS quiz UI {width}x{height}, 3 questions, folder, save/continue, submission, results, history')
 await ctx.close()
async def main():
 async with async_playwright() as p:
  browser=await p.chromium.launch(headless=True,executable_path='/usr/bin/chromium',args=['--no-sandbox'])
  for dims in [(1366,900),(390,844),(320,568)]:await run(browser,*dims)
  await browser.close()
if __name__=='__main__':asyncio.run(main())
