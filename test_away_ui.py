"""Close and reopen the offline companion. No network or persistent profile."""
import json
import os
from pathlib import Path
from playwright.sync_api import sync_playwright


def run(browser, path, width):
    ctx = browser.new_context(viewport={'width': width, 'height': 860}, offline=True)
    errors = []
    start = 1798545600000
    url = path.resolve().as_uri()
    def open_at(now):
        page = ctx.new_page()
        page.set_default_timeout(30000)
        # Advance only wall time. The viewer has no worker or running frame
        # between closing one tab and creating the next.
        page.add_init_script(f'Date.now = () => {now};')
        page.on('pageerror', lambda e: errors.append(str(e)))
        page.on('request', lambda r: errors.append(r.url) if r.url.startswith('http') else None)
        page.goto(url)
        page.wait_for_selector('#rank .entrant')
        return page

    page = open_at(start)
    key = 'daytona-2026-race'
    if page.evaluate('currentSession') != key:
        page.select_option('#sessionSelect', key)
        page.wait_for_function('k => currentSession === k && !playing', arg=key)
    page.click('#follow')
    page.select_option('#watchDriver', label='Kenny Habul')
    page.click('#saveWatch')
    page.click('#setup')
    page.click('#stepAway')
    assert page.is_visible('#awayDialog') and not page.is_enabled('#catchReturn')
    stored = page.evaluate('localStorage.getItem(sessionKey)')
    assert len(stored) < 1500 and 'packets' not in stored and 'Maro Engel' not in stored
    assert json.loads(stored)['awayAnchor']['rate'] == 1
    assert not errors, errors
    page.close()
    assert not ctx.pages

    page = open_at(start + 8 * 3600000)
    page.wait_for_selector('#awayDialog')
    ev, text, click = page.evaluate, page.inner_text, page.click
    assert ev("currentSession === 'daytona-2026-race' && num === '75' && !playing && t === 4170000")
    assert text('#awayTime') == '08:00:00'
    assert 'Maro Engel' in text('#selected') and 'Kenny Habul' not in text('#events')
    assert 'Kenny Habul' in text('#follow') and not page.is_visible('#driverNotice')
    click('#catchReturn')
    page.wait_for_selector('#returnPanel')
    assert ev("t === 4170000 + 8 * 3600000 && mark === 4170000 && broadcast.source - t === 30000")
    assert ev("broadcast.noticeCount === 0 && !playing && !JSON.parse(localStorage.getItem(sessionKey)).awayAnchor")
    assert 'Kenny Habul' in text('#missedAlerts') and '#75' in text('#returnPanel')
    assert ev('document.body.scrollWidth <= innerWidth && $("dialog").scrollWidth <= $("dialog").clientWidth')
    assert ev("[...document.querySelectorAll('button[data-t]')].every(el => +el.dataset.t <= broadcast.limit)")
    assert ev("returnRecap.visits.length === race.byNum.get('75').handovers.filter(h => h.at>mark && (h.to===broadcast.watch.id || h.from===broadcast.watch.id)).length")
    click('#close')
    page.reload()
    page.wait_for_selector('#rank .entrant')
    # No active break now. A multi-session viewer can open its default race.
    if ev('currentSession') != key:
        page.select_option('#sessionSelect', key)
        page.wait_for_function('k => currentSession === k && !playing', arg=key)
    assert not page.is_visible('#awayDialog') and not page.is_visible('#driverNotice')
    click('#catch')
    click('[data-range="-1"]')
    assert page.is_visible('#returnPanel')
    click('#returnPanel > [data-t]')
    assert ev('t === 4170000 && broadcast.reviewing && !broadcast.notice')
    click('#returnNow')
    assert not page.is_visible('#driverNotice')
    click('#setup')
    page.select_option('#awayRate', '900')
    click('#stepAway')
    click('#stayHere')
    page.wait_for_function('!JSON.parse(localStorage.getItem(sessionKey)).awayAnchor')
    click('#setup')
    click('#forget')
    assert page.is_disabled('#stepAway') and ev("localStorage.getItem(sessionKey) === 'off'")
    assert not errors, errors
    ctx.close()
    print('PASS closed tab, eight hours, catch-up, recap reload, rewind, cancel and opt-out', width, flush=True)


if __name__ == '__main__':
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path=os.environ.get('CHROMIUM'))
        for size in (1440, 390):
            run(browser, Path('STINT-Daytona.html' if size == 1440 else 'STINT-Broadcast-2026.html'), size)
        browser.close()
