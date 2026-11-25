#!/usr/bin/env python3
"""Playwright public read-only viewer with intercepted HTTP fixtures (no deployment)."""
import asyncio,json
from pathlib import Path
from playwright.async_api import async_playwright
ROOT=Path(__file__).resolve().parents[1]
HTML=(ROOT/'public/shared.html').read_text()
CSS=(ROOT/'public/shared.css').read_text()
JS=(ROOT/'public/shared.js').read_text()
TOKEN='a'*64
DATA={'deck':{'title':'Tilik OSCE — DEMO','description':'Contoh materi, bukan prosedur resmi.','revision':2,'updatedAt':'2026-11-25T00:00:00.000Z','cards':[{'id':'c1','front':[{'type':'text','text':'<img src=x onerror=alert(1)> Apa langkah pertama?' }],'back':[{'type':'text','text':'Lakukan persiapan sesuai tilik resmi.'}],'backPages':[{'title':'Langkah berikutnya','blocks':[{'type':'text','text':'Pembahasan bertahap di Deep Card'}]}]}]}}
async def main():
 async with async_playwright() as p:
  browser=await p.chromium.launch(headless=True,executable_path='/usr/bin/chromium',args=['--no-sandbox'])
  for width,height in [(1366,900),(390,844)]:
   page=await browser.new_page(viewport={'width':width,'height':height})
   errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
   await page.set_content(HTML.replace('<link rel="stylesheet" href="/shared.css">','').replace('<script defer src="/shared.js"></script>',''))
   await page.add_style_tag(content=CSS)
   await page.add_script_tag(content='window._fixture='+json.dumps(DATA,ensure_ascii=False)+';')
   boot=JS.replace("const token=location.pathname.match(/^\/s\/([0-9a-f]{64})\/?$/i)?.[1];",f"const token='{TOKEN}';")
   boot=boot.replace("fetch(`/s/${token}/deck`,{cache:'no-store',credentials:'omit'})", "Promise.resolve({ok:true,json:async()=>window._fixture})")
   await page.add_script_tag(content=boot)
   await page.locator('article.card').wait_for()
   assert await page.locator('#deckTitle').inner_text()=='Tilik OSCE — DEMO'
   assert await page.locator('article.card').count()==1
   assert await page.locator('img[src=x]').count()==0,'XSS markup must be rendered as text, not HTML'
   assert '<img src=x' in await page.locator('article.card').inner_text()
   assert not await page.locator('.answer').is_visible()
   await page.locator('button.reveal').click()
   assert await page.locator('.answer').is_visible()
   assert 'Pembahasan bertahap' in await page.locator('article.card').inner_text()
   await page.locator('#refreshShared').click()
   assert 'revisi 2' in (await page.locator('#status').inner_text())
   assert errors==[],errors
   await page.screenshot(path=f'/mnt/data/noodl-v0.12-public-viewer-{width}.png',full_page=True)
   print('PASS shared viewer',width,height,'read-only, no XSS, reveal, refresh')
   await page.close()
  await browser.close()
if __name__=='__main__':asyncio.run(main())
