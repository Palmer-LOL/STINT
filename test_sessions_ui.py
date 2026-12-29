"""Offline smoke tests for the eleven-session broadcast build."""
from pathlib import Path
import os
import sys
from playwright.sync_api import sync_playwright


def run(browser, path, width):
    ctx = browser.new_context(viewport={'width': width, 'height': 860}, offline=True)
    page = ctx.new_page()
    page.set_default_timeout(15000)
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.on('request', lambda r: errors.append(r.url) if r.url.startswith('http') else None)
    click, ev, text = page.click, page.evaluate, page.inner_text

    def check():
        assert not errors, errors
        assert ev("document.body.scrollWidth <= innerWidth && t === broadcast.time && race.end === t")
        assert ev("!document.querySelector('#app').innerText.match(/Infinity|NaN|undefined|\\bnull\\b/)"), text('#app')
        assert ev("[...document.querySelectorAll('button[data-t]')].every(b => +b.dataset.t <= broadcast.limit)")

    def select(key):
        if ev('currentSession') != key:
            page.select_option('#sessionSelect', key)
        page.wait_for_function("k => currentSession === k && !document.querySelector('#sessionSelect').disabled", arg=key)
        assert ev('archive.info.id === currentSession && view.all.length === archive.cars.length')
        assert ev('document.title.includes(info.date.slice(0, 4))')
        check()

    page.goto(path.resolve().as_uri())
    page.wait_for_selector('#rank .entrant')
    days = ev("Array.from(document.querySelector('#sessionSelect').options, o => o.value)")
    assert len(set(days)) == len(days) == 11
    select('daytona-2025-race')
    assert ev("num === '75'")
    click('#setup')
    click('#testDrop')
    click('#incomplete')
    assert 'Missing event' in text('#drillStatus')
    click('#reconnect')
    assert '#75' in text('#drillAlert')
    click('#returnSession')
    click('#follow')
    click('#watchForm .primary')
    click('#delayButton')
    page.fill('#secondsDelay', '37.5')
    click('#sync .primary')
    click('#catch')
    click('#mark')
    click('#close')
    saved = ev('broadcast.source')
    for key in sorted(days):
        select(key)
        print('Checking', key, width, flush=True)
        if key != 'daytona-2025-race':
            assert ev('mark === null && !broadcast.watch && broadcast.delay === 30000')
        assert page.is_visible('#follow') == key.startswith('daytona-')
        click('#jump')
        assert 'Final results' not in text('#body')
        click('#close')
        ev("broadcast.position(archive.end + broadcast.delay); bindBroadcast(true)")
        assert text('#status') == 'Final results'
        assert ev("view.all.every((s, i) => s.c.finish === i + 1)")
        if key == 'roar-2025-vp-1':
            ev("choose('6', true)")
            assert ev("selected.state === 'DNS' && selected.n === 0")
        if key == 'daytona-2025-race':
            assert ev("selected.state === 'Not running' && selected.n === 150 && selected.seen === 7")
        if '-session-' in key:
            assert text('#order').lower() == 'best'
            assert ev("race.practice && selected.bestMs === selected.c.best")
        click('#catch')
        assert 'undefined' not in text('#body') and 'NaN' not in text('#body')
        if '-session-' in key:
            assert 'Drivers on the timing cards' in text('#body')
        if key == 'roar-2025-vp-1':
            assert 'Did not start' in text('#body')
        click('#close')
        check()
        ev("broadcast.position(archive.end + broadcast.delay - 1); bindBroadcast(true)")
        assert ev("race.officialAt === Infinity && race.cars.every(c => c.finish === null && !c.status && !c.adjustment)")
        check()
        if key == 'daytona-2025-race':
            # Return to the saved point before switching sessions.
            ev("source => { broadcast.position(source); bindBroadcast(true) }", saved)
    select('daytona-2025-race')
    page.reload()
    page.wait_for_selector('#rank .entrant')
    assert ev("currentSession === 'daytona-2025-race' && broadcast.watch.car === '75' && "
              "broadcast.delay === 37500 && t === 4162500 && mark === t")
    check()
    ctx.close()
    print('PASS offline menu', width, flush=True)


if __name__ == '__main__':
    path = Path(sys.argv[1]) if len(sys.argv) > 1 else Path(__file__).with_name('STINT-Daytona.html')
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path=os.environ.get('CHROMIUM'))
        for size in (1440, 390):
            run(browser, path, size)
        browser.close()
