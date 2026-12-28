"""Smoke tests for the bundled dashboard. Requires Python Playwright and Chromium."""
from pathlib import Path
import sys, os
from playwright.sync_api import sync_playwright

def run(browser, path, width):
    ctx=browser.new_context(viewport=dict(width=width,height=850), offline=True)
    page=ctx.new_page()
    page.set_default_timeout(4500)
    errors=[]
    page.on("pageerror",lambda e:errors.append(str(e)))
    page.on("request",lambda r:errors.append(r.url) if r.url.startswith('http') else None)
    page.goto(path.resolve().as_uri())
    page.wait_for_selector('#rank .entrant')
    click=page.click
    content=page.inner_text
    ev=page.evaluate
    assert 'Maro Engel' in content('#selected')
    assert '2.619' in content('#stats')
    click('#catch')
    assert '1.847 s gained' in content('#body'), content('#body')
    assert page.locator('#recoveries').count()==0
    # A custom window may end before playback. It must not leak later events.
    click('[data-range="-2"]')
    page.select_option('#fromTimeDay','0')
    page.fill('#fromTime','14:10')
    page.select_option('#toTimeDay','1')
    page.fill('#toTime','08:10:00')
    click('#windowForm .primary')
    narrative=content('#narrative')
    assert 'P13' in narrative and 'back on the lead lap' in narrative, narrative
    assert '0.634 s' in narrative and '2.619 s' not in narrative
    assert '30m 36s' in narrative and 'Turn 1' in narrative
    assert page.locator('.spark rect').count()==5
    assert 'likely wave-around' in narrative and 'sector 2' in narrative and 'cleared #3' in narrative
    assert page.locator('#recoveries .tally span').all_inner_texts()==['3 Pit cycles','1 Likely wave-around','1 On track']
    assert not page.is_visible('#recoveries ol')
    click('#recoveries summary')
    assert page.is_visible('#recoveries ol')
    rows=page.locator('#recoveries li')
    assert rows.count()==5
    assert 'Will Power' in rows.nth(0).inner_text() and 'final wave-by' in rows.nth(0).inner_text()
    assert '0.348 s' in rows.nth(2).inner_text()
    track=rows.last.inner_text()
    assert all(s in track for s in ('0.426 s','0.393 s','sector 2','Tommy Milner','Maro Engel')), track
    assert ev('document.querySelector("#dialog").scrollWidth<=document.querySelector("#dialog").clientWidth')
    click('#recoveries summary')
    assert ev('recapRange()')==[1772601,66572601]
    assert ev('t')==85920000
    assert ev('document.querySelector("#dialog").scrollWidth<=document.querySelector("#dialog").clientWidth')
    assert ev('[...document.querySelectorAll("#recap [data-t]")].every(el=>Number(el.dataset.t)>=1772601&&Number(el.dataset.t)<=66572601)')
    page.select_option('#basis','elapsed')
    assert page.input_value('#fromTime')=='00:29:32'
    assert page.input_value('#toTime')=='18:29:32'
    assert ev('recapRange()')==[1772601,66572601]
    page.fill('#toTime','00:05')
    click('#windowForm .primary')
    assert 'earlier' in content('#windowError')
    page.fill('#toTime','24:00')
    click('#windowForm .primary')
    assert 'replay' in content('#windowError')
    page.fill('#toTime','14:91:00')
    click('#windowForm .primary')
    assert not page.is_visible('#recap')
    click('#throughNow')
    click('#windowForm .primary')
    assert ev('recapRange()')==[1772601,85920000]
    page.fill('#fromTime','23:40')
    click('#windowForm .primary')
    assert ev('recapRange()')==[85200000,85920000]
    page.select_option('#basis','local')
    assert 'Sun' in content('#dates')
    click('[data-range="3600000"]')
    assert '1.847 s gained' in content('#body')
    click('[data-range="21600000"]')
    assert 'Mostert' in content('#body')
    click('#mark')
    click('#close')
    click('#next')
    click('#catch')
    click('[data-range="-1"]')
    assert '13:33:27' in content('#body')
    click('#close')
    click('[data-mode="gap"]')
    page.select_option('#other','48')
    page.select_option('#length','40')
    assert ev('plotData.rows.length')==40
    page.locator('#graph').click(position=dict(x=90,y=50))
    assert ev('t')<85920000
    click('[data-mode="table"]')
    click('.tableRow[data-t]')
    click('#jump')
    page.fill('#dest','14:30:00')
    click('#go button')
    assert 'Full course yellow' in content('#status')
    click('#clock')
    click('button:has-text("Next restart")')
    assert 'Green flag' in content('#status')
    click('#stints')
    click('#body [data-t]')
    assert 'IN PITS' in content('#selected').upper()
    click('[data-mode="pace"]')
    click('#jump')
    click('#body button:has-text("Final results")')
    assert '2.223' in content('#stats')
    # Check Start, jumping to a gain and switching to a car with partial gains.
    click('#catch')
    click('[data-range="1000000000"]')
    click('#recoveries summary')
    click('#recoveries li[data-kind="track"] button')
    assert ev('t')==37492985 and not page.is_visible('#dialog')
    click('#catch')
    assert 'Unclear' in content('#recoveries summary')
    click('#close')
    click('#next')
    click('#catch')
    assert 'On track' in content('#recoveries summary')
    click('#close')
    click('#jump')
    click('#body button:has-text("Final results")')
    click('#find')
    page.fill('#query','59')
    click('[data-car="59"]')
    click('#catch')
    click('#recoveries summary')
    assert '22 → 21 down' in content('#recoveries')
    assert '20 → 19 down' in content('#recoveries')
    assert 'Maro Engel' not in content('#recoveries')
    click('[data-range="3600000"]')
    click('#close')
    click('[data-group="All"]')
    assert page.locator('.entrant').count()==60
    assert ev("document.querySelector('#rank').scrollHeight>document.querySelector('#rank').clientHeight")
    click('#find')
    page.fill('#query','Gounon')
    click('[data-car="69"]')
    assert '#69' in content('#selected')
    click('[data-group="LMP2"]')
    assert '#04' in content('#selected')
    click('#toggle')
    page.wait_for_timeout(400)
    click('#toggle')
    assert 0<ev('t')<60000
    click('[data-group="GTP"]')
    click('#jump')
    click('#body button:has-text("Halfway")')
    page.select_option('#scope','control')
    assert page.locator('#events button').count()>10
    click('#events button')
    click('#order')
    assert content('#order').lower()=='int'
    click('#jump')
    click('#body button:has-text("Last 10 min")')
    page.select_option('#rate','900')
    click('#toggle')
    page.wait_for_function('document.querySelector("#status").textContent.includes("Final results")')
    assert ev('document.body.scrollWidth')<=width
    assert not errors, errors
    print('PASS',width)
    ctx.close()

if __name__=='__main__':
    path=Path(sys.argv[1]) if len(sys.argv)>1 else Path(__file__).with_name('Daytona-2026.html')
    with sync_playwright() as p:
        browser=p.chromium.launch(executable_path=os.environ.get('CHROMIUM'))
        for w in [1440,390]:run(browser,path,w)
        browser.close()
