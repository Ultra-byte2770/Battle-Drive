"""
Browser checks of the Battle Drive soundtrack (needs Playwright with Chrome, and the game built).

1. Renders every piece offline (OfflineAudioContext) and checks that it is audible, never clips,
   and that the adaptive pieces really change with intensity (and with the Takeover truck layer).
   With --save DIR it also writes each render as a WAV file to listen to.
2. Plays the game: the right piece for each screen and mode, and the Settings choice between
   the Battle Drive and Secret soundtracks.

    npm run build && python3 tools/music-check.py "file://$PWD/dist/battle-drive-vX.Y.Z.html" [--save DIR]
"""
import base64, json, sys, wave
import numpy as np
from playwright.sync_api import sync_playwright

url = sys.argv[1]
save = sys.argv[sys.argv.index("--save") + 1] if "--save" in sys.argv else None
failures = 0


def check(ok, msg):
    global failures
    print(f"  {'ok  ' if ok else 'FAIL'} {msg}")
    if not ok:
        failures += 1


RENDER = """async ([piece, secs, intensity, truck]) => {
  const { Soundtrack } = window.__soundtrackModule;
  const buf = await Soundtrack.render(piece, secs, intensity, truck);
  const L = buf.getChannelData(0), R = buf.getChannelData(1);
  const out = new Int16Array(L.length * 2);
  let peak = 0;
  for (let i = 0; i < L.length; i++) {
    peak = Math.max(peak, Math.abs(L[i]), Math.abs(R[i]));
    out[2 * i] = Math.max(-1, Math.min(1, L[i])) * 32767;
    out[2 * i + 1] = Math.max(-1, Math.min(1, R[i])) * 32767;
  }
  let s = ""; const b = new Uint8Array(out.buffer);
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000));
  return { b64: btoa(s), peak };
}"""


def render(pg, name, piece, secs, intensity, truck=False):
    r = pg.evaluate(RENDER, [piece, secs, intensity, truck])
    data = base64.b64decode(r["b64"])
    if save:
        with wave.open(f"{save}/{name}.wav", "wb") as w:
            w.setnchannels(2); w.setsampwidth(2); w.setframerate(44100); w.writeframes(data)
    a = np.frombuffer(data, np.int16).astype(np.float32).reshape(-1, 2).mean(1) / 32768
    spec = np.abs(np.fft.rfft(a[: 44100 * 8]))
    f = np.fft.rfftfreq(min(len(a), 44100 * 8), 1 / 44100)
    return {
        "peak": r["peak"],
        "rms": float(np.sqrt((a ** 2).mean())),
        "low": float(spec[f < 120].sum() / spec.sum()),
        "high": float(np.sqrt((spec[f > 2000] ** 2).sum()) / len(spec)),  # absolute treble energy
    }


with sync_playwright() as p:
    b = p.chromium.launch(channel="chrome", args=["--no-sandbox", "--autoplay-policy=no-user-gesture-required"])
    pg = b.new_page(viewport={"width": 1366, "height": 800})
    errs = []
    pg.on("pageerror", lambda e: errs.append(str(e)))
    pg.goto(url)
    pg.evaluate("localStorage.clear()")
    pg.reload()
    pg.wait_for_selector("#main:not(.hidden)", timeout=20000)
    pg.evaluate("window.__soundtrackModule = { Soundtrack: battleDrive.soundtrack.constructor }")

    print("\nEvery piece, rendered")
    for piece in ["garage", "overdrive", "crossfire", "prototype", "debrief"]:
        m = render(pg, piece, piece, 24, 0.85)
        check(m["rms"] > 0.05 and m["peak"] < 1.0, f"{piece}: audible and never clips (rms {m['rms']:.2f}, peak {m['peak']:.2f})")

    print("\nThe race pieces follow the race")
    for piece in ["overdrive", "crossfire"]:
        lo = render(pg, f"{piece}-calm", piece, 16, 0.2)
        hi = render(pg, f"{piece}-hot", piece, 16, 0.9)
        check(hi["rms"] > lo["rms"] * 1.15 and hi["high"] > lo["high"], f"{piece}: fuller and brighter when the race is hot (rms {lo['rms']:.2f} -> {hi['rms']:.2f}, treble {lo['high']*1e3:.1f} -> {hi['high']*1e3:.1f})")
        grid = render(pg, f"{piece}-grid", piece, 8, 0.05)
        check(grid["rms"] < lo["rms"], f"{piece}: quiet on the grid (rms {grid['rms']:.2f})")
    tr = render(pg, "crossfire-truck", "crossfire", 16, 0.9, True)
    no = render(pg, "crossfire-hot2", "crossfire", 16, 0.9, False)
    check(tr["low"] > no["low"], f"driving the Takeover truck adds weight to the low end ({no['low']:.2f} -> {tr['low']:.2f})")

    print("\nIn the game")
    pg.mouse.click(5, 5)  # a first click lets audio start
    pg.wait_for_timeout(500)
    st = lambda: pg.evaluate("battleDrive.soundtrack.playing")
    check(st() == "garage", f"menus: Garage Lights ({st()})")
    check(pg.evaluate("battleDrive.soundtrack.ctx && battleDrive.soundtrack.ctx.state") == "running", "the soundtrack's audio is running")
    pg.click('[data-go="freePlay"]'); pg.wait_for_timeout(300)
    pg.click('#mode-options [data-v="race"]'); pg.click('#opp-options [data-v="1"]')
    pg.click("#btn-start"); pg.wait_for_timeout(1500)
    check(st() == "overdrive", f"a race: Overdrive ({st()})")
    heat0 = pg.evaluate("battleDrive.musicHeat")
    pg.wait_for_timeout(4500)
    heat1 = pg.evaluate("battleDrive.musicHeat")
    check(heat0 < 0.2 and heat1 > heat0, f"quiet on the grid, then up after the start ({heat0:.2f} -> {heat1:.2f})")
    pg.evaluate("battleDrive.go('main')"); pg.wait_for_timeout(300)
    check(st() == "garage", "back to the menus: Garage Lights")
    pg.click('[data-go="freePlay"]'); pg.wait_for_timeout(300)
    pg.click('#mode-options [data-v="battle"]')
    pg.click("#btn-start"); pg.wait_for_timeout(1500)
    check(st() == "crossfire", f"a battle: Crossfire ({st()})")
    pg.evaluate("battleDrive.go('main')"); pg.wait_for_timeout(300)

    print("\nSettings")
    pg.click('[data-go="settings"]'); pg.wait_for_timeout(300)
    check(pg.evaluate("document.querySelector('#opt-soundtrack-main').classList.contains('on')"), "Battle Drive is the soundtrack by default")
    check(pg.evaluate("document.querySelector('#opt-secret').disabled"), "Secret is locked until ??? is beaten")
    pg.evaluate("battleDrive.progress.data.street.defeated = true; battleDrive.go('settings')"); pg.wait_for_timeout(300)
    pg.click("#opt-secret"); pg.wait_for_timeout(300)
    check(pg.evaluate("battleDrive.progress.data.options.soundtrack") == "secret", "once unlocked, Secret can be chosen")
    pg.evaluate("battleDrive.go('main')"); pg.wait_for_timeout(400)
    check(st() is None and pg.evaluate("battleDrive.music.playing") == "prelude", "Secret replaces the soundtrack: Prelude in the menus")
    pg.click('[data-go="settings"]'); pg.wait_for_timeout(300)
    pg.click("#opt-soundtrack-main"); pg.wait_for_timeout(300)
    pg.evaluate("battleDrive.go('main')"); pg.wait_for_timeout(400)
    check(st() == "garage" and pg.evaluate("battleDrive.music.playing") is None, "and back to the Battle Drive soundtrack")
    check(not errs, f"no page errors {errs[:3]}")
    b.close()

print(f"\n{failures} CHECK(S) FAILED" if failures else "\nALL SOUNDTRACK CHECKS PASSED")
sys.exit(1 if failures else 0)
