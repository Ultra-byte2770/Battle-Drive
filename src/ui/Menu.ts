import type { Difficulty } from "../ai/RacingAI.js";
import { formatTime, ordinal } from "../core/math.js";
import { CARS, PLAYER_CARS, getCar } from "../data/cars.js";
import { MANUFACTURER_NAMES } from "../data/equipment.js";
import { CAR_PRICES, equipmentAtLevel, getItem, isWeapon, upgradedStats, weaponAtLevel } from "../progression/Economy.js";
import type { RaceReward } from "../progression/Rewards.js";
import { PRESETS_PER_CAR, Progress } from "../progression/Save.js";
import { GameMode, Race, TEAMS } from "../race/Race.js";
import { carCardHtml, itemSummary } from "./CarCard.js";
import { getEvent } from "../data/campaign.js";
import { TRACKS } from "../data/tracks.js";
import type { Personality } from "../data/rivals.js";
import { eventBriefHtml } from "./Screens.js";
import { freePlayRivals, lineupChoices, TEAM_MODES, teamAssignment } from "../race/Setups.js";
import { escapeHtml } from "./html.js";

const $ = <T extends HTMLElement = HTMLElement>(id: string): T => document.getElementById(id) as T;

export interface MenuCallbacks {
  onStart(setup: RaceSetup): void;
  onResume(): void;
  onRestart(): void;
  /** Back to race preparation. */
  onQuit(): void;
  /** Open the garage; with a car id, show that car (used for cars not owned yet). */
  onGarage(carId?: string): void;
  onBack(): void;
  onNext(): void;
  onPauseSettings(): void;
}

/** Extra lines for the results screen (campaign outcome, record, what Next does). */
export interface ResultsExtra {
  outcome?: { ok: boolean; html: string };
  next?: string | null;
  again?: string;
}

export type FieldType = "mixed" | "mirror" | "rivals" | "pick";
export type RivalTech = "stock" | "matched";
export interface RaceSetup {
  carId: string;
  laps: number;
  difficulty: Difficulty;
  field: FieldType;
  mode: GameMode;
  rivalTech: RivalTech;
  trackId: string;
  opponents: number;
  personality: Personality | "mixed";
  /** Free Play "Choose" field: one entry per opponent slot. */
  lineup?: string[];
  /** Free Play: two teams, and each opponent slot's team (0 = yours). */
  teams?: boolean;
  teamOf?: number[];
  /** Set when racing a campaign event: the event decides track, mode, laps and rivals. */
  eventId?: string;
  /** Set for a tutorial lesson. */
  lessonId?: string;
  /** Street Race: the city. Kept so Race Again runs the same streets; a new start from the menu makes a new city. */
  citySeed?: number;
}

export type ScreenName = "main" | "campaign" | "special" | "tutorial" | "settings" | "menu" | "garage" | "pause" | "results" | null;
export const SCREENS = ["main", "campaign", "special", "tutorial", "settings", "menu", "garage", "pause", "results"];

/** Race preparation, pause and results screens. The garage lives in Garage.ts. */
export class Menu {
  /** Campaign event being prepared, or null for Free Play. */
  private eventId: string | null = null;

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
    $("track-options").innerHTML = TRACKS.map((t) => `<button data-v="${t.id}" title="${t.description} (${t.length} m)">${t.name}</button>`).join("");
    this.segmented("track-options", s.track, (v) => (s.track = v));
    this.segmented("opp-options", String(s.opponents), (v) => (s.opponents = Number(v)));
    this.segmented("pers-options", s.personality, (v) => (s.personality = v));
    this.segmented("teams-options", s.teams, (v) => (s.teams = v));
    $("teams-options").addEventListener("click", () => this.updateRows());
    $("teamof-options").addEventListener("click", (e) => {
      const b = (e.target as HTMLElement).closest<HTMLButtonElement>("[data-slot]");
      if (!b) return;
      const i = Number(b.dataset.slot);
      s.teamOf[i] = s.teamOf[i] === 0 ? 1 : 0;
      this.progress.persist();
      this.renderTeams();
    });
    $("mode-options").addEventListener("click", () => this.updateRows());
    $("field-options").addEventListener("click", () => this.updateRows());
    $("opp-options").addEventListener("click", () => {
      this.renderLineup();
      this.renderTeams();
    });
    $("lineup-options").addEventListener("change", (e) => {
      const sel = (e.target as HTMLElement).closest<HTMLSelectElement>("select[data-slot]");
      if (!sel) return;
      s.lineup[Number(sel.dataset.slot)] = sel.value;
      this.progress.persist();
      this.renderLineup();
      this.renderTeams();
    });
    $("btn-prep-back").addEventListener("click", () => this.cb.onBack());

    $("car-cards").addEventListener("click", (e) => {
      const card = (e.target as HTMLElement).closest<HTMLElement>(".car-card");
      if (!card) return;
      if (!progress.ownsCar(card.dataset.car!)) {
        this.cb.onGarage(card.dataset.car!);
        return;
      }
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
    $("btn-next").addEventListener("click", () => this.cb.onNext());
    $("btn-pause-settings").addEventListener("click", () => this.cb.onPauseSettings());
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
      trackId: s.track,
      opponents: s.opponents,
      personality: s.personality as Personality | "mixed",
      lineup: [...s.lineup],
      teams: s.teams === "on" && TEAM_MODES.includes(s.mode as GameMode),
      teamOf: teamAssignment({ opponents: s.opponents, teamOf: s.teamOf }),
      eventId: this.eventId ?? undefined,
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

  /** Open race preparation for Free Play (no event) or for a campaign event. */
  prepare(eventId: string | null): void {
    this.eventId = eventId;
    this.refresh();
  }

  /**
   * "Choose" field: one drop-down per opponent. A car already taken by another slot is
   * greyed out (unless it is the player's own car), as is a named rival already picked.
   * Relic cars appear once the player owns them; police units never do.
   */
  private renderLineup(): void {
    const s = this.progress.data.settings;
    const pr = this.progress;
    const mine = pr.data.selectedCar;
    const choices = lineupChoices().filter((x) => getCar(x.carId).special !== "relic" || pr.ownsCar(x.carId));
    const valid = new Set(choices.map((x) => x.value));
    for (let i = 0; i < s.lineup.length; i++) if (!valid.has(s.lineup[i])) s.lineup[i] = "random";
    // Settle clashes top-down so the drop-downs always show a legal lineup.
    const carOf = (v: string): string | null => choices.find((x) => x.value === v)?.carId ?? null;
    for (let i = 0; i < s.opponents; i++) {
      const car = carOf(s.lineup[i]);
      if (!car) continue;
      const clash = s.lineup.slice(0, i).some((v, j) => j < s.opponents && (v === s.lineup[i] && v.startsWith("rival:") || (car !== mine && carOf(v) === car)));
      if (clash) s.lineup[i] = "random";
    }
    const html: string[] = [];
    for (let i = 0; i < s.opponents; i++) {
      const others = s.lineup.filter((_, j) => j !== i && j < s.opponents);
      const usedCars = new Set(others.map(carOf).filter((c): c is string => !!c && c !== mine));
      const opt = (x: { value: string; label: string; carId: string }): string => {
        const off = (usedCars.has(x.carId) && x.carId !== mine) || (x.value.startsWith("rival:") && others.includes(x.value));
        return `<option value="${x.value}"${s.lineup[i] === x.value ? " selected" : ""}${off ? " disabled" : ""}>${escapeHtml(x.label)}${off ? " · taken" : x.carId === mine ? " · your car" : ""}</option>`;
      };
      html.push(
        `<label class="ls"><span>${i + 1}</span><select data-slot="${i}"><option value="random"${s.lineup[i] === "random" ? " selected" : ""}>Random car</option>` +
          `<optgroup label="Named rivals">${choices.filter((x) => x.named).map(opt).join("")}</optgroup>` +
          `<optgroup label="Cars (driver uses the AI personality setting)">${choices.filter((x) => !x.named).map(opt).join("")}</optgroup></select></label>`,
      );
    }
    $("lineup-options").innerHTML = html.join("");
  }

  /**
   * Two teams: one button per opponent, showing who is in that slot; click to move it between
   * your team (Blue) and the other team (Orange). At least one opponent stays on the other team.
   */
  private renderTeams(): void {
    const s = this.progress.data.settings;
    const on = s.teams === "on" && TEAM_MODES.includes(s.mode as GameMode);
    $("teamof-row").classList.toggle("hidden", !on);
    if (!on) return;
    const t = teamAssignment({ opponents: s.opponents, teamOf: s.teamOf });
    for (let i = 0; i < t.length; i++) s.teamOf[i] = t[i];
    const preview = freePlayRivals({ ...this.setup, teams: false });
    const tag = (team: number): string => `<i style="background:${TEAMS[team].color}"></i>`;
    $("teamof-options").innerHTML =
      `<span class="tm me">${tag(0)}You</span>` +
      preview
        .map((r, i) => {
          const car = getCar(r.carId).name;
          const label = s.field === "mixed" || s.field === "mirror" ? `${car}` : `${r.name} · ${car}`;
          return `<button class="tm${t[i] === 0 ? " ally" : ""}" data-slot="${i}" title="Click to move to the ${TEAMS[1 - t[i]].name} team">${tag(t[i])}${escapeHtml(label)}<small>${TEAMS[t[i]].name}</small></button>`;
        })
        .join("") +
      `<span class="tm-sum">${t.filter((x) => x === 0).length + 1} v ${t.filter((x) => x === 1).length}</span>`;
  }

  /** Grey out settings that do not apply to the chosen mode / field. */
  private updateRows(): void {
    const s = this.progress.data.settings;
    const solo = s.mode === "timeTrial";
    const battle = s.mode === "battle" || s.mode === "takeover";
    // Takeover: the supertruck on the road is the prize, so nobody starts in one.
    const truckBlocked = !this.eventId && s.mode === "takeover" && !!getCar(this.progress.data.selectedCar).supertruck;
    $<HTMLButtonElement>("btn-start").disabled = truckBlocked;
    $("btn-start").title = truckBlocked ? "Takeover: pick a car that is not a supertruck" : "";
    if (!this.eventId) $("btn-start").textContent = truckBlocked ? "NO SUPERTRUCKS IN TAKEOVER" : "START RACE";
    const named = s.field === "rivals";
    $("lineup-row").classList.toggle("hidden", s.field !== "pick");
    if (s.field === "pick") this.renderLineup();
    const set = (id: string, off: boolean, why = ""): void => {
      const el = $(id).closest<HTMLElement>(".laps")!;
      el.classList.toggle("off", off);
      el.title = off ? why : "";
    };
    const street = s.mode === "street";
    set("lap-options", battle || s.mode === "elimination" || street, battle ? `${s.mode === "takeover" ? "Takeover" : "Battle"} has no lap target` : street ? "One run through the city" : "Elimination runs until one car is left: one is out per lap");
    set("track-options", street, "Street Race builds a new city every time you start from here (Race Again keeps the same streets)");
    set("difficulty-options", solo, "No AI in Time Trial");
    set("opp-options", solo, "No AI in Time Trial");
    set("field-options", solo, "No AI in Time Trial");
    set("pers-options", solo || named, named ? "Named rivals have their own personalities" : "No AI in Time Trial");
    set("lineup-options", solo, "No AI in Time Trial");
    set("tech-options", solo, "No AI in Time Trial");
    set("teams-options", !TEAM_MODES.includes(s.mode as GameMode), "Teams are for Race, Battle Race, Battle, Elimination and Takeover");
    this.renderTeams();
  }

  /** Redraw everything that depends on progress: credits, upgraded car stats, the chosen preset. */
  refresh(): void {
    const pr = this.progress;
    const carId = pr.data.selectedCar;
    $("prep-credits").textContent = pr.data.credits.toLocaleString("en-US");
    const list = PLAYER_CARS();
    const ordered = [...list.filter((c) => pr.ownsCar(c.id)), ...list.filter((c) => !pr.ownsCar(c.id))];
    $("car-cards").innerHTML = ordered
      .map((c) => carCardHtml(c, upgradedStats(c.stats, pr.car(c.id).upgrades), { artFailed: this.failedArt.includes(c.id), price: pr.ownsCar(c.id) ? undefined : CAR_PRICES[c.id], lock: pr.ownsCar(c.id) ? undefined : c.unlockHint }))
      .join("");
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
    const fixed = getCar(carId).fixedLoadout;
    sel.disabled = !!fixed;
    if (fixed) {
      // A supertruck's systems are built in: no presets to choose.
      $("loadout-info").innerHTML = [...fixed.weapons.map((id, i) => line(`${i + 1}.`, id)), line("Space.", fixed.equipment ?? null)].join("<br>");
      $("loadout-note").textContent = `${getCar(carId).name}: built-in systems (no presets). Select a weapon with the number keys. Upgrade them in the garage.`;
    } else {
      $("loadout-info").innerHTML = [line("1.", lo.weapons[0]), line("2.", lo.weapons[1]), line("Space.", lo.equipment)].join("<br>");
      $("loadout-note").textContent = `${getCar(carId).name} has ${PRESETS_PER_CAR} presets. Change what is installed, buy and upgrade in the garage.`;
    }
    // Event briefing replaces the Free Play settings.
    const ev = this.eventId ? getEvent(this.eventId) : null;
    const special = ev?.division === "special";
    $("prep-title").textContent = special ? "CONTRACT" : ev ? "CAMPAIGN EVENT" : "FREE PLAY";
    $("prep-strap").textContent = special ? "ONE ON ONE · CHOOSE YOUR CAR AND PRESET" : ev ? `${ev.division.toUpperCase()} DIVISION · CHOOSE YOUR CAR AND PRESET` : "CHOOSE A CAR, A PRESET, AND THE RACE";
    $("prep-event").classList.toggle("hidden", !ev);
    $("prep-settings").classList.toggle("hidden", !!ev);
    $("menu").classList.toggle("with-event", !!ev);
    if (ev) $("prep-event").innerHTML = eventBriefHtml(ev, pr);
    $("btn-start").textContent = ev ? "START EVENT" : "START RACE";
    this.updateRows();
  }

  showScreen(name: ScreenName): void {
    for (const id of SCREENS) $(id).classList.toggle("hidden", id !== name);
    if (name === "menu") this.refresh();
  }

  showResults(race: Race, reward: RaceReward | null, credits: number, extra: ResultsExtra = {}): void {
    const p = race.player;
    $("results-title").textContent =
      race.mode === "timeTrial" ? `TIME TRIAL · BEST ${formatTime(p.bestLapTime)}`
      : race.teamResult ? (race.teamResult.winner === p.team ? "TEAM VICTORY" : "TEAM DEFEAT") + ` · YOU ${ordinal(p.place).toUpperCase()}`
      : p.place === 1 ? "VICTORY" : `FINISHED ${ordinal(p.place).toUpperCase()}`;
    const ev = $("results-event");
    if (extra.outcome) {
      ev.innerHTML = extra.outcome.html;
      ev.className = extra.outcome.ok ? "ok" : "no";
    } else ev.className = "hidden";
    $("btn-next").classList.toggle("hidden", !extra.next);
    $("btn-next").textContent = extra.next ?? "";
    $("btn-again").textContent = extra.again ?? "RACE AGAIN";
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
      if (v.boss && v.eliminated) return race.bossResult?.byPlayer ? "Defeated by you" : `Taken down${race.bossResult?.by ? ` by ${race.bossResult.by.isPlayer ? "you" : race.bossResult.by.driverName}` : ""}`;
      if (race.mode === "elimination") {
        const e = race.eliminations.find((x) => x.vehicle === v);
        if (e) return e.reason === "lap" ? `Out · last on lap ${e.lap}` : `Out · disabled ${race.strikes}×`;
        return v.finished ? (race.teamResult ? "Still in · team won" : "Winner") : "running…";
      }
      if (!v.finished) {
        const laps = race.lapsBehind(winner, v);
        return laps > 0 ? `+${laps} lap${laps > 1 ? "s" : ""}` : "racing…";
      }
      if (race.mode === "battle") return `${v.combat.takedowns} takedown${v.combat.takedowns === 1 ? "" : "s"}`;
      if (race.mode === "takeover") return `${v.points} point${v.points === 1 ? "" : "s"}`;
      // Team races end when the first car is home: everyone else is shown where they were.
      const cl = race.classified.get(v);
      if (cl) return `${cl} · running`;
      return i === 0 ? formatTime(v.finishTime) : "+" + (v.finishTime - winner.finishTime).toFixed(3);
    };
    $("results-table").innerHTML =
      `<div class="rrow hdr"><span>Pos</span><span>Vehicle</span><span>Driver</span><span>${race.mode === "battle" || race.mode === "takeover" ? "Score" : race.mode === "elimination" ? "Result" : "Time / gap"}</span><span>Best lap</span><span>${race.combat.enabled ? "Takedowns" : ""}</span><span>${race.combat.enabled ? "Disabled" : ""}</span></div>` +
      race.standings
        .map(
          (v, i) =>
            `<div class="rrow${v.isPlayer ? " me" : ""}${v.eliminated ? " out" : ""}"><span>${i + 1}</span>` +
            `<span><i class="chip" style="background:${v.def.color}"></i>${v.boss && !race.bossResult ? "???" : v.def.name}</span>` +
            `<span>${v.team >= 0 ? `<i class="team" style="background:${TEAMS[v.team].color}" title="Team ${TEAMS[v.team].name}"></i>` : ""}${v.isPlayer ? "You" : v.driverName}</span>` +
            `<span>${timeCell(v, i)}</span>` +
            `<span class="${fastest && fastest.vehicle === v ? "fl" : ""}">${formatTime(v.bestLapTime)}</span>` +
            `<span>${race.combat.enabled ? v.combat.takedowns : ""}</span><span>${race.combat.enabled ? v.combat.timesDisabled : ""}</span></div>`,
        )
        .join("");

    // Lap-by-lap table.
    const cars = race.standings;
    let rows = "";
    // Only laps someone actually drove (Battle mode has no lap target, so its lap count is open-ended).
    const lapsDriven = Math.max(0, ...cars.map((v) => v.lapTimes.length));
    const lapRows = race.mode === "battle" || race.mode === "takeover" || race.mode === "elimination" ? lapsDriven : Math.max(lapsDriven, Math.min(race.config.laps, 99));
    for (let lap = 0; lap < lapRows; lap++) {
      rows += `<tr><td>Lap ${lap + 1}</td>`;
      for (const v of cars) {
        const t = v.lapTimes[lap];
        const cls = t === undefined ? "" : fastest && fastest.vehicle === v && fastest.time === t ? "fl" : t === v.bestLapTime ? "pb" : "";
        rows += `<td class="${cls}">${t === undefined ? "–" : t.toFixed(3)}</td>`;
      }
      rows += "</tr>";
    }
    $("results-laps").innerHTML =
      `<div class="laps-scroll"><table><thead><tr><th>Lap times</th>${cars.map((v) => `<th style="color:${v.def.color}">${v.isPlayer ? "You" : v.driverName}</th>`).join("")}</tr></thead><tbody>${rows || `<tr><td colspan="${cars.length + 1}">No laps completed</td></tr>`}</tbody></table></div>` +
      `<div class="legend">AI: ${race.difficulty.toUpperCase()} · <span style="color:#b6ff1a">green</span> personal best · <span style="color:#d58bff">purple</span> fastest lap of the race</div>`;
  }
}

