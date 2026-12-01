"""Regression test: actual status writer + actual i18n runtime, isolated DOM."""
import json,re,shutil,sys
from pathlib import Path
from playwright.sync_api import sync_playwright
root=Path(sys.argv[1]).resolve() if len(sys.argv)>1 else Path(__file__).resolve().parents[1]
static=root/'static'
app=(static/'app.js').read_text()
source='프로젝트 준비 완료 · 미리보기는 실시간 피아노, MP4 출력 시에만 전체 음원을 생성합니다.'
assert f"message('{source}')" in app
writer=re.search(r'function message\(text,error=false\)\{[^\n]+\}',app).group()
expected={'ko':source,'en':'Project ready · Preview uses real-time piano playback. Full audio is generated only during MP4 export.','ja':'プロジェクトの準備完了 · プレビューはリアルタイムのピアノ再生を使用し、MP4 書き出し時のみ全編の音源を生成します。'}
packs={code:json.loads((static/'locales'/f'{code}.json').read_text()) for code in expected}
with sync_playwright() as pw:
    browser=pw.chromium.launch(headless=True,executable_path=shutil.which('chromium'),args=['--no-sandbox','--disable-dev-shm-usage'])
    page=browser.new_page(); errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
    page.set_content('<html><head><base href="http://scorevideo.local/"></head><body><select id="languageSelect"><option value="ko">한국어</option><option value="en">English</option><option value="ja">日本語</option></select><p id="message" role="status" aria-live="polite"></p></body></html>')
    page.evaluate('packs=>{window.fetch=async url=>new Response(JSON.stringify(packs[new URL(url).pathname.split("/").pop().slice(0,2)]),{status:200})}',packs)
    page.add_script_tag(content=(static/'i18n.js').read_text())
    page.wait_for_function('ScoreI18n.loaded')
    page.add_script_tag(content='(()=>{const $=id=>document.getElementById(id);'+writer+';window.writeStatus=message;})();')
    status=page.locator('#message')
    def check(lang):
        page.wait_for_function('value=>document.getElementById("message").textContent===value',arg=expected[lang],timeout=3000)
    # Status emitted in Korean, then language changes without loading the project again.
    page.evaluate('source=>writeStatus(source)',source)
    for lang in ['ko','en','ja','en','ko']:
        page.locator('#languageSelect').select_option(lang);check(lang)
    # Status emitted after locale was changed, and after another status/error.
    for lang in ['en','ja','ko']:
        page.locator('#languageSelect').select_option(lang)
        page.evaluate('()=>writeStatus("test error",true)')
        assert status.evaluate('e=>e.classList.contains("error")')
        page.evaluate('source=>writeStatus(source)',source);check(lang)
        assert not status.evaluate('e=>e.classList.contains("error")')
    assert not errors,errors
    browser.close()
print('PASS: live ko/en/ja switching, repeated status after locale change, error state preserved')
