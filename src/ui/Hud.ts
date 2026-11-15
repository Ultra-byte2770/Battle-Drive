import { formatTime, ordinal } from "../core/math.js";
import { msToKmh } from "../core/units.js";
import { Race } from "../race/Race.js";
import { CameraMode } from "../render/Camera.js";

const $ = <T extends HTMLElement = HTMLElement>(id: string): T => document.getElementById(id) as T;

/** In-race HUD (HTML/CSS overlay). Works identically in both camera modes. */
export class Hud {
  private root = $("hud");
  private pos = $("hud-pos");
  private posTotal = $("hud-pos-total");
  private lap = $("hud-lap");
  private time = $("hud-time");
  private last = $("hud-last");
  private best = $("hud-best");
  private speed = $("hud-speed");
  private throttle = $("hud-throttle");
  private speedFill = $("hud-speed-fill");
  private throttleMark = $("hud-throttle-mark");
  private standings = $("hud-standings");
  private cameraLabel = $("hud-camera");
  private countdown = $("countdown");
  private banner = $("hud-banner");
  private bannerTimer = 0;
  private lastStandingsKey = "";
  private lastCountdown = "";

  show(visible: boolean): void {
    this.root.classList.toggle("hidden", !visible);
  }

  flash(text: string, seconds = 2): void {
    this.banner.textContent = text;
    this.banner.classList.add("show");
    this.bannerTimer = seconds;
  }

  update(race: Race, cameraMode: CameraMode, frameDt: number): void {
    const p = race.player;
    this.pos.textContent = ordinal(p.place);
    this.posTotal.textContent = "/ " + race.vehicles.length;
    this.lap.textContent = `${Math.max(1, p.lap)} / ${race.config.laps}`;
    this.time.textContent = formatTime(p.finished ? p.finishTime : race.time);
    this.last.textContent = formatTime(p.lastLapTime);
    this.best.textContent = formatTime(p.bestLapTime);

    this.speed.textContent = String(Math.round(msToKmh(p.speed)));
    this.throttle.textContent = Math.round(p.throttle * 100) + "%";
    this.speedFill.style.width = Math.min(100, (p.speed / p.stats.topSpeed) * 100).toFixed(1) + "%";
    this.throttleMark.style.left = (p.throttle * 100).toFixed(1) + "%";

    const key = race.standings.map((v) => v.id + (v.finished ? "f" : "") + v.lap).join(",");
    if (key !== this.lastStandingsKey) {
      this.lastStandingsKey = key;
      this.standings.innerHTML = race.standings
        .map(
          (v, i) =>
            `<div class="row${v.isPlayer ? " me" : ""}"><span class="n">${i + 1}</span>` +
            `<span class="chip" style="background:${v.def.color}"></span>` +
            `<span class="name">${v.def.name}</span><span class="drv">${v.finished ? "FIN" : v.isPlayer ? "YOU" : v.driverName}</span></div>`,
        )
        .join("");
    }

    this.cameraLabel.textContent = cameraMode === "follow" ? "FOLLOW CAM" : "FULL-TRACK CAM";

    let cd = "";
    if (race.state === "countdown") cd = String(Math.ceil(race.countdown));
    else if (race.time < 0.9) cd = "GO";
    if (cd !== this.lastCountdown) {
      this.lastCountdown = cd;
      this.countdown.textContent = cd;
      this.countdown.className = cd ? (cd === "GO" ? "go pop" : "pop") : "";
      // restart the CSS animation
      void this.countdown.offsetWidth;
    }

    if (this.bannerTimer > 0) {
      this.bannerTimer -= frameDt;
      if (this.bannerTimer <= 0) this.banner.classList.remove("show");
    }
  }
}
