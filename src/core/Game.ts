import { Input } from "../input/Input.js";
import { Race } from "../race/Race.js";
import { Assets } from "../render/Assets.js";
import { Camera } from "../render/Camera.js";
import { Renderer } from "../render/Renderer.js";
import { Hud } from "../ui/Hud.js";
import { Menu } from "../ui/Menu.js";
import type { ControlInput } from "../vehicle/Vehicle.js";
import { formatTime, lerp } from "./math.js";
import { GameLoop } from "./GameLoop.js";

type Screen = "menu" | "race" | "paused" | "results";

/** Top-level state machine: menu -> race (countdown / racing) -> results, with pause. */
export class Game {
  readonly input: Input;
  readonly renderer: Renderer;
  readonly camera = new Camera();
  readonly hud = new Hud();
  readonly menu: Menu;
  private loop: GameLoop;
  race: Race | null = null;
  screen: Screen = "menu";
  private lastConfig = { carId: "razorvolt", laps: 5 };
  private playerControl: ControlInput = { throttle: 0, steer: 0 };
  private autopilot: boolean;
  private resultsRefresh = 0;

  constructor(canvas: HTMLCanvasElement, assets: Assets) {
    this.autopilot = new URLSearchParams(location.search).has("autopilot");
    this.input = new Input(canvas);
    this.renderer = new Renderer(canvas, assets);
    this.menu = new Menu(
      {
        onStart: (carId, laps) => this.startRace(carId, laps),
        onResume: () => this.setPaused(false),
        onRestart: () => this.startRace(this.lastConfig.carId, this.lastConfig.laps),
        onQuit: () => this.toMenu(),
      },
      assets.failed,
    );
    this.loop = new GameLoop(
      (dt) => this.step(dt),
      (alpha, frameDt) => this.render(alpha, frameDt),
      () => this.screen === "paused" || this.screen === "menu",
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

  startRace(carId: string, laps: number): void {
    this.lastConfig = { carId, laps };
    this.race = new Race({ trackId: "neon-circuit", laps, playerCarId: carId, autopilot: this.autopilot });
    this.renderer.setRace(this.race);
    this.camera.jump();
    this.input.clear();
    this.screen = "race";
    this.menu.showScreen(null);
    this.hud.show(true);
  }

  toMenu(): void {
    this.screen = "menu";
    this.hud.show(false);
    this.menu.showScreen("menu");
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
    const wasFinished = race.state === "finished";
    race.step(dt, this.playerControl);

    // Feedback for this step's events (visual only).
    const ev = race.events;
    for (const h of ev.carHits) this.renderer.addSparks(h.x, h.y, h.impact);
    for (const h of ev.wallHits) this.renderer.addSparks(h.x, h.y, h.impact, h.vehicle.wallSide < 0 ? "#7af0ff" : "#ff8ae6");
    for (const l of ev.lapsCompleted) {
      if (l.vehicle.isPlayer && !l.vehicle.finished) {
        const best = l.time === l.vehicle.bestLapTime && l.vehicle.lapTimes.length > 1;
        this.hud.flash(`LAP ${l.lap}  ${formatTime(l.time)}${best ? "  ·  PERSONAL BEST" : ""}`, 2.4);
      }
    }
    if (!wasFinished && race.state === "finished") {
      this.screen = "results";
      this.menu.showResults(race);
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

    const paused = this.screen === "paused" || this.screen === "menu";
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
