import { newCitySeed, streetTrackId } from "../track/City.js";
import { Music, MusicTrack } from "../audio/Music.js";
import { Soundtrack } from "../audio/Soundtrack.js";
import type { PieceId } from "../audio/Score.js";
import { Audio } from "../audio/Audio.js";
import { EVENTS, getEvent, SPECIAL_DIVISION } from "../data/campaign.js";
import { getCar } from "../data/cars.js";
import { Input, keyHints } from "../input/Input.js";
import { computeReward, RaceReward } from "../progression/Rewards.js";
import { Progress, SaveStorage } from "../progression/Save.js";
import { Race, RaceConfig, TEAMS } from "../race/Race.js";
import { eventConfig, freePlayConfig } from "../race/Setups.js";
import { Assets } from "../render/Assets.js";
import { Camera } from "../render/Camera.js";
import { Renderer } from "../render/Renderer.js";
import { getLesson, LessonTracker, LESSONS } from "../tutorial/Lessons.js";
import { Garage } from "../ui/Garage.js";
import { Hud } from "../ui/Hud.js";
import { Menu, RaceSetup, ResultsExtra, ScreenName } from "../ui/Menu.js";
import { CampaignScreen, eventGoal, MainMenu, SettingsScreen, SpecialScreen, TutorialScreen } from "../ui/Screens.js";
import { ControlInput, newControl } from "../vehicle/Vehicle.js";
import { formatTime, lerp, ordinal } from "./math.js";
import { GameLoop } from "./GameLoop.js";

type Screen = "main" | "campaign" | "special" | "tutorial" | "settings" | "menu" | "garage" | "race" | "paused" | "results";

/** Screens on which the simulation is frozen. */
const FROZEN: Screen[] = ["main", "campaign", "special", "tutorial", "settings", "menu", "garage", "paused"];

/**
 * Top-level state machine and navigation:
 *   Main menu -> Campaign / Free Play / Garage / Tutorial / Settings
 *   Event or Free Play -> Race preparation -> Countdown -> Race -> Results -> next / again / back
 */
export class Game {
  readonly input: Input;
  readonly renderer: Renderer;
  readonly camera = new Camera();
  readonly hud = new Hud();
  readonly audio = new Audio();
  /** The Secret soundtrack (and the boss theme). */
  readonly music = new Music();
  /** The Battle Drive soundtrack (generated in the game); the Secret tracks are the alternative. */
  readonly soundtrack = new Soundtrack();
  /** Soundtrack intensity, smoothed; and when the player last hit someone (race time). */
  private musicHeat = 0.3;
  private lastHitAt = -99;
  /** ??? arrived in this race: its theme plays whether or not the soundtrack is unlocked. */
  private bossMusic = false;
  /** ??? was beaten by the player for the first time in this race. */
  private unlockedThisRace = false;
  readonly menu: Menu;
  readonly garage: Garage;
  readonly progress: Progress;
  private mainMenu: MainMenu;
  private campaignScreen: CampaignScreen;
  private specialScreen: SpecialScreen;
  private tutorialScreen: TutorialScreen;
  private settingsScreen: SettingsScreen;
  private loop: GameLoop;
  race: Race | null = null;
  screen: Screen = "main";
  private lastSetup: RaceSetup | null = null;
  /** Where race preparation, the garage and settings return to. */
  private prepBack: Screen = "main";
  private garageBack: Screen = "main";
  private settingsBack: Screen = "main";
  private lesson: LessonTracker | null = null;
  private playerControl: ControlInput = newControl();
  private autopilot: boolean;
  private resultsRefresh = 0;
  private wasJammed = false;
  /** Elimination: were you last of the cars still running last frame (for the one-off warning)? */
  private wasLastAlive = false;
  private lastCount = -1;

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
    this.applyOptions();

    this.menu = new Menu(
      {
        onStart: (setup) => {
          this.audio.confirm();
          this.startRace(setup);
        },
        onResume: () => this.setPaused(false),
        onRestart: () => this.lastSetup && this.startRace(this.lastSetup),
        onQuit: () => this.leaveRace(),
        onGarage: (carId?: string) => this.toGarage(carId),
        onBack: () => this.go(this.prepBack),
        onNext: () => this.next(),
        onPauseSettings: () => this.toSettings("paused"),
      },
      this.progress,
      assets.failed,
    );
    this.garage = new Garage(this.progress, () => this.go(this.garageBack), storage !== null);
    this.mainMenu = new MainMenu(this.progress, {
      campaign: () => this.go("campaign"),
      special: () => this.go("special"),
      freePlay: () => this.toPrep(null, "main"),
      garage: () => this.toGarage(),
      tutorial: () => this.go("tutorial"),
      settings: () => this.toSettings("main"),
    });
    this.campaignScreen = new CampaignScreen(this.progress, (id) => this.toPrep(id, "campaign"));
    this.specialScreen = new SpecialScreen(this.progress, (id) => this.toPrep(id, "special"));
    this.tutorialScreen = new TutorialScreen(this.progress, (id) => this.startLesson(id));
    this.settingsScreen = new SettingsScreen(this.progress, this.input, () => this.applyOptions());
    document.querySelectorAll<HTMLElement>("[data-back]").forEach((b) =>
      b.addEventListener("click", () => (this.screen === "settings" ? this.go(this.settingsBack) : this.go("main"))),
    );
    document.getElementById("btn-lesson-next")!.addEventListener("click", () => this.next());
    document.getElementById("btn-lesson-list")!.addEventListener("click", () => this.leaveRace());
    // Interface click sound for every button.
    document.addEventListener("click", (e) => {
      const b = (e.target as HTMLElement).closest("button");
      if (b && b.id !== "btn-start" && !b.disabled) this.audio.click();
    });

    this.loop = new GameLoop(
      (dt) => this.step(dt),
      (alpha, frameDt) => this.render(alpha, frameDt),
      () => FROZEN.includes(this.screen),
    );

    // Pause automatically when the tab or window loses focus.
    window.addEventListener("blur", () => this.autoPause());
    document.addEventListener("visibilitychange", () => {
      if (document.hidden) this.autoPause();
    });

    this.go("main");
    this.loop.start();
  }

  /** Push saved options into the systems that use them. */
  private applyOptions(): void {
    const o = this.progress.data.options;
    this.input.setBindings(o.bindings);
    this.audio.setVolumes(o.volume, o.engineVolume);
    this.music.volume = o.musicVolume * o.volume;
    this.soundtrack.volume = o.musicVolume * o.volume;
    this.renderer.shakeEnabled = o.shake;
    this.renderer.effectsQuality = o.effects === "reduced" ? "reduced" : "full";
    this.renderer.minimapEnabled = o.minimap;
    this.renderer.showFps = o.showFps;
    // Key hints always show the current bindings.
    document.getElementById("hud-keys")!.innerHTML = keyHints(this.input.bindings, true);
    document.getElementById("main-keys")!.textContent = keyHints(this.input.bindings, false);
    document.getElementById("prep-keys")!.textContent = keyHints(this.input.bindings, false);
  }

  /**
   * Which music should be playing.
   *
   * The Battle Drive soundtrack (the default): Garage Lights in the menus, Overdrive in races,
   * Crossfire in Battle and Takeover, Prototype in Contracts and Debrief on the results screen.
   * The race pieces follow the action (see raceHeat).
   *
   * The Secret soundtrack (once unlocked and chosen in Settings) replaces it: Prelude in the
   * menus, Action in races from the end of the countdown.
   *
   * ??? brings Action with it whatever the setting. Paused races muffle the music.
   */
  private updateMusic(dt: number): void {
    const o = this.progress.data.options;
    const secret = this.progress.secretUnlocked && o.soundtrack === "secret";
    const race = this.race;
    const inRace = !!race && (this.screen === "race" || this.screen === "paused" || (this.screen === "settings" && this.settingsBack === "paused"));
    let track: MusicTrack | null = null;
    let piece: PieceId | null = null;
    if (inRace) {
      if (this.bossMusic || (secret && race!.state !== "countdown")) track = "action";
      else if (!secret) {
        const contract = !!this.lastSetup?.eventId && getEvent(this.lastSetup.eventId).division === SPECIAL_DIVISION;
        piece = contract ? "prototype" : race!.mode === "battle" || race!.mode === "takeover" ? "crossfire" : "overdrive";
      }
    } else if (secret) track = "prelude";
    else piece = this.screen === "results" ? "debrief" : "garage";
    this.music.play(track);
    this.music.setMuffled(inRace && this.screen !== "race");
    this.music.update(dt);

    this.musicHeat += ((inRace ? this.raceHeat() : 0.3) - this.musicHeat) * Math.min(1, dt * 1.2);
    this.soundtrack.play(piece);
    this.soundtrack.setIntensity(this.musicHeat);
    this.soundtrack.setTruck(inRace && !!race!.truck && race!.truckDriver === race!.player);
    this.soundtrack.setDucked(inRace && race!.state !== "finished" && race!.driven.combat.disabled);
    this.soundtrack.setMuffled(inRace && this.screen !== "race");
    this.soundtrack.update(dt);
  }

  /**
   * How hot the race is for the player, 0..1, for the adaptive soundtrack: quiet on the grid,
   * then up with rivals close by, with fighting (being hit or hitting someone in the last few
   * seconds), with the stakes (the last lap, the last minute of a battle, someone one point from
   * winning) and with the player's car badly damaged or driving the Takeover truck.
   */
  private raceHeat(): number {
    const race = this.race!;
    if (race.state === "countdown") return 0.05;
    if (race.state === "finished") return 0.35;
    const me = race.driven;
    let heat = 0.32;
    let near = Infinity;
    for (const o of race.vehicles) {
      if (o === me || o.parked || o.isDecoy || o.combat.disabled || me.isTeammate(o)) continue;
      near = Math.min(near, Math.hypot(o.x - me.x, o.y - me.y));
    }
    heat += near < 25 ? 0.18 : near < 60 ? 0.09 : 0;
    if (me.combat.sinceAttacked < 3) heat += 0.2;
    if (race.time - this.lastHitAt < 3) heat += 0.2;
    if (me.combat.health < me.combat.maxHealth * 0.3) heat += 0.08;
    const t = race.battleTarget;
    if (race.mode === "battle" || race.mode === "takeover") {
      const scores = race.mode === "takeover" ? race.racers.map((v) => v.points) : race.racers.map((v) => v.combat.takedowns);
      if (t.seconds - race.time < 45 || Math.max(...scores) >= t.takedowns - 1) heat += 0.15;
    } else if (race.player.lap >= race.config.laps) heat += 0.15;
    if (race.truck && race.truckDriver === race.player) heat += 0.1;
    return Math.min(1, heat);
  }

  private autoPause(): void {
    if (this.screen === "race" && this.race && this.race.state !== "finished") this.setPaused(true);
  }

  // ================================================================= navigation
  /** Show a menu screen. Leaving a race this way discards it. */
  go(screen: Screen): void {
    if (screen === "paused" && this.race) {
      this.screen = "paused";
      this.menu.showScreen("pause");
      return;
    }
    if (!["race", "paused", "results"].includes(screen) && !(screen === "settings" && this.settingsBack === "paused")) this.dropRace();
    this.screen = screen;
    this.hud.show(false);
    this.menu.showScreen(screen as ScreenName);
    if (screen === "main") this.mainMenu.refresh();
    else if (screen === "campaign") this.campaignScreen.refresh();
    else if (screen === "special") this.specialScreen.refresh();
    else if (screen === "tutorial") this.tutorialScreen.refresh();
    else if (screen === "settings") this.settingsScreen.render();
    else if (screen === "garage") this.garage.open();
  }

  private dropRace(): void {
    this.race = null;
    this.lesson = null;
    this.hud.hideLesson();
  }

  private toPrep(eventId: string | null, back: Screen): void {
    this.prepBack = back;
    this.menu.prepare(eventId);
    this.go("menu");
  }

  private toGarage(showCar?: string): void {
    if (showCar) this.garage.showCar(showCar);
    this.garageBack = this.screen === "results" ? this.leaveTarget() : this.screen === "menu" ? "menu" : "main";
    this.go("garage");
  }

  private toSettings(back: Screen): void {
    this.settingsBack = back;
    this.go("settings");
  }

  /** Where "back" goes from a race, its pause menu, or its results. */
  private leaveTarget(): Screen {
    const s = this.lastSetup;
    if (s?.lessonId) return "tutorial";
    if (s?.eventId) return "menu";
    return "menu";
  }

  private leaveRace(): void {
    const target = this.leaveTarget();
    if (target === "menu") this.menu.prepare(this.lastSetup?.eventId ?? null);
    this.go(target);
  }

  /** The Next button on results / lesson panel: next campaign event or next lesson. */
  private next(): void {
    const s = this.lastSetup;
    if (!s) return;
    if (s.lessonId) {
      const i = LESSONS.findIndex((l) => l.id === s.lessonId);
      if (i >= 0 && i < LESSONS.length - 1) this.startLesson(LESSONS[i + 1].id);
      else this.go("tutorial");
      return;
    }
    if (s.eventId && getEvent(s.eventId).division === SPECIAL_DIVISION) {
      this.go("special");
      return;
    }
    if (s.eventId) {
      const nxt = this.nextEvent(s.eventId);
      if (nxt) this.toPrep(nxt, "campaign");
      else this.go("campaign");
    }
  }

  /** The first uncleared, unlocked event after this one (or any uncleared unlocked event). */
  private nextEvent(currentId: string): string | null {
    const i = EVENTS.findIndex((e) => e.id === currentId);
    const order = [...EVENTS.slice(i + 1), ...EVENTS.slice(0, i + 1)];
    const open = order.filter((e) => e.division !== SPECIAL_DIVISION && this.progress.divisionUnlocked(e.division));
    return (open.find((e) => !this.progress.data.campaign[e.id]?.cleared) ?? open.find((e) => e.id !== currentId))?.id ?? null;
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

  // ================================================================= starting races
  startRace(setup: RaceSetup): void {
    this.lastSetup = setup;
    this.bossMusic = false;
    this.lastHitAt = -99;
    this.unlockedThisRace = false;
    this.lesson = null;
    this.hud.hideLesson();
    this.hud.goal = null;
    const pr = this.progress;
    const upgrades = pr.car(setup.carId).upgrades;
    let config: RaceConfig;

    if (setup.lessonId) {
      const L = getLesson(setup.lessonId);
      config = {
        trackId: L.track,
        mode: L.mode,
        laps: L.laps,
        playerCarId: setup.carId,
        // Lessons lend the generic items they teach; the practice race uses your own preset.
        playerLoadout: L.loadout ?? pr.loadoutFor(setup.carId),
        playerUpgrades: upgrades,
        rivals: L.rivals,
        difficulty: L.difficulty ?? "standard",
      };
      this.lesson = new LessonTracker(L);
    } else if (setup.eventId) {
      const e = getEvent(setup.eventId);
      config = eventConfig(e, setup.carId, pr.loadoutFor(setup.carId), upgrades);
      if (e.targetLap !== undefined) this.hud.goal = { label: "TARGET", text: formatTime(e.targetLap) };
    } else {
      config = { ...freePlayConfig(setup, pr.loadoutFor(setup.carId), upgrades), autopilot: this.autopilot };
      if (setup.mode === "street") {
        // A new city from the menu; Race Again keeps the same streets. ??? is rolled every time.
        if (setup.citySeed === undefined) setup.citySeed = newCitySeed();
        config.trackId = streetTrackId(setup.citySeed);
        const d = setup.difficulty;
        config.street = {
          police: { rookie: 2, standard: 3, expert: 4, master: 4 }[d] ?? 3,
          policeLevel: { rookie: 1, standard: 2, expert: 3, master: 4 }[d] ?? 2,
          boss: pr.rollBoss(),
        };
      }
      if (setup.mode === "timeTrial") {
        const rec = pr.data.records[setup.trackId];
        this.hud.goal = { label: "RECORD", text: rec ? `${formatTime(rec.lap)} ${getCar(rec.car).name}` : "none yet" };
      }
    }

    this.race = new Race(config);
    this.renderer.setRace(this.race);
    this.camera.mode = this.progress.data.options.camera === "full" ? "full" : "follow";
    this.camera.jump();
    this.input.clear();
    this.lastCount = -1;
    this.screen = "race";
    this.menu.showScreen(null);
    this.hud.show(true);
    this.hud.setMode(this.race.combat.enabled);
    if (this.lesson) this.showLessonStep(false);
  }

  startLesson(id: string): void {
    const s = this.progress.data.settings;
    this.startRace({
      carId: this.progress.data.selectedCar, laps: 3, difficulty: "rookie", field: "mixed", mode: "battleRace", rivalTech: "stock",
      trackId: s.track, opponents: 3, personality: "tactical", lessonId: id,
    });
  }

  private showLessonStep(advanced: boolean): void {
    const t = this.lesson;
    if (!t) return;
    const L = t.lesson;
    const i = LESSONS.findIndex((l) => l.id === L.id);
    const step = L.steps[t.step];
    const last = i === LESSONS.length - 1;
    document.getElementById("btn-lesson-next")!.classList.toggle("hidden", last);
    this.hud.showLesson(`Lesson ${i + 1} · ${L.title}`, t.step, L.steps.length, step ? step.text : `${L.title}: done. Keep driving, or move on.`, step?.keys, advanced);
  }

  // ================================================================= simulation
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
    this.playerControl.thrust = (inp.consume("thrustRight") ? 1 : 0) - (inp.consume("thrustLeft") ? 1 : 0);
    this.playerControl.select = inp.consume("weapon1") ? 0 : inp.consume("weapon2") ? 1 : inp.consume("weapon3") ? 2 : inp.consume("weapon4") ? 3 : -1;
    const wasFinished = race.state === "finished";
    race.step(dt, this.playerControl);

    // Countdown beeps.
    if (race.state === "countdown") {
      const c = Math.ceil(race.countdown);
      if (c !== this.lastCount) {
        this.lastCount = c;
        this.audio.countdownBeep(false);
      }
    }

    // Feedback for this step's events (visual and audio only).
    const ev = race.events;
    const cev = race.combat.events;
    for (const d of cev.damage) if (d.attacker === race.driven && d.victim !== race.driven) this.lastHitAt = race.time;
    this.audio.raceEvents(race, ev, cev);
    const me = race.driven;
    for (const h of ev.carHits) {
      this.renderer.addSparks(h.x, h.y, h.impact);
      if ((h.a === me || h.b === me) && h.impact > 4) this.renderer.addShake(Math.min(8, h.impact));
    }
    for (const h of ev.wallHits) {
      this.renderer.addSparks(h.x, h.y, h.impact, h.vehicle.wallSide < 0 ? race.track.def.theme.left : race.track.def.theme.right);
      if (h.vehicle === me && h.impact > 5) this.renderer.addShake(Math.min(6, h.impact * 0.6));
    }
    for (const s of cev.shots) this.renderer.addShot(s);
    for (const p of cev.pulses) {
      this.renderer.addPulse(p.x, p.y, p.radius, p.kind, p.heading, p.arc);
      const d = Math.hypot(p.x - me.x, p.y - me.y);
      if (p.kind === "explosion" && d < 16) this.renderer.addShake(9 * (1 - d / 16));
    }
    for (const v of cev.shieldHits) this.renderer.addShieldHit(v, false);
    for (const v of cev.shieldBreaks) {
      this.renderer.addShieldHit(v, true);
      if (v.isPlayer) this.hud.flash("SHIELD DOWN", 1.4, "bad");
    }
    for (const v of cev.phased) if (v.isPlayer) this.hud.flash("PHASE MINE  ·  CONTROLS REVERSED", 1.8, "bad");
    for (const v of cev.scrambles) {
      this.renderer.addSpark(v.x, v.y, "scramble");
      if (v === race.driven) this.hud.flash("SCRAMBLED  ·  CONTROLS REVERSED", 1.8, "bad");
    }
    for (const r of cev.radiant) this.renderer.addSpark(r.x, r.y, "radiant");
    if (me.combat.status.has("jam") && !this.wasJammed) this.hud.flash("JAMMED  ·  TARGET LOCKS LOST", 1.6, "bad");
    this.wasJammed = me.combat.status.has("jam");
    for (const t of cev.takedowns) {
      this.renderer.addTakedown(t.victim);
      const who = t.attacker ? (t.attacker.isPlayer ? "YOU" : t.attacker.driverName.toUpperCase()) : null;
      const victim = t.victim.isPlayer ? "YOU" : t.victim.driverName.toUpperCase();
      if (t.victim.isPlayer) {
        this.hud.flash(who ? `DISABLED BY ${who}` : "DISABLED  ·  CRASH", 2.2, "bad");
        this.renderer.addShake(10);
      } else if (t.attacker?.isPlayer) {
        this.hud.flash(`TAKEDOWN  ·  ${victim} DISABLED`, 2.2, "good");
        this.renderer.addShake(5);
        // The Rho: an explosive takedown while driving the Boson.
        if (t.explosive && t.attacker.def.id === "boson" && this.progress.earnRho()) {
          this.hud.flash("EXPLOSIVE TAKEDOWN IN THE BOSON  ·  RHO UNLOCKED (RELIC) + EMBER VEIL", 4, "good");
        }
      } else this.hud.feed(who ? `${who} disabled ${victim}` : `${victim} crashed out`);
    }
    // Street Race: police and ??? arriving, units taken off the road, the boss beaten.
    for (const v of ev.spawns) {
      if (v.boss) {
        this.bossMusic = true;
        this.hud.flash("WARNING  ·  ???  IS ON THE GRID  ·  TAKE IT OUT OR BEAT IT TO THE LINE", 4, "bad");
        this.renderer.addBossArrival(v);
        this.renderer.addShake(6);
      } else if (v.police) {
        this.hud.flash(`POLICE  ·  ${v.driverName.toUpperCase()} IS IN PURSUIT`, 2, "bad");
      }
    }
    for (const v of ev.retired) {
      this.renderer.addElimination(v);
      if (v.police) this.hud.feed(`${v.driverName} is off the road`);
    }
    if (ev.bossDefeated) {
      if (ev.bossDefeated.byPlayer) {
        const first = this.autopilot ? false : this.progress.defeatBoss();
        if (first) this.unlockedThisRace = true;
        const how = ev.bossDefeated.how === "finish" ? "BEATEN TO THE LINE" : "DEFEATED";
        this.hud.flash(first ? `???  ${how}  ·  EXTREME WHEELIE UNLOCKED` : `???  ${how}`, 4, "good");
      } else {
        const by = ev.bossDefeated.by;
        this.hud.flash(`???  WAS TAKEN DOWN${by ? ` BY ${by.driverName.toUpperCase()}` : ""}`, 3, undefined);
      }
    }
    for (const e of ev.eliminations) {
      this.renderer.addElimination(e.vehicle);
      const who = e.vehicle.isPlayer ? "YOU" : e.vehicle.driverName.toUpperCase();
      const why = e.reason === "lap" ? `LAST ACROSS THE LINE ON LAP ${e.lap}` : `DISABLED ${race.strikes} TIMES`;
      if (e.vehicle.isPlayer) {
        this.hud.flash(`ELIMINATED  ·  ${why}  ·  ${ordinal(e.place).toUpperCase()}`, 3.5, "bad");
        this.renderer.addShake(8);
      } else {
        const left = race.alive.length;
        this.hud.flash(`${who} ELIMINATED  ·  ${why}  ·  ${left} LEFT`, 2.2, left === 1 && race.alive[0] === me ? "good" : undefined);
      }
    }
    if (race.mode === "elimination" && race.state === "racing" && !me.eliminated) {
      // Warn once each time you drop to last of the cars still running.
      const alive = race.alive;
      const last = alive.length > 1 && race.standings.indexOf(me) === alive.length - 1;
      if (last && !this.wasLastAlive && race.time > 2) this.hud.flash("LAST PLACE  ·  OUT AT THE END OF THIS LAP", 2.2, "bad");
      this.wasLastAlive = last;
    }
    for (const l of ev.lapsCompleted) {
      if (l.vehicle.isPlayer && !l.vehicle.finished) {
        const best = l.time === l.vehicle.bestLapTime && l.vehicle.lapTimes.length > 1;
        const fastest = race.fastestLap?.vehicle === l.vehicle && race.fastestLap.time === l.time && race.time > 1 && race.racers.length > 1;
        const finalLap = race.mode !== "elimination" && l.lap === race.config.laps - 1;
        const note = fastest ? "  ·  FASTEST LAP" : best ? "  ·  PERSONAL BEST" : "";
        this.hud.flash(`${finalLap ? "FINAL LAP  ·  " : ""}LAP ${l.lap}  ${formatTime(l.time)}${note}`, 2.6);
      }
    }
    // Takeover: the supertruck changing hands, and the X-52's unlock count.
    for (const t of ev.takeovers) {
      const p = race.player;
      if (t.by === p) this.hud.flash("SUPERTRUCK TAKEN  ·  DISABLE CARS FOR POINTS", 2.6, "good");
      else if (t.from === p) this.hud.flash("TRUCK LOST  ·  BACK IN YOUR CAR", 2.4, "bad");
      else if (t.by) this.hud.flash(`${t.by.driverName.toUpperCase()} TOOK THE SUPERTRUCK`, 2);
      else if (t.from) this.hud.flash("THE SUPERTRUCK IS NEUTRAL AGAIN", 2);
    }
    if (race.truck && race.truckDriver === race.player && !this.autopilot) {
      for (const t of cev.takedowns) {
        if (t.attacker !== race.truck || t.victim === race.truck) continue;
        if (this.progress.addTruckTakedown()) this.hud.flash("30 TAKEDOWNS IN THE TRUCK  ·  X-52 UNLOCKED (RELIC)", 4, "good");
      }
    }
    if (race.mode !== "battle" && race.mode !== "takeover") {
      for (const o of ev.overtakes) {
        if (o.by.eliminated || o.on.eliminated) continue;
        if (race.time < 1.5) break; // ignore the grid shuffle right at the start
        if (o.by.isPlayer) this.hud.flash(`UP TO ${ordinal(o.by.place).toUpperCase()}  ·  PASSED ${o.on.driverName.toUpperCase()}`, 1.8);
        else if (o.on.isPlayer) this.hud.flash(`${o.by.driverName.toUpperCase()} PASSED YOU  ·  ${ordinal(o.on.place).toUpperCase()}`, 1.8);
      }
    }

    // Tutorial progress.
    if (this.lesson && this.lesson.update(race, dt)) {
      this.audio.lessonStep();
      if (this.lesson.done && this.progress.completeLesson(this.lesson.lesson.id)) {
        this.hud.flash("TUTORIAL COMPLETE  ·  BOSON UNLOCKED (RELIC)", 4, "good");
      }
      this.showLessonStep(true);
    }

    if (!wasFinished && race.state === "finished") this.finishRace(race);
  }

  /** Finalise the event exactly once: rewards, campaign record, lap record, then the results screen. */
  private finishRace(race: Race): void {
    const s = this.lastSetup!;
    const me = race.player;
    const pr = this.progress;
    let reward: RaceReward | null = null;
    const extra: ResultsExtra = {};
    if (!race.rewarded && me.finished && !this.autopilot) {
      race.rewarded = true;
      if (s.lessonId) {
        const done = !this.lesson || this.lesson.done;
        extra.outcome = done
          ? { ok: true, html: "<b>LESSON COMPLETE</b> · Tutorials pay no credits." }
          : { ok: false, html: "<b>LESSON NOT COMPLETE</b> · Replay it to finish the remaining steps." };
        const i = LESSONS.findIndex((l) => l.id === s.lessonId);
        extra.next = i < LESSONS.length - 1 ? "NEXT LESSON" : null;
        extra.again = "REPLAY LESSON";
      } else {
        reward = computeReward(race);
        pr.addCredits(reward.total);
        const st = pr.data.stats;
        st.races++;
        if (race.teamResult ? race.teamResult.winner === me.team : me.place === 1 && race.racers.length > 1) st.wins++;
        if (race.mode === "street") pr.recordStreet(race.boss !== null);
        st.takedowns += me.combat.takedowns;
        if (race.mode === "street" && this.unlockedThisRace) {
          extra.outcome = { ok: true, html: "<b>??? DEFEATED</b> · Extreme Wheelie unlocked (Relic: fits every item) · the <b>Secret</b> soundtrack can now be turned on in Settings" };
        }
        if (race.mode === "timeTrial" && pr.recordLap(race.track.def.id, me.bestLapTime, me.def.id)) {
          extra.outcome = { ok: true, html: `<b>NEW TRACK RECORD</b> · ${race.track.def.name} ${formatTime(me.bestLapTime)} in the ${me.def.name}` };
        }
        if (s.eventId) {
          const e = getEvent(s.eventId);
          const wasCleared = !!pr.data.campaign[e.id]?.cleared;
          const bonus = pr.recordEvent(e.id, { finished: me.finished, place: me.place, bestLap: me.bestLapTime, teamWon: race.teamResult?.winner === me.team });
          const cleared = pr.data.campaign[e.id].cleared;
          if (bonus) {
            reward.lines.push({ label: "First clear bonus", credits: bonus });
            reward.total += bonus;
          }
          const special = e.division === SPECIAL_DIVISION;
          const got = cleared && e.unlocks ? pr.grantUnlocks(e.id) : [];
          extra.outcome = cleared
            ? { ok: true, html: `<b>${wasCleared ? "EVENT CLEARED AGAIN" : special ? "CONTRACT COMPLETE" : "EVENT CLEARED"}</b> · ${e.name}${bonus ? ` · first clear +${bonus} credits` : ""}${got.length ? ` · <b>Unlocked:</b> ${got.join(", ")}` : ""}` }
            : { ok: false, html: `<b>NOT CLEARED</b> · ${e.name} · goal: ${eventGoal(e)}` };
          // The Nuke Phantom: any Championship event cleared in the Nuke.
          if (cleared && e.division === "championship" && me.def.id === "nuke" && pr.earnPhantom()) {
            extra.outcome!.html += " · <b>NUKE PHANTOM UNLOCKED</b> (Relic)";
          }
          extra.next = cleared && !special ? "NEXT EVENT" : null;
          extra.again = cleared ? "RACE AGAIN" : "RETRY";
        }
        if (race.teamResult && !s.eventId) extra.outcome = teamOutcome(race);
        pr.persist();
      }
    }
    if (race.teamResult && s.eventId && extra.outcome) extra.outcome.html = teamOutcome(race).html + "<br>" + extra.outcome.html;
    this.screen = "results";
    this.menu.showResults(race, reward, pr.data.credits, extra);
  }

  // ================================================================= frame
  /** Once per display frame. Handles view-only input (camera, pause / back) and drawing. */
  private render(alpha: number, frameDt: number): void {
    const race = this.race;
    const inp = this.input;

    if (inp.consume("pause")) {
      if (this.screen === "race") this.setPaused(true);
      else if (this.screen === "paused") this.setPaused(false);
      else if (this.screen === "settings") this.go(this.settingsBack);
      else if (["campaign", "special", "tutorial"].includes(this.screen)) this.go("main");
      else if (this.screen === "menu") this.go(this.prepBack);
      else if (this.screen === "garage") this.go(this.garageBack);
    }
    this.audio.frame(race, this.screen === "race" || this.screen === "results");
    this.updateMusic(frameDt);
    if (!race || this.screen === "settings") return;

    if (this.screen === "race" || this.screen === "paused" || this.screen === "results") {
      if (inp.consume("camera")) this.camera.toggleMode();
      if (inp.consume("zoomReset")) this.camera.resetZoom();
      const wheel = inp.consumeWheel();
      if (wheel) this.camera.zoomBy(wheel);
    }

    const paused = FROZEN.includes(this.screen);
    const a = paused ? 1 : alpha;
    // Team Elimination: once you are out, the camera rides with a teammate still running.
    const p = race.focus;
    const px = lerp(p.prevX, p.x, a), py = lerp(p.prevY, p.y, a);
    this.camera.update(frameDt, p, px, py, race.track, this.renderer.viewW, this.renderer.viewH);
    this.renderer.draw(race, this.camera, a, frameDt, paused);
    this.hud.update(race, this.camera.mode, frameDt);

    if (this.screen === "results") {
      this.resultsRefresh -= frameDt;
      if (this.resultsRefresh <= 0) {
        this.resultsRefresh = 0.5;
        this.menu.refreshResults(race);
      }
    }
  }
}

/** The results banner for a team race: who won, and how. */
function teamOutcome(race: Race): { ok: boolean; html: string } {
  const r = race.teamResult!;
  const won = r.winner === race.player.team;
  const name = `TEAM ${TEAMS[r.winner].name.toUpperCase()}`;
  const how =
    r.how === "finish" ? `${race.standings.find((v) => v.place === 1)?.driverName ?? "Their car"} crossed the line first` :
    r.how === "wipeout" ? "the other team was eliminated" :
    r.how === "points" ? `first to ${race.battleTarget.takedowns} takedowns (${r.scores[0]}–${r.scores[1]})` :
    `ahead when time ran out (${r.scores[0]}–${r.scores[1]})`;
  return { ok: won, html: `<b>${won ? "YOUR TEAM WINS" : "YOUR TEAM LOSES"}</b> · <span style="color:${TEAMS[r.winner].color}">${name}</span> · ${how}` };
}
