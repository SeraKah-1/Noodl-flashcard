#!/usr/bin/env python3
"""End-to-end browser regression for multi-question pages; local saves and cloud backend are separately tested."""
import asyncio
from pathlib import Path
from playwright.async_api import async_playwright
ROOT=Path(__file__).resolve().parents[1]
HTML=(ROOT/'public/index.html').read_text().replace('<link rel="stylesheet" href="/styles.css" />','').replace('<script type="module" src="/app.js"></script>','')
CSS=(ROOT/'public/styles.css').read_text().split('\n',1)[1]
SHARED=(ROOT/'shared/logic.js').read_text().replace('export ','')+'\n'+(ROOT/'shared/mediaPolicy.js').read_text().replace('export ','')+'\n'+(ROOT/'public/visualMapsView.js').read_text().replace('export ','')
APP=(ROOT/'public/app.js').read_text().replace("import {visualMapLibrary,visualMapReader} from '/visualMapsView.js';",'').replace("import {CardClock,dueClues,dragRating,replayReviews,isProcedureDeck,orderedProcedureCards,backPagesFor,nextBackPage} from '/shared/logic.js';",'').replace("import {mediaRequirementOf,frontImageIds,knownFrontMediaReady} from '/shared/mediaPolicy.js';",'')
APP=APP.replace(' return localQuizCall(name,args);'," if(name==='answer')await new Promise(resolve=>setTimeout(resolve,60)); return localQuizCall(name,args);",1)
INIT='''state.initialized=true;state.backend='local';state.ownerId='local';state.decks=[demoDeck()];state.folders=[];state.reviews=[];const first=demoQuiz();first.questions=Array.from({length:61},(_,i)=>({ ...first.questions[0], id:'dq-batch-'+(i+1), stem:'Soal panjang nomor '+(i+1)+'. '+('Kalimat contoh untuk uji scroll. '.repeat(8)), clue:i===0?'Bandingkan angka sebelum menjawab.':undefined }));state.quizzes=[first];state.quizFolders=[];state.quizAttempts=[];state.quizHistoryRecords=[];window.__batchTestState=state;renderStatus();render();'''
async def test(browser,width,height):
    context=await browser.new_context(viewport={'width':width,'height':height},is_mobile=width<500,has_touch=width<500)
    page=await context.new_page();errors=[];page.on('pageerror',lambda err:errors.append(str(err)))
    await page.set_content(HTML);await page.add_style_tag(content=CSS)
    await page.add_script_tag(content="let _uuid=0;Object.defineProperty(window.crypto,'randomUUID',{configurable:true,value:()=>('00000000-0000-4000-8000-'+String(++_uuid).padStart(12,'0'))});")
    await page.add_script_tag(type='module',content=SHARED+'\n'+APP.replace('void initialize();',INIT))
    await page.locator('.dock [data-nav="quiz"]').click();await page.locator('[data-quiz-action="start"]').click()
    assert await page.locator('.quiz-batch-question').count()==20
    assert await page.locator('.quiz-stem').count()==20
    assert await page.locator('.quiz-option').count()==80
    assert await page.locator('.quiz-explanation').count()==0
    assert await page.locator('.quiz-batch-question[data-question-index="0"] .quiz-clue').count()==1
    assert 'Halaman 1 / 4' in await page.locator('.quiz-batch-toolbar').inner_text()
    await page.locator('[data-question-index="0"] .quiz-option').nth(1).click()
    first=page.locator('[data-question-index="0"]');assert await first.locator('.quiz-option.selected').count()==1
    # Multiple consecutive answers do not disable/replace the entire quiz page.
    for n in range(1,6):await page.locator(f'.quiz-batch-question[data-question-index="{n}"] .quiz-option').nth(1).click()
    await page.wait_for_function("window.__batchTestState.quizPendingActions.length===0")
    assert '6 / 61 terjawab' in await page.locator('[data-quiz-counter]').inner_text()
    await page.locator('.quiz-batch-question[data-question-index="2"]').scroll_into_view_if_needed()
    await page.screenshot(path=f'/tmp/noodl-v0.13.1-scroll-{width}.png',full_page=False)
    assert await page.locator('.quiz-batch-question').count()==20
    await page.locator('.quiz-index-drawer summary').click()
    await page.locator('[data-quiz-action="jump"][data-index="34"]').click()
    assert await page.locator('.quiz-batch-question').count()==20
    assert await page.locator('[data-question-index="34"]').count()==1
    await page.locator('[data-question-index="34"] .quiz-option').first.click()
    await page.wait_for_function("window.__batchTestState.quizPendingActions.length===0")
    await page.select_option('#quizBatchSize','10')
    assert await page.locator('.quiz-batch-question').count()==10
    assert await page.locator('[data-question-index="34"]').count()==1
    await page.locator('[data-quiz-action="next-unanswered"]').click()
    assert await page.locator('[data-question-index="35"]').count()==1
    # Leaving and reopening preserves all saved responses.
    await page.locator('[data-quiz-action="leave"]').click()
    await page.locator('[data-quiz-action="resume"]').click()
    assert await page.evaluate("window.__batchTestState.quizIndex") == 34
    top = await page.locator('#quiz-question-35').evaluate('(el)=>el.getBoundingClientRect().top')
    assert 0 <= top < height / 2, (width, height, top)
    assert '7 / 61 terjawab' in await page.locator('[data-quiz-counter]').inner_text()
    await page.locator('.quiz-index-drawer summary').click()
    await page.locator('[data-quiz-action="jump"][data-index="0"]').click()
    assert await page.locator('[data-question-index="0"] .quiz-option.selected').count()==1
    # Submit after queued writes, never expose keys until submitted.
    page.once('dialog',lambda dlg:asyncio.create_task(dlg.accept()))
    await page.locator('[data-quiz-action="submit"]').click()
    await page.locator('.quiz-result-score').wait_for()
    assert await page.locator('.quiz-analysis').count()==20
    assert await page.locator('[data-quiz-action="result-next"]').count()==1
    await page.locator('[data-quiz-action="history"]').first.click()
    assert await page.locator('.quiz-history-row').count()==1
    assert not errors, errors
    await page.screenshot(path=f'/tmp/noodl-v0.13.1-batch-{width}.png',full_page=False)
    print(f'PASS {width}x{height}: 61 questions, 20/10 page sizes, 7 saved answers, jump, resume, submit, history')
    await context.close()
async def main():
    async with async_playwright() as playwright:
        browser=await playwright.chromium.launch(headless=True,executable_path='/usr/bin/chromium',args=['--no-sandbox'])
        for width,height in [(1366,900),(390,844),(320,568)]:await test(browser,width,height)
        await browser.close()
if __name__=='__main__':asyncio.run(main())
