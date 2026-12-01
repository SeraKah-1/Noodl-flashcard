#!/usr/bin/env python3
"""UI smoke: 301-question bank, 250-question range, all-question player, result pages, reset."""
import asyncio
from playwright.async_api import async_playwright
from smoke_batch_scroll_v0131 import HTML,CSS,SHARED,APP

INIT='''state.initialized=true;state.backend='local';state.ownerId='local';state.decks=[demoDeck()];state.folders=[];state.reviews=[];const first=demoQuiz();first.questions=Array.from({length:301},(_,i)=>({...first.questions[0],id:'dq-large-'+(i+1),stem:'Soal '+(i+1)+': '+('Uji bagian ujian besar. '.repeat(4)),clue:i===0?'Gunakan konsep dasar.':undefined}));first.questionCount=301;state.quizzes=[first];state.quizFolders=[];state.quizAttempts=[];state.quizHistoryRecords=[];window.__batchTestState=state;renderStatus();render();'''

async def check(browser,width,height):
    ctx=await browser.new_context(viewport={'width':width,'height':height},is_mobile=width<500,has_touch=width<500)
    page=await ctx.new_page();errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
    await page.set_content(HTML);await page.add_style_tag(content=CSS)
    await page.add_script_tag(content="let _uuid=0;Object.defineProperty(window.crypto,'randomUUID',{configurable:true,value:()=>('00000000-0000-4000-8000-'+String(++_uuid).padStart(12,'0'))});")
    await page.add_script_tag(type='module',content=SHARED+'\n'+APP.replace('void initialize();',INIT))
    await page.locator('.dock [data-nav="quiz"]').click()
    assert await page.locator('.quiz-range-picker').count()==1
    assert await page.locator('.quiz-range-select option').count()==3  # all, 1-250, 251-301
    await page.select_option('.quiz-range-select','all')
    await page.locator('[data-quiz-action="start"]').click()
    assert '0 / 301 terjawab' in await page.locator('[data-quiz-counter]').inner_text()
    assert await page.locator('.quiz-batch-question').count()==20
    assert 'Halaman 1 / 16' in await page.locator('.quiz-batch-toolbar').inner_text()
    for i in range(8):await page.locator(f'[data-question-index="{i}"] .quiz-option').nth(1).click()
    await page.wait_for_function('window.__batchTestState.quizPendingActions.length===0')
    assert '8 / 301 terjawab' in await page.locator('[data-quiz-counter]').inner_text()
    await page.locator('.quiz-index-drawer summary').click()
    await page.locator('[data-quiz-action="jump"][data-index="250"]').click()
    assert await page.locator('[data-question-index="250"]').count()==1
    await page.screenshot(path=f'/tmp/noodl-v0.14-large-player-{width}.png')
    # Submit and verify results render only 20 panels per page, not 301 panels.
    page.once('dialog',lambda d:asyncio.create_task(d.accept()))
    await page.locator('[data-quiz-action="submit"]').click()
    await page.locator('.quiz-result-score').wait_for()
    assert await page.locator('.quiz-analysis').count()==20
    assert 'Halaman 1/16' in await page.locator('.section-heading').last.inner_text()
    await page.locator('[data-quiz-action="result-next"]').click()
    assert 'Halaman 2/16' in await page.locator('.section-heading').last.inner_text()
    await page.screenshot(path=f'/tmp/noodl-v0.14-large-result-{width}.png')
    # Start another attempt covering only question numbers 251-301.
    await page.locator('[data-quiz-action="library"]').first.click()
    await page.select_option('.quiz-range-select','250:51')
    await page.locator('[data-quiz-action="start"]').click()
    assert '0 / 51 terjawab' in await page.locator('[data-quiz-counter]').inner_text()
    assert 'Soal 251:' in await page.locator('.quiz-stem').first.inner_text()
    await page.locator('[data-question-index="0"] .quiz-option').nth(1).click()
    await page.wait_for_function('window.__batchTestState.quizPendingActions.length===0')
    await page.locator('[data-quiz-action="reset"]').click()
    await page.locator('#confirmReset').click()
    await page.locator('#confirmReset').wait_for(state='hidden')
    assert '0 / 51 terjawab' in await page.locator('[data-quiz-counter]').inner_text()
    assert not errors, errors
    print(f'PASS {width}x{height}: 301 bank, 20/page, 301 attempt, results paginated, range 251-301, reset')
    await ctx.close()

async def main():
    async with async_playwright() as p:
        browser=await p.chromium.launch(headless=True,executable_path='/usr/bin/chromium',args=['--no-sandbox'])
        for width,height in [(1366,900),(390,844),(320,568)]:await check(browser,width,height)
        await browser.close()
if __name__=='__main__':asyncio.run(main())
