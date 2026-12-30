"""Offline browser checks for the broadcast-first build. See docs/broadcast.md."""
from pathlib import Path
import os
import sys
from playwright.sync_api import sync_playwright


def run(browser, path, width):
    ctx = browser.new_context(viewport={"width": width, "height": 860}, offline=True)
    page = ctx.new_page()
    page.set_default_timeout(15000)
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on("request", lambda r: errors.append(r.url) if r.url.startswith("http") else None)
    click, ev, text = page.click, page.evaluate, page.inner_text

    def ready():
        page.wait_for_selector("#rank .entrant")
        assert ev("broadcast.time === t && race.end === t && !playing")
        assert ev("document.body.scrollWidth <= innerWidth")
        assert not errors, errors

    def delay(seconds):
        click("#delayButton")
        page.fill("#secondsDelay", str(seconds))
        click("#sync .primary")
        assert ev("t === broadcast.time && race.end === t")

    def setup(value):
        click("#setup")
        page.fill("#sourceTime", value)
        click("#configure .primary")
        assert ev("t === broadcast.time && race.end === t")

    def no_future():
        assert ev("""[...document.querySelectorAll('button[data-t]')].every(b =>
          +b.dataset.t <= broadcast.limit && Number.isFinite(+b.dataset.t))""")
        assert ev("""race.cars.every(c => c.laps.every(l => l[0] <= t) &&
          c.pits.every(p => p[0] <= t && (p[1] <= t || p[1] === Infinity)))""")
        assert ev("race.weather.every(e => e[0] <= t) && race.rc.every(e => e[0] <= t)")
        assert ev("!document.querySelector('#app').innerText.match(/Infinity|NaN|undefined/)")

    page.goto(path.resolve().as_uri())
    ready()
    assert text("#time") == "01:09:30"
    assert ev("num === '75' && broadcast.source === 4200000 && broadcast.delay === 30000")
    assert text("#delayValue") == "30s"
    assert page.is_disabled("#next")
    assert "Maro Engel" in text("#selected")
    assert "Habul" not in ev("document.querySelector('#rank').innerHTML")
    no_future()
    click("#find")
    page.fill("#query", "Habul")
    assert page.locator("#rank .entrant").count() == 0
    click("#find")
    click("#jump")
    assert "Next handover" not in text("#body") and "Final results" not in text("#body")
    page.fill("#dest", "01:09:31")
    click("#go button")
    assert "Broadcast through" in ev("document.querySelector('#dest').validationMessage")
    assert ev("t === 4170000")
    click("#close")
    click("#catch")
    click("#mark")
    click('[data-range="-2"]')
    page.select_option("#basis", "elapsed")
    page.fill("#toTime", "01:09:31")
    click("#windowForm .primary")
    assert "broadcast" in text("#windowError")
    click("#close")
    click("#follow")
    options = page.locator("#watchDriver option").all_text_contents()
    expected = ["Every driver change", "Maro Engel"]
    if ev("car().roster.length > 0"):
        expected = ["Every driver change", "Chaz Mostert", "Kenny Habul", "Maro Engel", "Will Power"]
    assert options == expected
    assert page.locator("#watchDriver option:checked").inner_text() == "Maro Engel"
    click("#watchForm .primary")
    click('[data-car="4"]')
    # Rehearse a real interruption in isolation, including a failed first retry.
    saved = ev("localStorage.getItem(sessionKey)")
    click("#setup")
    click("#testDrop")
    assert "60s stale" in text("#drillStatus")
    assert "Maro Engel · In pits" in text("#drillStatus")
    assert "01:13:29.782" in text("#drillStatus") and "8,542" in text("#drillStatus")
    assert "Habul" not in text("#body")
    click("#incomplete")
    assert "Missing event" in text("#drillStatus")
    assert "Habul" not in text("#body") and "60s stale" in text("#drillStatus")
    assert ev("document.querySelector('#dialog').scrollWidth <= document.querySelector('#dialog').clientWidth")
    click("#reconnect")
    assert text("#drillAlert") == "Maro Engel handed #75 to Kenny Habul"
    assert "01:14:29.782" in text("#drillStatus") and "8,679" in text("#drillStatus")
    assert page.locator("#drillStatus strong").all_inner_texts() == ["137", "3", "1"]
    assert ev("document.querySelector('#dialog').scrollWidth <= document.querySelector('#dialog').clientWidth")
    click("#repeatDrop")
    assert "Habul" not in text("#body")
    click("#reconnect")
    assert page.locator("#drillAlert").count() == 1
    click("#returnSession")
    page.wait_for_selector("#drillStatus", state="detached")
    assert ev("localStorage.getItem(sessionKey)") == saved
    assert ev("num === '4' && t === 4170000 && mark === t && broadcast.watch.car === '75'")
    assert not page.is_visible("#driverNotice")
    # One millisecond before #75 changes drivers, although the simulator
    # has already passed pit exit. Reconnect to a different selected car.
    setup("01:13:59.782")
    assert ev("t === 4409782 && view.ids.get('75').state === 'In pits'")
    page.reload()
    ready()
    assert ev("num === '4' && mark === 4170000 && t === 4409782")
    assert ev("view.ids.get('75').state === 'In pits'")
    assert not page.is_visible("#driverNotice")
    delay(29.999)
    assert ev("t === 4409783 && num === '4'")
    assert "Maro Engel handed #75 to Kenny Habul" in text("#announcement")
    assert ev("document.body.scrollWidth <= innerWidth")
    page.reload()
    ready()
    assert ev("broadcast.noticeCount === 1")
    assert "Maro Engel handed #75 to Kenny Habul" in text("#announcement")
    click("#showCar")
    click("#dismiss")
    assert not page.is_visible("#driverNotice")
    assert ev("JSON.parse(localStorage.getItem(sessionKey)).watch.pending.length === 0")
    assert "Kenny Habul" in text("#selected")
    assert "Kenny Habul" in text("#events")
    click("#catch")
    click('[data-range="-1"]')
    assert "Kenny Habul" in text("#narrative") or "Kenny Habul" in text("#recap")
    click("#close")
    delay(30)
    assert ev("t === 4409782 && selected.state === 'In pits'")
    assert not page.is_visible("#driverNotice")
    assert "Habul" not in text("#app")
    click("#stints")
    assert "In pits" in text("#body") and "Habul" not in text("#body")
    click("#close")
    click("#catch")
    assert "Habul" not in text("#body")
    click("#close")
    page.reload()
    ready()
    assert ev("num === '75' && t === 4409782 && selected.state === 'In pits'")
    click("#toggle")
    page.wait_for_function("selected.driver === 'Kenny Habul'")
    click("#toggle")
    assert not page.is_visible("#driverNotice"), "Repeated an alert after a rewind"
    time = ev("t")
    page.wait_for_timeout(260)
    assert ev("t") == time
    click("#prev")
    assert ev("broadcast.reviewing && t < broadcast.limit")
    click("#returnNow")
    assert ev("t") == time
    click("#replayMode")
    click("#jump")
    click('button:has-text("Final results")')
    assert text("#status") == "Final results"
    click("#broadcastMode")
    assert ev("t") == time
    assert "Final" not in text("#status") and ev("race.checkered === Infinity")
    no_future()

    setup("00:02:00")
    assert text("#status") == "Full course yellow"
    click("#jump")
    assert "In progress" in text("#body") and "Restart at" not in text("#body")
    assert "Next restart" not in text("#body")
    no_future()
    click("#close")
    page.select_option("#scope", "control")
    assert ev("race.rc.length === 1 && race.yellows[0][1] === Infinity")
    click("#setup")
    click("#gridStart")
    click("#configure .primary")
    assert text("#status") == "On grid"
    assert ev("race.rc.length === 0 && race.flags.length === 0 && t === 0")
    assert "Green flag" not in text("#events")
    no_future()

    if width == 1440:
        # #75 crossed at 37,492,985 ms and #4 followed 393 ms later.
        setup("10:25:22.985")
        assert ev("t === 37492985")
        click("#catch")
        assert "Unclear" in text("#recoveries")
        click("#close")
        delay(29.608)
        click("#catch")
        assert "Unclear" in text("#recoveries")
        click("#close")
        delay(29.607)
        click("#catch")
        assert "On track" in text("#recoveries") and "sector 2" in text("#narrative")
        click("#close")
        delay(30)
        setup("24:03:34.693")
        assert text("#status") == "Checkered flag"
        delay(29.999)
        assert text("#status") == "Final results"
        delay(30)
        assert text("#status") == "Checkered flag"
        assert ev("race.cars.every(c => c.finish === null)")
        no_future()

    click("#setup")
    click("#forget")
    assert ev("mark === null && !broadcast.watch && localStorage.getItem(sessionKey) === 'off'")
    click("#close")
    page.reload()
    ready()
    assert ev("!remembering && mark === null && t === 4170000")
    assert not errors, errors
    ctx.close()
    print("PASS broadcast", width, flush=True)


if __name__ == "__main__":
    path = Path(sys.argv[1]) if len(sys.argv) > 1 else Path(__file__).with_name("STINT-Broadcast-2026.html")
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path=os.environ.get("CHROMIUM"))
        for size in (1440, 390):
            run(browser, path, size)
        browser.close()
