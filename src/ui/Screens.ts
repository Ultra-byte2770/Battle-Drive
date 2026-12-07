import { DIVISIONS, EventDef, eventsIn, SPECIAL_EVENTS } from "../data/campaign.js";
import { getCar } from "../data/cars.js";
import { getRival, PERSONALITIES } from "../data/rivals.js";
import { getTrack } from "../data/tracks.js";
import { formatTime, ordinal } from "../core/math.js";
import { Action, ACTION_LABELS, codeLabel, DEFAULT_BINDINGS, Input } from "../input/Input.js";
import { Progress } from "../progression/Save.js";
import { getItem } from "../progression/Economy.js";
import { assetUrl } from "../render/Assets.js";
import { LESSONS } from "../tutorial/Lessons.js";
import { escapeHtml } from "./html.js";
import { TEAMS } from "../race/Race.js";

const $ = <T extends HTMLElement = HTMLElement>(id: string): T => document.getElementById(id) as T;

const MODE_LABEL: Record<string, string> = { battleRace: "Battle Race", race: "Race", battle: "Battle", timeTrial: "Time Trial", elimination: "Elimination", street: "Street Race", takeover: "Takeover" };

export function eventGoal(e: EventDef): string {
  if (e.teams) {
    if (e.mode === "battle") return `Your team to ${e.battle?.takedowns ?? 15} takedowns first (${Math.round((e.battle?.seconds ?? 300) / 60)} min)`;
    if (e.mode === "elimination") return `Knock out the whole other team first (${e.strikes ?? 3} strikes)`;
    return "Get a car from your team home first";
  }
  if (e.targetLap !== undefined) return `Lap in ${formatTime(e.targetLap)} or better`;
  if (e.mode === "battle" && e.rivals.length === 1) return `Win the duel on takedowns (first to ${e.battle?.takedowns}, ${Math.round((e.battle?.seconds ?? 300) / 60)} min)`;
  if (e.mode === "battle") return `Finish ${ordinal(e.clearPlace ?? 2)} or better on takedowns (first to ${e.battle?.takedowns}, ${Math.round((e.battle?.seconds ?? 300) / 60)} min)`;
  if (e.mode === "elimination") {
    const field = e.rivals.length + 1, place = e.clearPlace ?? 3;
    return place === 1 ? `Be the last car running (${e.strikes ?? 3} strikes)` : `Outlast ${field - place} of ${field - 1} rivals: ${ordinal(place)} or better (${e.strikes ?? 3} strikes)`;
  }
  return `Finish ${ordinal(e.clearPlace ?? 3)} or better`;
}

export function eventSummary(e: EventDef): string {
  const t = getTrack(e.track);
  const n = e.rivals.length + 1 + (e.teams ? e.allies?.length ?? 0 : 0);
  const laps = e.mode === "battle" ? "" : e.mode === "elimination" ? ` · ${n} cars` : ` · ${e.laps} laps`;
  const teams = e.teams ? ` · ${(e.allies?.length ?? 0) + 1} v ${e.rivals.length}` : "";
  return `${t.name} · ${MODE_LABEL[e.mode]}${teams}${laps} · ${e.difficulty[0].toUpperCase() + e.difficulty.slice(1)} AI`;
}

// ===================================================================== main menu
export class MainMenu {
  constructor(
    private readonly progress: Progress,
    nav: { campaign(): void; special(): void; freePlay(): void; garage(): void; tutorial(): void; settings(): void },
  ) {
    $("main-buttons").addEventListener("click", (e) => {
      const b = (e.target as HTMLElement).closest<HTMLElement>("[data-go]");
      if (!b) return;
      const go = b.dataset.go as keyof typeof nav;
      nav[go]();
    });
    $("main-art").style.backgroundImage = `url('${assetUrl("assets/ui/main-bg.jpg")}')`;
  }

  refresh(): void {
    const d = this.progress.data;
    $("main-credits").textContent = d.credits.toLocaleString("en-US");
    const cleared = DIVISIONS.reduce((a, div) => a + this.progress.clearedIn(div.id), 0);
    const total = DIVISIONS.reduce((a, div) => a + eventsIn(div.id).length, 0);
    $("main-campaign-note").textContent = `${cleared} / ${total} events cleared`;
    const sp = SPECIAL_EVENTS.filter((e) => d.campaign[e.id]?.cleared).length;
    $("main-special-note").textContent = sp < SPECIAL_EVENTS.length ? "Complete one to unlock a Relic" : `${sp} / ${SPECIAL_EVENTS.length} complete`;
    $("main-tutorial-note").textContent = `${d.lessons.length} / ${LESSONS.length} lessons done`;
    $("main-stats").textContent = d.stats.races ? `${d.stats.races} races · ${d.stats.wins} wins · ${d.stats.takedowns} takedowns` : "Welcome. New to Battle Drive? Start with the tutorial.";
  }
}

// ===================================================================== campaign
export class CampaignScreen {
  constructor(
    private readonly progress: Progress,
    private readonly onPick: (eventId: string) => void,
  ) {
    $("campaign-body").addEventListener("click", (e) => {
      const b = (e.target as HTMLElement).closest<HTMLButtonElement>("[data-event]");
      if (b && !b.disabled) this.onPick(b.dataset.event!);
    });
  }

  refresh(): void {
    const pr = this.progress;
    $("campaign-credits").textContent = pr.data.credits.toLocaleString("en-US");
    $("campaign-body").innerHTML = DIVISIONS.map((div, di) => {
      const open = pr.divisionUnlocked(div.id);
      const prev = DIVISIONS[di - 1];
      const lock = open ? "" : `<div class="locked">Clear ${div.needs} events in the ${prev.name} to open</div>`;
      const cards = eventsIn(div.id)
        .map((e) => {
          const rec = pr.data.campaign[e.id];
          const status = rec?.cleared
            ? `<span class="ok">Cleared${e.targetLap !== undefined ? ` · best ${formatTime(rec.bestLap)}` : ` · best ${ordinal(rec.bestPlace)}`}</span>`
            : rec
              ? `<span class="tried">${rec.attempts} attempt${rec.attempts > 1 ? "s" : ""}${e.targetLap !== undefined ? (rec.bestLap ? ` · best ${formatTime(rec.bestLap)}` : "") : rec.bestPlace < 9 ? ` · best ${ordinal(rec.bestPlace)}` : ""}</span>`
              : `<span class="new">+${e.firstClear} first clear</span>`;
          const who = e.teams
            ? `With ${(e.allies ?? []).map((id) => getRival(id).name).join(", ")} · against ${e.rivals.map((id) => getRival(id).name).join(", ")}`
            : e.rivals.length ? e.rivals.map((id) => getRival(id).name).join(", ") : "Solo";
          return (
            `<button class="ev${rec?.cleared ? " cleared" : ""}" data-event="${e.id}" ${open ? "" : "disabled"}>` +
            `<span class="nm">${e.name}</span><span class="sum">${eventSummary(e)}</span>` +
            `<span class="goal">${eventGoal(e)}</span><span class="who">${who}</span>${status}</button>`
          );
        })
        .join("");
      return `<section class="div${open ? "" : " shut"}"><h3>${div.name}<small>${pr.clearedIn(div.id)} / ${eventsIn(div.id).length}</small></h3><p>${div.blurb}</p>${lock}<div class="evs">${cards}</div></section>`;
    }).join("");
  }
}

// ===================================================================== special events
export class SpecialScreen {
  constructor(
    private readonly progress: Progress,
    private readonly onPick: (eventId: string) => void,
  ) {
    $("special-body").addEventListener("click", (e) => {
      const b = (e.target as HTMLElement).closest<HTMLButtonElement>("[data-event]");
      if (b) this.onPick(b.dataset.event!);
    });
  }

  refresh(): void {
    const pr = this.progress;
    $("special-credits").textContent = pr.data.credits.toLocaleString("en-US");
    $("special-body").innerHTML = SPECIAL_EVENTS.map((e) => {
      const rec = pr.data.campaign[e.id];
      const foe = getCar(getRival(e.rivals[0]).car);
      const prizes = [...(e.unlocks?.car ? [getCar(e.unlocks.car).name] : []), ...(e.unlocks?.items ?? []).map((id) => getItem(id).name)];
      const status = rec?.cleared
        ? `<span class="ok">Complete · unlocked</span>`
        : rec
          ? `<span class="tried">${rec.attempts} attempt${rec.attempts > 1 ? "s" : ""}</span>`
          : `<span class="new">+${e.firstClear} credits on completion</span>`;
      return (
        `<button class="sp-ev${rec?.cleared ? " cleared" : ""}" data-event="${e.id}" style="--c:${foe.color}">` +
        `<span class="art" style="background-image:url('${assetUrl(foe.cardArt)}')"></span>` +
        `<span class="body"><span class="nm">${e.name}</span><span class="sum">${eventSummary(e)}</span>` +
        `<span class="blurb">${e.blurb}</span><span class="goal">Goal: ${eventGoal(e)}</span>` +
        (prizes.length ? `<span class="prize"><b>Unlocks</b> ${prizes.join(" · ")}</span>` : "") +
        `${status}</span></button>`
      );
    }).join("");
  }
}

/** Event briefing on the race preparation screen. */
export function eventBriefHtml(e: EventDef, progress: Progress): string {
  const rec = progress.data.campaign[e.id];
  const card = (id: string, team: number | null): string => {
    const r = getRival(id);
    const c = getCar(r.car);
    const side = team === null ? "" : `<i class="tside" style="background:${TEAMS[team].color}">${team === 0 ? "WITH YOU" : "AGAINST"}</i>`;
    return `<div class="rv" style="--c:${team === null ? c.color : TEAMS[team].color}"><img src="${assetUrl(c.sprite)}" alt=""><span>${side}<b>${r.name}</b> ${c.name} · ${PERSONALITIES[r.personality].label}<small>${escapeHtml(r.bio)}</small></span></div>`;
  };
  const rivals = e.teams
    ? [...(e.allies ?? []).map((id) => card(id, 0)), ...e.rivals.map((id) => card(id, 1))].join("")
    : e.rivals.map((id) => card(id, null)).join("");
  const tier = e.tier > 1 ? ` Rival cars and items are upgraded to Level ${e.tier}.` : "";
  return (
    `<div class="brief"><div class="bt"><span class="nm">${e.name}</span><span class="sum">${eventSummary(e)}</span></div>` +
    `<div class="goal">Goal: ${eventGoal(e)}. ${rec?.cleared ? "Already cleared: replays pay ordinary race rewards." : `First clear pays +${e.firstClear} credits on top of race rewards.`}${tier}</div>` +
    `<p>${e.blurb}</p>${rivals ? `<div class="rivals">${rivals}</div>` : ""}</div>`
  );
}

// ===================================================================== tutorial
export class TutorialScreen {
  constructor(
    private readonly progress: Progress,
    private readonly onPick: (lessonId: string) => void,
  ) {
    $("tutorial-body").addEventListener("click", (e) => {
      const b = (e.target as HTMLElement).closest<HTMLElement>("[data-lesson]");
      if (b) this.onPick(b.dataset.lesson!);
    });
  }

  refresh(): void {
    const done = this.progress.data.lessons;
    const car = getCar(this.progress.data.selectedCar);
    $("tutorial-car").textContent = car.name;
    $("tutorial-body").innerHTML = LESSONS.map(
      (l, i) =>
        `<button class="lesson${done.includes(l.id) ? " done" : ""}" data-lesson="${l.id}"><span class="n">${i + 1}</span>` +
        `<span class="tx"><b>${l.title}</b><small>${l.summary}</small><small class="tr">${getTrack(l.track).name} · ${l.steps.length} step${l.steps.length > 1 ? "s" : ""}</small></span>` +
        `<span class="st">${done.includes(l.id) ? "Done" : "Start"}</span></button>`,
    ).join("");
  }
}

// ===================================================================== settings
export class SettingsScreen {
  private waiting: Action | null = null;

  constructor(
    private readonly progress: Progress,
    private readonly input: Input,
    private readonly apply: () => void,
  ) {
    const root = $("settings-body");
    root.addEventListener("input", (e) => {
      const t = e.target as HTMLInputElement;
      const o = this.progress.data.options;
      if (t.id === "opt-volume") o.volume = Number(t.value) / 100;
      else if (t.id === "opt-engine") o.engineVolume = Number(t.value) / 100;
      else if (t.id === "opt-music") o.musicVolume = Number(t.value) / 100;
      else return;
      this.save();
      this.render(false);
    });
    root.addEventListener("change", (e) => {
      const t = e.target as HTMLInputElement | HTMLSelectElement;
      const o = this.progress.data.options;
      if (t.id === "opt-camera") o.camera = t.value;
      else if (t.id === "opt-minimap") o.minimap = (t as HTMLInputElement).checked;
      else if (t.id === "opt-shake") o.shake = (t as HTMLInputElement).checked;
      else if (t.id === "opt-effects") o.effects = t.value;
      else if (t.id === "opt-fps") o.showFps = (t as HTMLInputElement).checked;
      else return;
      this.save();
    });
    root.addEventListener("click", (e) => {
      const st = (e.target as HTMLElement).closest<HTMLElement>("[data-soundtrack]");
      if (st) {
        const v = st.dataset.soundtrack as "battle-drive" | "secret";
        if (v === "secret" && !this.progress.secretUnlocked) return;
        this.progress.data.options.soundtrack = v;
        this.save();
        this.render();
        return;
      }
      const b = (e.target as HTMLElement).closest<HTMLElement>("[data-bind],[data-reset-binds],[data-clear-bind]");
      if (!b) return;
      if (b.dataset.resetBinds !== undefined) {
        this.progress.data.options.bindings = {};
        this.save();
        this.render();
        return;
      }
      if (b.dataset.clearBind) {
        const a = b.dataset.clearBind as Action;
        this.progress.data.options.bindings[a] = [...DEFAULT_BINDINGS[a]];
        this.save();
        this.render();
        return;
      }
      const action = b.dataset.bind as Action;
      this.waiting = action;
      this.render();
      this.input.captureNext((code) => {
        this.waiting = null;
        if (code) {
          // A key can only do one thing: take it away from any other action that had it.
          const binds = { ...this.input.bindings };
          for (const a of Object.keys(binds) as Action[]) {
            if (a !== action && binds[a].includes(code)) {
              const rest = binds[a].filter((c) => c !== code);
              this.progress.data.options.bindings[a] = rest.length ? rest : [...DEFAULT_BINDINGS[a]].filter((c) => c !== code);
            }
          }
          this.progress.data.options.bindings[action] = [code];
        }
        this.save();
        this.render();
      });
    });
  }

  private save(): void {
    this.progress.persist();
    this.apply();
  }

  render(full = true): void {
    const o = this.progress.data.options;
    if (!full) {
      $("opt-volume-v").textContent = Math.round(o.volume * 100) + "%";
      $("opt-engine-v").textContent = Math.round(o.engineVolume * 100) + "%";
      $("opt-music-v").textContent = Math.round(o.musicVolume * 100) + "%";
      return;
    }
    const rows = ACTION_LABELS.map(({ action, label }) => {
      const codes = this.input.bindings[action];
      const changed = JSON.stringify(codes) !== JSON.stringify(DEFAULT_BINDINGS[action]);
      return (
        `<div class="bind"><span>${label}</span><span class="codes">${codes.map((c) => `<kbd>${codeLabel(c)}</kbd>`).join(" ")}</span>` +
        `<button class="mini${this.waiting === action ? " wait" : " ghost"}" data-bind="${action}" data-capture-zone>${this.waiting === action ? "Press a key or click…" : "Change"}</button>` +
        `${changed ? `<button class="mini ghost" data-clear-bind="${action}">Default</button>` : "<span></span>"}</div>`
      );
    }).join("");
    $("settings-body").innerHTML =
      `<section><h3>Audio</h3>` +
      `<label class="opt">Master volume <input id="opt-volume" type="range" min="0" max="100" value="${Math.round(o.volume * 100)}"><b id="opt-volume-v">${Math.round(o.volume * 100)}%</b></label>` +
      `<label class="opt">Engine volume <input id="opt-engine" type="range" min="0" max="100" value="${Math.round(o.engineVolume * 100)}"><b id="opt-engine-v">${Math.round(o.engineVolume * 100)}%</b></label>` +
      `<label class="opt">Music volume <input id="opt-music" type="range" min="0" max="100" value="${Math.round(o.musicVolume * 100)}"><b id="opt-music-v">${Math.round(o.musicVolume * 100)}%</b></label>` +
      (() => {
        // Soundtrack: Battle Drive (generated in the game, follows the race) or, once unlocked, Secret.
        const sec = this.progress.secretUnlocked && o.soundtrack === "secret";
        const main = `<button id="opt-soundtrack-main" data-soundtrack="battle-drive" class="mini${sec ? "" : " on"}" aria-pressed="${!sec}">Battle Drive</button>`;
        const alt = this.progress.secretUnlocked
          ? `<button id="opt-secret" data-soundtrack="secret" class="mini secret${sec ? " on" : ""}" aria-pressed="${sec}">Secret</button>`
          : `<button id="opt-secret" class="mini secret locked" disabled>Secret</button>`;
        const hint = sec
          ? "Secret: Prelude in the menus, Action in races"
          : this.progress.secretUnlocked
            ? "Battle Drive: generated as you play, and it follows the race"
            : "Secret locked: take out ??? or beat it to the line in a Street Race";
        return `<div class="opt secret-row"><span>Soundtrack</span>${main}${alt}<span class="hint">${hint}</span></div>`;
      })() +
      `</section>` +
      `<section><h3>Display</h3>` +
      `<label class="opt">Starting camera <select id="opt-camera"><option value="follow"${o.camera === "follow" ? " selected" : ""}>Following</option><option value="full"${o.camera === "full" ? " selected" : ""}>Full track</option></select></label>` +
      `<label class="opt"><input id="opt-minimap" type="checkbox"${o.minimap ? " checked" : ""}> Minimap in the following camera</label>` +
      `<label class="opt">Effects <select id="opt-effects"><option value="full"${o.effects !== "reduced" ? " selected" : ""}>Full</option><option value="reduced"${o.effects === "reduced" ? " selected" : ""}>Reduced (faster)</option></select></label>` +
      `<label class="opt"><input id="opt-shake" type="checkbox"${o.shake ? " checked" : ""}> Camera shake on hits and explosions</label>` +
      `<label class="opt"><input id="opt-fps" type="checkbox"${o.showFps ? " checked" : ""}> Show frame rate during races</label></section>` +
      `<section class="wide" data-capture-zone><h3>Controls</h3><p class="hint">Choose Change, then press a key or click a mouse button. Esc cancels. A key moved here is taken off any other action.</p>${rows}` +
      `<button class="mini ghost" data-reset-binds>Reset all controls</button></section>`;
  }
}
