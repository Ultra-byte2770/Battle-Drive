import type { Difficulty } from "../ai/RacingAI.js";
import { formatTime, ordinal } from "../core/math.js";
import { CARS, getCar } from "../data/cars.js";
import { MANUFACTURER_NAMES } from "../data/equipment.js";
import { equipmentAtLevel, getItem, isWeapon, upgradedStats, weaponAtLevel } from "../progression/Economy.js";
import type { RaceReward } from "../progression/Rewards.js";
import { PRESETS_PER_CAR, Progress } from "../progression/Save.js";
import { GameMode, Race } from "../race/Race.js";
import { carCardHtml, itemSummary } from "./CarCard.js";

const $ = <T extends HTMLElement = HTMLElement>(id: string): T => document.getElementById(id) as T;

export interface MenuCallbacks {
  onStart(setup: RaceSetup): void;
  onResume(): void;
  onRestart(): void;
  /** Back to race preparation. */
  onQuit(): void;
  onGarage(): void;
}

export type FieldType = "mixed" | "mirror";
export type RivalTech = "stock" | "matched";
export interface RaceSetup {
  carId: string;
  laps: number;
  difficulty: Difficulty;
  field: FieldType;
  mode: GameMode;
  rivalTech: RivalTech;
}

export type ScreenName = "menu" | "garage" | "pause" | "results" | null;

/** Race preparation, pause and results screens. The garage lives in Garage.ts. */
export class Menu {
  constructor(
    private readonly cb: MenuCallbacks,
    private readonly progress: Progress,
    private readonly failedArt: string[],
  ) {
    const s = progress.data.settings;
    this.segmented("lap-options", String(s.laps), (v) => (s.laps = Number(v)));
    this.segmented("mode-options", s.mode, (v) => (s.mode = v));
    this.segmented("difficulty-options", s.difficulty, (v) => (s.difficulty = v));
    this.segmented("field-options", s.field, (v) => (s.field = v));
    this.segmented("tech-options", s.rivalTech, (v) => (s.rivalTech = v));

    $("car-cards").addEventListener("click", (e) => {
      const card = (e.target as HTMLElement).closest<HTMLElement>(".car-card");
      if (!card) return;
      progress.selectCar(card.dataset.car!);
      this.refresh();
    });
    $<HTMLSelectElement>("sel-preset").addEventListener("change", (e) => {
      progress.selectPreset(progress.data.selectedCar, Number((e.target as HTMLSelectElement).value));
      this.refresh();
    });
    $("btn-start").addEventListener("click", () => this.cb.onStart(this.setup));
    $("btn-to-garage").addEventListener("click", () => this.cb.onGarage());
    $("btn-edit-loadout").addEventListener("click", () => this.cb.onGarage());
    $("btn-resume").addEventListener("click", () => this.cb.onResume());
    $("btn-restart").addEventListener("click", () => this.cb.onRestart());
    $("btn-quit").addEventListener("click", () => this.cb.onQuit());
    $("btn-again").addEventListener("click", () => this.cb.onRestart());
    $("btn-setup").addEventListener("click", () => this.cb.onQuit());
    $("btn-garage").addEventListener("click", () => this.cb.onGarage());
    if (failedArt.length) {
      const warn = $("asset-warning");
      warn.textContent = `Vehicle artwork failed to load for: ${failedArt.join(", ")}. Check the assets/cars folder.`;
      warn.classList.remove("hidden");
    }
    this.refresh();
  }

  private get setup(): RaceSetup {
    const s = this.progress.data.settings;
    return {
      carId: this.progress.data.selectedCar,
      laps: s.laps,
      difficulty: s.difficulty as Difficulty,
      field: s.field as FieldType,
      mode: s.mode as GameMode,
      rivalTech: s.rivalTech as RivalTech,
    };
  }

  private segmented(id: string, initial: string, onPick: (value: string) => void): void {
    const root = $(id);
    const buttons = [...root.querySelectorAll<HTMLButtonElement>("button")];
    const mark = (v: string): void => buttons.forEach((o) => o.classList.toggle("on", o.dataset.v === v));
    if (buttons.some((b) => b.dataset.v === initial)) mark(initial);
    buttons.forEach((b) =>
      b.addEventListener("click", () => {
        onPick(b.dataset.v!);
        mark(b.dataset.v!);
        this.progress.persist(); // race settings are remembered
      }),
    );
  }

  /** Redraw everything that depends on progress: credits, upgraded car stats, the chosen preset. */
  refresh(): void {
    const pr = this.progress;
    const carId = pr.data.selectedCar;
    $("prep-credits").textContent = pr.data.credits.toLocaleString("en-US");
    $("car-cards").innerHTML = CARS.map((c) => carCardHtml(c, upgradedStats(c.stats, pr.car(c.id).upgrades), { artFailed: this.failedArt.includes(c.id) })).join("");
    document.querySelectorAll<HTMLElement>("#car-cards .car-card").forEach((el) => el.classList.toggle("sel", el.dataset.car === carId));

    const car = pr.car(carId);
    const sel = $<HTMLSelectElement>("sel-preset");
    sel.innerHTML = car.presets.map((p, i) => `<option value="${i}">${i + 1}. ${escapeHtml(p.name)}</option>`).join("");
    sel.value = String(car.activePreset);
    const lo = pr.loadoutFor(carId);
    const line = (key: string, id: string | null): string => {
      if (!id) return `<b>${key}</b> No equipment.`;
      const base = getItem(id);
      const lvl = lo.levels?.[id] ?? 1;
      const item = isWeapon(base) ? weaponAtLevel(base, lvl) : equipmentAtLevel(base, lvl);
      const tag = item.manufacturer ? ` <i class="excl">${MANUFACTURER_NAMES[item.manufacturer]}</i>` : "";
      return `<b>${key} ${item.name}</b> <i class="lvl">L${lvl}</i>${tag} ${itemSummary(item)}. ${item.blurb}`;
    };
    $("loadout-info").innerHTML = [line("1.", lo.weapons[0]), line("2.", lo.weapons[1]), line("Space.", lo.equipment)].join("<br>");
    $("loadout-note").textContent = `${getCar(carId).name} has ${PRESETS_PER_CAR} presets. Change what is installed, buy and upgrade in the garage.`;
  }

  showScreen(name: ScreenName): void {
    for (const id of ["menu", "garage", "pause", "results"]) $(id).classList.toggle("hidden", id !== name);
    if (name === "menu") this.refresh();
  }

  showResults(race: Race, reward: RaceReward | null, credits: number): void {
    const p = race.player;
    $("results-title").textContent = p.place === 1 ? "VICTORY" : `FINISHED ${ordinal(p.place).toUpperCase()}`;
    const box = $("results-reward");
    if (reward && reward.total > 0) {
      box.innerHTML =
        `<div class="rw-title">CREDITS EARNED</div>` +
        reward.lines.map((l) => `<div class="rw-line"><span>${l.label}</span><b>+${l.credits}</b></div>`).join("") +
        `<div class="rw-line total"><span>Total</span><b>+${reward.total}</b></div>` +
        `<div class="rw-balance">Balance ${credits.toLocaleString("en-US")} credits</div>`;
      box.classList.remove("hidden");
    } else box.classList.add("hidden");
    this.refreshResults(race);
    this.showScreen("results");
  }

  /** Called while the results screen is open so late finishers fill in live. */
  refreshResults(race: Race): void {
    const fastest = race.fastestLap;
    const winner = race.standings[0];
    const timeCell = (v: Race["standings"][number], i: number): string => {
      if (!v.finished) {
        const laps = race.lapsBehind(winner, v);
        return laps > 0 ? `+${laps} lap${laps > 1 ? "s" : ""}` : "racing…";
      }
      return i === 0 ? formatTime(v.finishTime) : "+" + (v.finishTime - winner.finishTime).toFixed(3);
    };
    $("results-table").innerHTML =
      `<div class="rrow hdr"><span>Pos</span><span>Vehicle</span><span>Driver</span><span>Time / gap</span><span>Best lap</span><span>${race.combat.enabled ? "Takedowns" : ""}</span><span>${race.combat.enabled ? "Disabled" : ""}</span></div>` +
      race.standings
        .map(
          (v, i) =>
            `<div class="rrow${v.isPlayer ? " me" : ""}"><span>${i + 1}</span>` +
            `<span><i class="chip" style="background:${v.def.color}"></i>${v.def.name}</span>` +
            `<span>${v.isPlayer ? "You" : v.driverName}</span>` +
            `<span>${timeCell(v, i)}</span>` +
            `<span class="${fastest && fastest.vehicle === v ? "fl" : ""}">${formatTime(v.bestLapTime)}</span>` +
            `<span>${race.combat.enabled ? v.combat.takedowns : ""}</span><span>${race.combat.enabled ? v.combat.timesDisabled : ""}</span></div>`,
        )
        .join("");

    // Lap-by-lap table.
    const cars = race.standings;
    let rows = "";
    for (let lap = 0; lap < race.config.laps; lap++) {
      rows += `<tr><td>Lap ${lap + 1}</td>`;
      for (const v of cars) {
        const t = v.lapTimes[lap];
        const cls = t === undefined ? "" : fastest && fastest.vehicle === v && fastest.time === t ? "fl" : t === v.bestLapTime ? "pb" : "";
        rows += `<td class="${cls}">${t === undefined ? "–" : t.toFixed(3)}</td>`;
      }
      rows += "</tr>";
    }
    $("results-laps").innerHTML =
      `<table><tr><th>Lap times</th>${cars.map((v) => `<th style="color:${v.def.color}">${v.isPlayer ? "You" : v.driverName}</th>`).join("")}</tr>${rows}</table>` +
      `<div class="legend">AI: ${race.difficulty.toUpperCase()} · <span style="color:#b6ff1a">green</span> personal best · <span style="color:#d58bff">purple</span> fastest lap of the race</div>`;
  }
}

export function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}
