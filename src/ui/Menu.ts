import { formatTime, ordinal } from "../core/math.js";
import { CARS, CarDef, STAT_BAR_MAX } from "../data/cars.js";
import { Race } from "../race/Race.js";
import { assetUrl } from "../render/Assets.js";

const $ = <T extends HTMLElement = HTMLElement>(id: string): T => document.getElementById(id) as T;

export interface MenuCallbacks {
  onStart(carId: string, laps: number): void;
  onResume(): void;
  onRestart(): void;
  onQuit(): void;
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

  constructor(
    private readonly cb: MenuCallbacks,
    failedArt: string[],
  ) {
    const cards = $("car-cards");
    cards.innerHTML = CARS.map((c) => this.cardHtml(c, failedArt.includes(c.id))).join("");
    cards.querySelectorAll<HTMLElement>(".car-card").forEach((el) => {
      el.addEventListener("click", () => this.select(el.dataset.car!));
      el.addEventListener("dblclick", () => this.cb.onStart(this.selected, this.laps));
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
    $("btn-start").addEventListener("click", () => this.cb.onStart(this.selected, this.laps));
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
    $("results-table").innerHTML =
      `<div class="rrow hdr"><span>Pos</span><span>Vehicle</span><span>Driver</span><span>Time</span><span>Best lap</span></div>` +
      race.standings
        .map(
          (v, i) =>
            `<div class="rrow${v.isPlayer ? " me" : ""}"><span>${i + 1}</span>` +
            `<span><i class="chip" style="background:${v.def.color}"></i>${v.def.name}</span>` +
            `<span>${v.isPlayer ? "You" : v.driverName}</span>` +
            `<span>${v.finished ? formatTime(v.finishTime) : "racing…"}</span>` +
            `<span class="${fastest && fastest.vehicle === v ? "fl" : ""}">${formatTime(v.bestLapTime)}</span></div>`,
        )
        .join("");
  }
}
