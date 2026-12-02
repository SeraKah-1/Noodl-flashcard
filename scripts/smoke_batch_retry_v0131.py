#!/usr/bin/env python3
"""Exercise quiz save failure and recovery in the real browser app."""
import asyncio
import os
import subprocess
import urllib.request
from pathlib import Path

from playwright.async_api import async_playwright, expect

ROOT = Path(__file__).resolve().parents[1]
PORT = 3098
BASE = f'http://127.0.0.1:{PORT}'
BANK = {'id': 'bank', 'title': 'Quiz smoke', 'revision': 1, 'questionCount': 1}
ATTEMPT = {
    'attemptId': 'attempt', 'quizId': BANK['id'], 'quizTitle': BANK['title'],
    'status': 'in_progress', 'revision': 1, 'answers': {},
    'questions': [{'id': 'q1', 'stem': 'Berapakah 7 + 5?', 'options': [
        {'id': 'A', 'text': '10'}, {'id': 'B', 'text': '12'},
    ]}],
}


async def scenario(browser, viewport, failure):
    context = await browser.new_context(
        viewport=viewport, is_mobile=viewport['width'] < 500,
        has_touch=viewport['width'] < 500, service_workers='block',
    )
    page = await context.new_page()
    errors, writes = [], []
    page.on('pageerror', lambda error: errors.append(str(error)))

    async def api(route):
        path = route.request.url.removeprefix(BASE)
        snapshot = {'ownerId': 'quiz-smoke', 'quizSets': [BANK], 'quizAttempts': []}
        if path in ['/api/snapshot', '/api/quizzes']:
            await route.fulfill(json=snapshot)
        elif path == '/api/quizzes/start':
            await route.fulfill(json=ATTEMPT)
        elif path == '/api/quizzes/answers':
            payload = route.request.post_data_json
            writes.append(payload)
            if failure in ['manual', 'automatic'] and len(writes) == 1:
                status = 503 if failure == 'automatic' else 400
                await route.fulfill(status=status, json={'error': 'Simulated save failure'})
                return
            saved = [
                {'questionId': answer['questionId'], 'answer': {**answer, 'answeredAt': '2026-01-01T00:00:00Z'}}
                for answer in payload['changes']
            ]
            await route.fulfill(json={'revision': payload['expectedRevision'] + 1, 'answers': saved})
        else:
            await route.fulfill(status=404, json={'error': 'Unexpected API route'})

    await page.route('**/api/**', api)
    await page.goto(BASE + '/#quiz')
    await page.locator('[data-quiz-action="start"]').click()
    await expect(page.locator('.quiz-save-indicator')).to_have_text('Semua jawaban tersimpan')
    local_failure = failure in ('local', 'local-after-save')
    if local_failure:
        await page.evaluate('''(afterSave) => {
            const put = IDBObjectStore.prototype.put;
            let failNext = true;
            IDBObjectStore.prototype.put = function(value, key) {
                const request = put.call(this, value, key);
                const duringSave = afterSave
                    ? value.quizAttempt?.revision === 2 && value.quizPendingActions?.length === 0
                    : value.quizPendingActions?.length > 0;
                if (failNext && key === 'state' && duringSave) {
                    failNext = false;
                    this.transaction.abort();
                }
                return request;
            };
        }''', failure == 'local-after-save')

    choice = page.locator('[data-question-id="q1"] [data-option="B"]')
    await choice.click()
    title = 'Jawaban gagal disimpan' if local_failure else 'Jawaban gagal disinkronkan'
    dialog = page.get_by_role('alertdialog', name=title)
    await expect(dialog).to_be_visible()
    box = await dialog.bounding_box()
    assert abs(box['x'] + box['width'] / 2 - viewport['width'] / 2) < 3
    assert abs(box['y'] + box['height'] / 2 - viewport['height'] / 2) < 3
    submit = page.locator('[data-quiz-action="submit"]')
    await expect(submit).to_be_disabled()
    await expect(choice).to_have_attribute('aria-pressed', 'true')

    if failure == 'automatic':
        await page.keyboard.press('Escape')
        await expect(dialog).to_be_hidden()
    elif failure == 'local':
        assert not writes, 'Cloud write started before local storage recovered'
        await dialog.get_by_role('button', name='Lanjutkan kuis').click()
        await expect(dialog).to_be_hidden()
        await expect(submit).to_be_disabled()
        await page.locator('[data-quiz-action="retry-save"]').click()
    else:
        await dialog.get_by_role('button', name='Ulangi simpan').click()

    await expect(page.locator('.quiz-save-indicator')).to_have_text('Semua jawaban tersimpan')
    await expect(dialog).to_be_hidden()
    await expect(submit).to_be_enabled()
    await expect(choice).to_have_attribute('aria-pressed', 'true')
    assert writes[-1]['changes'][0]['selectedOptionId'] == 'B'
    if local_failure:
        assert len(writes) == 1, writes
    else:
        assert len(writes) == 2 and writes[0] == writes[1], writes
    assert not errors, errors
    print(f'PASS {viewport["width"]}px: {failure} failure and quiz save recovery')
    await context.close()


async def main():
    server = subprocess.Popen(['node', 'scripts/dev.mjs'], cwd=ROOT, env={**os.environ, 'PORT': str(PORT)})
    try:
        for _ in range(100):
            try:
                with urllib.request.urlopen(BASE, timeout=1):
                    break
            except OSError:
                await asyncio.sleep(.1)
        else:
            raise RuntimeError('Quiz preview server did not start')
        async with async_playwright() as p:
            launch = {'headless': True, 'args': ['--no-sandbox', '--disable-dev-shm-usage']}
            if executable := os.getenv('NOODL_CHROMIUM_EXECUTABLE'):
                launch['executable_path'] = executable
            browser = await p.chromium.launch(**launch)
            await scenario(browser, {'width': 390, 'height': 844}, 'manual')
            await scenario(browser, {'width': 1366, 'height': 900}, 'automatic')
            await scenario(browser, {'width': 320, 'height': 568}, 'local')
            await scenario(browser, {'width': 390, 'height': 844}, 'local-after-save')
            await browser.close()
    finally:
        server.terminate()
        server.wait(timeout=10)


if __name__ == '__main__':
    asyncio.run(main())
