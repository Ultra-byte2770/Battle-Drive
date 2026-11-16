import { Input } from "../input/Input.js";
import { Race } from "../race/Race.js";
import { Assets } from "../render/Assets.js";
import { Camera } from "../render/Camera.js";
import { Renderer } from "../render/Renderer.js";
import { Hud } from "../ui/Hud.js";
import { computeReward } from "../progression/Rewards.js";
import { Progress, SaveStorage } from "../progression/Save.js";
import { Garage } from "../ui/Garage.js";
import { Menu, RaceSetup } from "../ui/Menu.js";
import { ControlInput, newControl } from "../vehicle/Vehicle.js";
import { formatTime, lerp, ordinal } from "./math.js";
import { GameLoop } from "./GameLoop.js";

type Screen = "menu" | "garage" | "race" | "paused" | "results";

/** Top-level state machine: menu -> race (countdown / racing) -> results, with pause. */
export class Game {
  readonly input: Input;
  readonly renderer: Renderer;
  readonly camera = new Camera();
  readonly hud = new Hud();
  readonly menu: Menu;
  readonly garage: Garage;
  readonly progress: Progress;
  private loop: GameLoop;
  race: Race | null = null;
  screen: Screen = "menu";
  private lastSetup: RaceSetup | null = null;
  private playerControl: ControlInput = newControl();
  private autopilot: boolean;
  private resultsRefresh = 0;
  private wasJammed = false;

  constructor(canvas: HTMLCanvasElement, assets: Assets) {
    this.autopilot = new URLSearchParams(location.search).has("autopilot");
    this.input = new Input(canvas);
    this.renderer = new Renderer(canvas, assets);
    // Progress lives in browser storage. Some embedded contexts forbid it: then play still works, unsaved.
    let storage: SaveStorage | null = null;
    try {
      const probe = "__bd_probe__";
      window.localStorage.setItem(probe, "1");
      window.localStorage.removeItem(probe);
      storage = window.localStorage;
    } catch {
      storage = null;
    }
    this.progress = new Progress(storage);
    this.menu = new Menu(
      {
        onStart: (setup) => this.startRace(setup),
        onResume: () => this.setPaused(false),
        onRestart: () => this.lastSetup && this.startRace(this.lastSetup),
        onQuit: () => this.toMenu(),
        onGarage: () => this.toGarage(),
      },
      this.progress,
      assets.failed,
    );
    this.garage = new Garage(this.progress, () => this.toMenu(), storage !== null);
    this.loop = new GameLoop(
      (dt) => this.step(dt),
      (alpha, frameDt) => this.render(alpha, frameDt),
      () => this.screen === "paused" || this.screen === "menu" || this.screen === "garage",
    );

    // Pause automatically when the tab or window loses focus.
    window.addEventListener("blur", () => this.autoPause());
    document.addEventListener("visibilitychange", () => {
      if (document.hidden) this.autoPause();
    });

    this.toMenu();
    this.loop.start();
  }

  private autoPause(): void {
    if (this.screen === "race" && this.race && this.race.state !== "finished") this.setPaused(true);
  }

  startRace(setup: RaceSetup): void {
    this.lastSetup = setup;
    const loadout = this.progress.loadoutFor(setup.carId);
    const upgrades = this.progress.car(setup.carId).upgrades;
    const lv = Object.values(loadout.levels ?? {});
    const avgLevel = lv.length ? lv.reduce((a, b) => a + b, 0) / lv.length : 1;
    this.race = new Race({
      trackId: "neon-circuit",
      laps: setup.laps,
      playerCarId: setup.carId,
      difficulty: setup.difficulty,
      mode: setup.mode,
      // The car goes racing with its active preset, item levels and vehicle upgrades.
      playerLoadout: loadout,
      playerUpgrades: upgrades,
      // "Matched" rivals get the same vehicle upgrade levels and the average item level of the player's loadout.
      rivalUpgrades: setup.rivalTech === "matched" ? upgrades : undefined,
      rivalItemLevel: setup.rivalTech === "matched" ? Math.round(avgLevel) : 1,
      opponentCarIds: setup.field === "mirror" ? [setup.carId, setup.carId, setup.carId] : undefined,
      autopilot: this.autopilot,
    });
    this.renderer.setRace(this.race);
    this.camera.jump();
    this.input.clear();
    this.screen = "race";
    this.menu.showScreen(null);
    this.hud.show(true);
    this.hud.setMode(this.race.combat.enabled);
  }

  toMenu(): void {
    this.screen = "menu";
    this.race = null;
    this.hud.show(false);
    this.menu.showScreen("menu");
  }

  toGarage(): void {
    this.screen = "garage";
    this.race = null;
    this.hud.show(false);
    this.menu.showScreen("garage");
    this.garage.open();
  }

  setPaused(paused: boolean): void {
    if (!this.race) return;
    if (paused && this.screen === "race") {
      this.screen = "paused";
      this.menu.showScreen("pause");
    } else if (!paused && this.screen === "paused") {
      this.screen = "race";
      this.input.clear();
      this.menu.showScreen(null);
    }
  }

  /** One fixed 60 Hz simulation step. */
  private step(dt: number): void {
    const race = this.race;
    if (!race) return;
    const inp = this.input;
    this.playerControl.throttle = (inp.isDown("throttleUp") ? 1 : 0) - (inp.isDown("throttleDown") ? 1 : 0);
    this.playerControl.steer = (inp.isDown("steerRight") ? 1 : 0) - (inp.isDown("steerLeft") ? 1 : 0);
    this.playerControl.fire = inp.isDown("fire");
    this.playerControl.swap = inp.consume("swapWeapon"); // one-step edges
    this.playerControl.cycleTarget = inp.consume("cycleTarget");
    this.playerControl.equipment = inp.isDown("equipment");
    const wasFinished = race.state === "finished";
    race.step(dt, this.playerControl);

    // Feedback for this step's events (visual only).
    const ev = race.events;
    for (const h of ev.carHits) this.renderer.addSparks(h.x, h.y, h.impact);
    for (const h of ev.wallHits) this.renderer.addSparks(h.x, h.y, h.impact, h.vehicle.wallSide < 0 ? "#7af0ff" : "#ff8ae6");
    const cev = race.combat.events;
    for (const s of cev.shots) this.renderer.addShot(s);
    for (const p of cev.pulses) this.renderer.addPulse(p.x, p.y, p.radius, p.kind);
    for (const v of cev.shieldBreaks) {
      this.renderer.addSparks(v.x, v.y, 6, "#8ad0ff");
      if (v.isPlayer) this.hud.flash("SHIELD DOWN", 1.4, "bad");
    }
    if (race.player.combat.status.has("jam") && !this.wasJammed) this.hud.flash("JAMMED  ·  TARGET LOCKS LOST", 1.6, "bad");
    this.wasJammed = race.player.combat.status.has("jam");
    for (const t of cev.takedowns) {
      this.renderer.addSparks(t.victim.x, t.victim.y, 9, "#ffffff");
      const who = t.attacker ? (t.attacker.isPlayer ? "YOU" : t.attacker.driverName.toUpperCase()) : null;
      const victim = t.victim.isPlayer ? "YOU" : t.victim.driverName.toUpperCase();
      if (t.victim.isPlayer) this.hud.flash(who ? `DISABLED BY ${who}` : "DISABLED  ·  CRASH", 2.2, "bad");
      else if (t.attacker?.isPlayer) this.hud.flash(`TAKEDOWN  ·  ${victim} DISABLED`, 2.2, "good");
      else this.hud.feed(who ? `${who} disabled ${victim}` : `${victim} crashed out`);
    }
    for (const l of ev.lapsCompleted) {
      if (l.vehicle.isPlayer && !l.vehicle.finished) {
        const best = l.time === l.vehicle.bestLapTime && l.vehicle.lapTimes.length > 1;
        const fastest = race.fastestLap?.vehicle === l.vehicle && race.fastestLap.time === l.time && race.time > 1;
        const finalLap = l.lap === race.config.laps - 1;
        const note = fastest ? "  ·  FASTEST LAP" : best ? "  ·  PERSONAL BEST" : "";
        this.hud.flash(`${finalLap ? "FINAL LAP  ·  " : ""}LAP ${l.lap}  ${formatTime(l.time)}${note}`, 2.6);
      }
    }
    for (const o of ev.overtakes) {
      if (race.time < 1.5) break; // ignore the grid shuffle right at the start
      if (o.by.isPlayer) this.hud.flash(`UP TO ${ordinal(o.by.place).toUpperCase()}  ·  PASSED ${o.on.driverName.toUpperCase()}`, 1.8);
      else if (o.on.isPlayer) this.hud.flash(`${o.by.driverName.toUpperCase()} PASSED YOU  ·  ${ordinal(o.on.place).toUpperCase()}`, 1.8);
    }
    if (!wasFinished && race.state === "finished") {
      // Finalise the event: pay the reward exactly once, then save.
      let reward = null;
      if (!race.rewarded && race.player.finished && !this.autopilot) {
        race.rewarded = true;
        reward = computeReward(race);
        this.progress.addCredits(reward.total);
        const st = this.progress.data.stats;
        st.races++;
        if (race.player.place === 1) st.wins++;
        st.takedowns += race.player.combat.takedowns;
        this.progress.persist();
      }
      this.screen = "results";
      this.menu.showResults(race, reward, this.progress.data.credits);
    }
  }

  /** Once per display frame. Handles view-only input (camera, pause) and drawing. */
  private render(alpha: number, frameDt: number): void {
    const race = this.race;
    const inp = this.input;

    if (inp.consume("pause")) {
      if (this.screen === "race") this.setPaused(true);
      else if (this.screen === "paused") this.setPaused(false);
    }
    if (!race) return;

    if (this.screen === "race" || this.screen === "paused" || this.screen === "results") {
      if (inp.consume("camera")) this.camera.toggleMode();
      if (inp.consume("zoomReset")) this.camera.resetZoom();
      const wheel = inp.consumeWheel();
      if (wheel) this.camera.zoomBy(wheel);
    }

    const paused = this.screen === "paused" || this.screen === "menu" || this.screen === "garage";
    const a = paused ? 1 : alpha;
    const p = race.player;
    const px = lerp(p.prevX, p.x, a), py = lerp(p.prevY, p.y, a);
    this.camera.update(frameDt, p, px, py, race.track, this.renderer.viewW, this.renderer.viewH);
    this.renderer.draw(race, this.camera, a, frameDt, paused);
    if (this.screen !== "menu") this.hud.update(race, this.camera.mode, frameDt);

    if (this.screen === "results") {
      this.resultsRefresh -= frameDt;
      if (this.resultsRefresh <= 0) {
        this.resultsRefresh = 0.5;
        this.menu.refreshResults(race);
      }
    }
  }
}
