"""Check a supplied demo build or generate a temporary one without race archives."""
from argparse import ArgumentParser
from pathlib import Path
from tempfile import TemporaryDirectory
import os

from playwright.sync_api import expect, sync_playwright

from build import build


def check(browser, url, width):
    ctx = browser.new_context(viewport={"width": width, "height": 860}, offline=True)
    page = ctx.new_page()
    page.set_default_timeout(20000)
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on("request", lambda r: errors.append(r.url) if r.url.startswith("http") else None)
    page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
    text, click = page.inner_text, page.click
    page.goto(url + ("#catch-up" if width < 740 else ""))
    page.wait_for_selector("#rank .entrant")
    assert page.evaluate("document.body.scrollWidth <= innerWidth")
    assert text("#season") == "Fictional race"
    assert text("#time") == "11:24:00" and "+2.617" in text("#stats")
    assert "Maya Hart" in text("#follow")
    assert page.evaluate("!playing && archive.cars.length === 56 && num === '75'")
    assert page.evaluate("archive.cars.reduce((n, c) => n + c.laps.length, 0)") == 42661
    if width >= 740:
        click("#catch")
    assert page.is_visible("#recap")
    assert page.locator('[data-range="10800000"]').get_attribute("aria-pressed") == "true"
    assert all(s in text("#recap") for s in ("P2 → P2", "P14", "7m 11s", "1 On track", "4.292 s gained"))
    assert page.locator("#dialog").evaluate("el => el.scrollWidth <= el.clientWidth")
    click("#recoveries summary")
    click("#recoveries li button[data-t]")
    assert page.is_visible("#returnNow")
    click("#returnNow")
    assert text("#time") == "11:24:00"
    click("#delayButton")
    assert page.input_value("#handoverTiming") == "video"
    page.select_option("#handoverTiming", "receipt")
    click("#sync .primary")
    click("#delayButton")
    assert page.input_value("#handoverTiming") == "receipt"
    page.select_option("#handoverTiming", "video")
    click("#sync .primary")
    click("#toggle")
    expect(page.locator("#time")).not_to_have_text("11:24:00")
    click("#toggle")
    click('[data-car="16"]')
    assert "Theo Grant" in text("#selected")
    click("#replayMode")
    click("#jump")
    click('#body button:has-text("Final results")')
    assert "Final results" in text("#status")
    click("#broadcastMode")
    click("#sources")
    assert "fictional" in text("#body").lower() and "IMSA / Al Kamel" not in text("#body")
    click("#close")
    click("#setup")
    assert page.locator("#remember").count() == 0
    assert page.evaluate("localStorage.length === 0")
    with page.expect_navigation():
        click("#resetDemo")
    page.wait_for_selector("#rank .entrant")
    assert text("#time") == "11:24:00" and "Maya Hart" in text("#selected")
    assert not page.is_visible("#dialog") and not errors, errors
    click("#setup")
    click("#gridStart")
    click("#configure .primary")
    click("#follow")
    assert page.locator("#watchDriver option").all_text_contents() == [
        "Every driver change", "Ella Kim", "Luca Reed", "Maya Hart", "Sam Blake"]
    page.select_option("#watchDriver", label="Ella Kim")
    click("#saveWatch")
    assert "Ella Kim" in text("#follow") and "Ella Kim" not in text("#selected")
    click("#setup")
    page.fill("#sourceTime", "00:59:47.654")
    click("#configure .primary")
    assert not page.is_visible("#driverNotice")
    click("#delayButton")
    page.fill("#secondsDelay", "29.999")
    click("#sync .primary")
    assert "Ella Kim took over #75 from Luca Reed" in text("#announcement")
    click("#dismiss")
    click("#follow")
    page.select_option("#watchDriver", value="")
    click("#saveWatch")
    assert "All changes" in text("#follow") and not page.is_visible("#driverNotice")
    assert not errors, errors
    # Start the same interval at either screen width. Failed recovery must
    # not expose even a partial dashboard, an alert or a recap.
    page.goto(url + "#overnight")
    page.reload()  # A fragment-only navigation keeps the running dashboard.
    page.wait_for_selector("#awayDialog")
    assert text("#time") == "11:24:00" and text("#awayTime") == "08:00:00"
    click("#tryGap")
    expect(page.locator("#awayStatus")).to_contain_text("History incomplete", timeout=30000)
    assert text("#time") == "11:24:00" and not page.is_visible("#driverNotice")
    assert not page.is_visible("#returnPanel")
    click("#catchReturn")
    page.wait_for_selector("#returnPanel", timeout=30000)
    assert text("#time") == "19:24:00"
    assert "245 laps" in text("#returnPanel") and "7 driver changes" in text("#returnPanel")
    assert "Maya Hart was back in the car" in text("#returnPanel")
    assert "4 missed alerts" in text("#missedAlerts")
    click("#missedAlerts summary")
    assert page.locator("#missedAlerts [data-t]").count() == 4
    assert page.evaluate("!playing && !broadcast.notice && mark === 41040000 && localStorage.length === 0")
    assert page.locator("#dialog").evaluate("el => el.scrollWidth <= el.clientWidth")
    click("#returnPanel > [data-t]")
    assert text("#time") == "11:24:00"
    click("#returnNow")
    assert text("#time") == "19:24:00" and not page.is_visible("#driverNotice")
    assert not errors, errors
    ctx.close()
    print("PASS fictional demo", width, flush=True)


if __name__ == "__main__":
    parser = ArgumentParser(description=__doc__)
    parser.add_argument("page", nargs="?", type=Path, help="Existing demo HTML to verify before deployment")
    args = parser.parse_args()
    with TemporaryDirectory() as folder, sync_playwright() as p:
        html = build(demo=True)
        assert 'class="snapshot"' not in html and 'data-info=' not in html
        try:
            build(snapshots=[Path("private.json.gz")], demo=True)
        except ValueError:
            pass
        else:
            raise AssertionError("The public build accepted a private snapshot")
        if args.page is None:
            demo = Path(folder) / "index.html"
            demo.write_text(html, encoding="utf8")
        else:
            demo = args.page.resolve(strict=True)
            if demo.read_text(encoding="utf8") != html:
                raise ValueError("The supplied page does not match the fictional demo build")
        browser = p.chromium.launch(executable_path=os.environ.get("CHROMIUM"))
        for width in (1440, 390):
            check(browser, demo.as_uri(), width)
        browser.close()
