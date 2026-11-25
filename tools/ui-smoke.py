# Optional browser check (needs Python Playwright and Chrome): clicks through every screen, garage
# tab, campaign event, lesson and Free Play mode of a build and reports any page error.
#   python tools/ui-smoke.py file:///path/to/dist/battle-drive-standalone.html
from playwright.sync_api import sync_playwright
import sys
url = sys.argv[1]
with sync_playwright() as p:
    b = p.chromium.launch(channel="chrome", args=["--no-sandbox","--allow-file-access-from-files"])
    pg = b.new_page(viewport={"width":1440,"height":860}); errs=[]
    pg.on("pageerror", lambda e: errs.append(str(e)))
    pg.on("console", lambda m: errs.append(m.text) if m.type == "error" else None)
    pg.goto(url); pg.wait_for_selector("#main:not(.hidden)", timeout=20000)
    def step(name, fn, expect_screen=None):
        n = len(errs); fn(); pg.wait_for_timeout(120)
        scr = pg.evaluate("battleDrive.screen")
        bad = len(errs) > n or (expect_screen and scr != expect_screen)
        print(("FAIL " if bad else "ok   ") + name + (f" (screen {scr}) {errs[n:][:1]}" if bad else ""))
    # unlock everything so all events and garage actions are reachable
    pg.evaluate("(()=>{const d=battleDrive.progress.data; d.credits=99999; for(const id of ['r1','r2','r3','c1','c2','c3','a1','a2','a3']) d.campaign[id]={cleared:true,bestPlace:1,bestLap:30,attempts:1};})()")
    for go, scr in [("campaign","campaign"),("special","special"),("tutorial","tutorial"),("settings","settings"),("garage","garage"),("freePlay","menu")]:
        step(f"main -> {go}", lambda go=go: pg.click(f'[data-go="{go}"]'), scr)
        if go == "garage":
            for tab in ["vehicles","loadouts","shop","upgrades","presets","save"]:
                step(f"  garage tab {tab}", lambda tab=tab: pg.click(f'#garage-tabs [data-tab="{tab}"]'), "garage")
            step("  garage buy railgun", lambda: pg.click('[data-act="buy"][data-id="railgun"]') if pg.is_visible('[data-act="buy"][data-id="railgun"]') else (pg.click('#garage-tabs [data-tab="shop"]'), pg.click('[data-act="buy"][data-id="railgun"]')), "garage")
            step("  garage upgrade", lambda: (pg.click('#garage-tabs [data-tab="upgrades"]'), pg.click('[data-act="up-car"][data-id="topSpeed"]')), "garage")
            step("  garage duplicate preset", lambda: (pg.click('#garage-tabs [data-tab="presets"]'), pg.click('[data-act="dup-preset"][data-i="0"]')), "garage")
            for car in ["aegisfall","vexridge","quantumis","razorvolt"]:
                step(f"  garage car {car}", lambda car=car: pg.click(f'#garage-cars [data-car="{car}"]'), "garage")
        pg.evaluate("battleDrive.go('main')")
    # Open every section (the Team Series needs three Championship clears) so each event can be started.
    pg.evaluate("for (const e of ['r1','r2','r3','c1','c2','c3','a1','a2','a3','x1','x2','x3']) battleDrive.progress.data.campaign[e] ??= {cleared: true, bestPlace: 1, bestLap: 30, attempts: 1}")
    pg.click('[data-go="campaign"]')
    ids = pg.evaluate("[...document.querySelectorAll('#campaign-body [data-event]')].map(e=>e.dataset.event)")
    for ev in ids:
        step(f"event {ev} briefing", lambda ev=ev: pg.click(f'#campaign-body [data-event="{ev}"]'), "menu")
        step(f"event {ev} start", lambda: pg.click("#btn-start"), "race")
        pg.evaluate("battleDrive.go('campaign')")
    pg.evaluate("battleDrive.go('special')")
    for ev in pg.evaluate("[...document.querySelectorAll('#special-body [data-event]')].map(e=>e.dataset.event)"):
        step(f"special {ev} briefing", lambda ev=ev: pg.click(f'#special-body [data-event="{ev}"]'), "menu")
        step(f"special {ev} start", lambda: pg.click("#btn-start"), "race")
        pg.evaluate("battleDrive.go('special')")
    pg.evaluate("battleDrive.go('tutorial')")
    for les in pg.evaluate("[...document.querySelectorAll('[data-lesson]')].map(e=>e.dataset.lesson)"):
        step(f"lesson {les} start", lambda les=les: pg.click(f'[data-lesson="{les}"]'), "race")
        pg.evaluate("battleDrive.go('tutorial')")
    pg.evaluate("battleDrive.go('main')"); pg.click('[data-go="freePlay"]')
    for mode in ["battleRace","race","battle","elimination","takeover","street","timeTrial"]:
        for field in (["mixed"] if mode == "timeTrial" else ["mixed","mirror","rivals","pick"]):
            def go(mode=mode, field=field):
                pg.click(f'#mode-options [data-v="{mode}"]')
                if mode != "timeTrial": pg.click(f'#field-options [data-v="{field}"]'); pg.click('#opp-options [data-v="5"]')
                if field == "pick":
                    pg.select_option('#lineup-options select[data-slot="0"]', "rival:specter")
                    pg.select_option('#lineup-options select[data-slot="1"]', "car:boson") if pg.evaluate("!!document.querySelector('#lineup-options option[value=\"car:boson\"]')") else None
                    pg.select_option('#lineup-options select[data-slot="2"]', "car:whiteout")
                # Teams on for the "rivals" and "pick" fields of the four team modes (with one slot moved to your side).
                team = mode in ("battleRace", "race", "battle", "elimination", "takeover") and field in ("rivals", "pick")
                pg.evaluate("v => document.querySelector(`#teams-options [data-v='${v}']`).click()", "on" if team else "off")
                if team: pg.click('#teamof-options [data-slot="1"]')
                pg.click("#btn-start")
            step(f"free play {mode}/{field}", go, "race")
            pg.keyboard.press("Escape"); pg.wait_for_timeout(80)
            step(f"  pause -> quit", lambda: pg.click("#btn-quit"), "menu")
    print("TOTAL page errors:", len(errs))
    b.close()
