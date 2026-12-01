#!/usr/bin/env python3
"""Simulate transient save error and prove answer isn't lost or submitted prematurely."""
import asyncio
from playwright.async_api import async_playwright
from smoke_batch_scroll_v0131 import HTML,CSS,SHARED,APP,INIT
async def main():
 async with async_playwright() as p:
  browser=await p.chromium.launch(headless=True,executable_path='/usr/bin/chromium',args=['--no-sandbox'])
  page=await browser.new_page(viewport={'width':390,'height':844});errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
  await page.set_content(HTML);await page.add_style_tag(content=CSS)
  await page.add_script_tag(content="let _uuid=0;Object.defineProperty(window.crypto,'randomUUID',{configurable:true,value:()=>('00000000-0000-4000-8000-'+String(++_uuid).padStart(12,'0'))});")
  failing=APP.replace("if(name==='answer')await new Promise(resolve=>setTimeout(resolve,60));", "if(name==='answer'){await new Promise(resolve=>setTimeout(resolve,60));if(!window.__failedOnce){window.__failedOnce=true;throw Error('Simulated connection reset')}}",1)
  await page.add_script_tag(type='module',content=SHARED+'\n'+failing.replace('void initialize();',INIT))
  await page.locator('.dock [data-nav="quiz"]').click();await page.locator('[data-quiz-action="start"]').click()
  await page.locator('[data-question-index="0"] .quiz-option').nth(1).click()
  await page.wait_for_function('window.__batchTestState.quizSyncError!==null')
  assert await page.locator('[data-quiz-action="submit"]').is_disabled()
  assert await page.locator('[data-quiz-action="retry-save"]').is_visible()
  assert await page.locator('[data-question-index="0"] .quiz-option.selected').count()==1
  assert await page.evaluate('window.__batchTestState.quizPendingActions.length')==1
  await page.locator('[data-quiz-action="retry-save"]').click()
  await page.wait_for_function('window.__batchTestState.quizPendingActions.length===0')
  assert not await page.locator('[data-quiz-action="submit"]').is_disabled()
  assert '1 / 61 terjawab' in await page.locator('[data-quiz-counter]').inner_text()
  assert not errors,errors
  print('PASS 390x844: transient backend failure blocks submit, preserves selection, retry saves exact answer')
  await browser.close()
if __name__=='__main__':asyncio.run(main())
