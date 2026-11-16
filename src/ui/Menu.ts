import { formatTime, ordinal } from "../core/math.js";
import { CARS, CarDef, STAT_BAR_MAX } from "../data/cars.js";
import type { Difficulty } from "../ai/RacingAI.js";
import { DEFAULT_LOADOUT, EQUIPMENT, isCompatible, Loadout, MANUFACTURER_NAMES } from "../data/equipment.js";
import { getCar } from "../data/cars.js";
import { WEAPONS } from "../data/weapons.js";
import { GameMode, Race } from "../race/Race.js";
import { weaponSummary } from "./Hud.js";
import { assetUrl } from "../render/Assets.js";

const $ = <T extends HTMLElement = HTMLElement>(id: string): T => document.getElementById(id) as T;

export interface MenuCallbacks {
  onStart(setup: RaceSetup): void;
  onResume(): void;
  onRestart(): void;
  onQuit(): void;
}

export type FieldType = "mixed" | "mirror";
export interface RaceSetup {
  carId: string;
  laps: number;
  difficulty: Difficulty;
  field: FieldType;
  mode: GameMode;
  loadout: Loadout;
}

const STAT_ROWS: { key: keyof CarDef["stats"]; label: string; unit?: string }[] = [
  { key: "topSpeed", label: "Top speed", unit: "km/h" },
  { key: "acceleration", label: "Acceleration" },
  { key: "braking", label: "Braking" },
  { key: "handling", label: "Handling" },
  { key: "stability", label: "Stability" },
  { key: "mass", label: "Mass" },
  { key: "health", label: "Health" },
  { key: "energy", label: "Energy" },
];

/** Vehicle select, pause and results screens. */
export class Menu {
  private selected = CARS[0].id;
  private laps = 5;
  private difficulty: Difficulty = "standard";
  private field: FieldType = "mixed";
  private mode: GameMode = "battleRace";
  private loadout: Loadout = { weapons: [...DEFAULT_LOADOUT.weapons], equipment: DEFAULT_LOADOUT.equipment };

  /** Simple loadout picker until the garage arrives (Milestone 6): every item is available. */
  private buildLoadout(): void {
    const w = [$<HTMLSelectElement>("sel-w0"), $<HTMLSelectElement>("sel-w1")];
    const eq = $<HTMLSelectElement>("sel-eq");
    const sync = (): void => {
      // Generic items fit every car; exclusive items only fit cars from their manufacturer.
      const make = getCar(this.selected).manufacturer;
      const fits = WEAPONS.filter((d) => isCompatible(d, make));
      const fitsEq = EQUIPMENT.filter((d) => isCompatible(d, make));
      for (let i = 0; i < 2; i++) {
        if (!fits.some((d) => d.id === this.loadout.weapons[i])) {
          this.loadout.weapons[i] = fits.find((d) => d.id !== this.loadout.weapons[1 - i])!.id;
        }
      }
      if (this.loadout.equipment && !fitsEq.some((d) => d.id === this.loadout.equipment)) this.loadout.equipment = DEFAULT_LOADOUT.equipment;
      const group = (label: string, items: { id: string; name: string }[]): string =>
        items.length ? `<optgroup label="${label}">${items.map((d) => `<option value="${d.id}">${d.name}</option>`).join("")}</optgroup>` : "";
      const exclusive = `${MANUFACTURER_NAMES[make]} exclusive`;
      const wOpts = group(exclusive, fits.filter((d) => d.manufacturer)) + group("Generic", fits.filter((d) => !d.manufacturer));
      w[0].innerHTML = w[1].innerHTML = wOpts;
      eq.innerHTML = `<option value="">None</option>` + group(exclusive, fitsEq.filter((d) => d.manufacturer)) + group("Generic", fitsEq.filter((d) => !d.manufacturer));
      w[0].value = this.loadout.weapons[0];
      w[1].value = this.loadout.weapons[1];
      eq.value = this.loadout.equipment ?? "";
      $("loadout-note").textContent = `Exclusive ${MANUFACTURER_NAMES[make]} items fit any ${MANUFACTURER_NAMES[make]} car. Generic items fit every car.`;
      const info = this.loadout.weapons.map((id, i) => {
        const d = WEAPONS.find((x) => x.id === id)!;
        const tag = d.manufacturer ? ` <i class="excl">${MANUFACTURER_NAMES[d.manufacturer]}</i>` : "";
        return `<b>${i + 1}. ${d.name}</b>${tag} ${weaponSummary(d)}${d.interval ? `, ${d.interval}s` : ""}. ${d.blurb}`;
      });
      const e = EQUIPMENT.find((x) => x.id === this.loadout.equipment);
      const etag = e?.manufacturer ? ` <i class="excl">${MANUFACTURER_NAMES[e.manufacturer]}</i>` : "";
      info.push(e ? `<b>Space. ${e.name}</b>${etag} ${e.energy}${e.energyPerSecond ? " + " + e.energyPerSecond + "/s" : ""} en, ${e.cooldown}s cooldown. ${e.blurb}` : "<b>Space.</b> No equipment.");
      $("loadout-info").innerHTML = info.join("<br>");
    };
    w.forEach((sel, i) =>
      sel.addEventListener("change", () => {
        const other = 1 - i;
        // Two different weapons: picking the one in the other slot swaps them.
        if (sel.value === this.loadout.weapons[other]) this.loadout.weapons[other] = this.loadout.weapons[i];
        this.loadout.weapons[i] = sel.value;
        sync();
      }),
    );
    eq.addEventListener("change", () => {
      this.loadout.equipment = eq.value || null;
      sync();
    });
    this.syncLoadout = sync;
    sync();
  }

  private syncLoadout: () => void = () => {};

  private get setup(): RaceSetup {
    return { carId: this.selected, laps: this.laps, difficulty: this.difficulty, field: this.field, mode: this.mode, loadout: this.loadout };
  }

  private segmented(id: string, onPick: (value: string) => void): void {
    const root = $(id);
    root.querySelectorAll<HTMLButtonElement>("button").forEach((b) =>
      b.addEventListener("click", () => {
        onPick(b.dataset.v!);
        root.querySelectorAll("button").forEach((o) => o.classList.toggle("on", o === b));
      }),
    );
  }

  constructor(
    private readonly cb: MenuCallbacks,
    failedArt: string[],
  ) {
    const cards = $("car-cards");
    cards.innerHTML = CARS.map((c) => this.cardHtml(c, failedArt.includes(c.id))).join("");
    cards.querySelectorAll<HTMLElement>(".car-card").forEach((el) => {
      el.addEventListener("click", () => this.select(el.dataset.car!));
      el.addEventListener("dblclick", () => this.cb.onStart(this.setup));
    });
    this.select(this.selected);

    $("lap-options")
      .querySelectorAll<HTMLButtonElement>("button")
      .forEach((b) =>
        b.addEventListener("click", () => {
          this.laps = Number(b.dataset.laps);
          $("lap-options")
            .querySelectorAll("button")
            .forEach((o) => o.classList.toggle("on", o === b));
        }),
      );
    this.segmented("difficulty-options", (v) => (this.difficulty = v as Difficulty));
    this.buildLoadout();
    this.segmented("mode-options", (v) => (this.mode = v as GameMode));
    this.segmented("field-options", (v) => (this.field = v as FieldType));
    $("btn-start").addEventListener("click", () => this.cb.onStart(this.setup));
    $("btn-resume").addEventListener("click", () => this.cb.onResume());
    $("btn-restart").addEventListener("click", () => this.cb.onRestart());
    $("btn-quit").addEventListener("click", () => this.cb.onQuit());
    $("btn-again").addEventListener("click", () => this.cb.onRestart());
    $("btn-garage").addEventListener("click", () => this.cb.onQuit());
    if (failedArt.length) {
      const warn = $("asset-warning");
      warn.textContent = `Vehicle artwork failed to load for: ${failedArt.join(", ")}. Check the assets/cars folder.`;
      warn.classList.remove("hidden");
    }
  }

  private cardHtml(c: CarDef, artFailed: boolean): string {
    const bars = STAT_ROWS.map((r) => {
      const v = c.stats[r.key];
      const pct = Math.min(100, (v / STAT_BAR_MAX[r.key]) * 100);
      return `<div class="stat"><span class="k">${r.label}</span><span class="bar"><i style="width:${pct.toFixed(0)}%"></i></span><span class="v">${v}</span></div>`;
    }).join("");
    return `
      <button class="car-card" data-car="${c.id}" style="--c:${c.color};--a:${c.accent}">
        <div class="head"><span class="nm">${c.name}</span><span class="slashes">//</span></div>
        <div class="tag">${c.tagline}</div>
        <div class="art" style="background-image:url('${assetUrl(c.cardArt)}')">
          ${artFailed ? '<div class="missing">sprite missing</div>' : `<img class="topdown" src="${assetUrl(c.sprite)}" alt="${c.name} top-down sprite">`}
        </div>
        <div class="mfr">${c.manufacturerName}</div>
        <div class="role">${c.role}</div>
        <div class="stats">${bars}</div>
      </button>`;
  }

  private select(id: string): void {
    this.selected = id;
    this.syncLoadout(); // a different manufacturer changes which exclusive items fit
    document.querySelectorAll<HTMLElement>(".car-card").forEach((el) => el.classList.toggle("sel", el.dataset.car === id));
  }

  showScreen(name: "menu" | "pause" | "results" | null): void {
    for (const id of ["menu", "pause", "results"]) $(id).classList.toggle("hidden", id !== name);
  }

  showResults(race: Race): void {
    const p = race.player;
    $("results-title").textContent = p.place === 1 ? "VICTORY" : `FINISHED ${ordinal(p.place).toUpperCase()}`;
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
