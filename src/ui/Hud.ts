import { formatTime, ordinal } from "../core/math.js";
import { msToKmh } from "../core/units.js";
import { isTargeted } from "../data/equipment.js";
import { THRUSTER } from "../data/weapons.js";
import { needsLock, WeaponDef } from "../data/weapons.js";
import { Race, TEAMS } from "../race/Race.js";
import { CameraMode } from "../render/Camera.js";

const $ = <T extends HTMLElement = HTMLElement>(id: string): T => document.getElementById(id) as T;

/** One-line description of a weapon's numbers, by kind. */
export function weaponSummary(source: WeaponDef): string {
  const base = baseSummary(source);
  if (source.stack) return base.replace(" dmg", ` dmg (+${source.stack.perHit} per hit in a row, up to +${source.stack.perHit * source.stack.max})`);
  if (source.scramble) return `${base} · ${Math.round(source.scramble.chance * 100)}% scramble`;
  return base;
}

function baseSummary(source: WeaponDef): string {
  // Upgraded items have fractional numbers: show at most one decimal.
  const r = (n: number): number => Math.round(n * 10) / 10;
  const def = { ...source, damage: r(source.damage) };
  switch (def.kind) {
    case "mine":
      return `${def.damage} dmg · ${def.triggerRadius} m trigger · ${def.energy} en`;
    case "charge":
      return `${def.damage} dmg · ${def.blastRadius} m blast · ${def.energy} en`;
    case "radial":
      return `${def.damage} dmg · ${def.range} m ${def.arc ? "ahead" : "radius"} · ${def.energy} en`;
    case "flame":
    case "stream":
      return `${def.damage} dmg/s · ${def.range} m · ${def.energy} en/s`;
    case "ray":
      return `disables outright · ${def.range} m · ${def.chargeTime} s charge · ${def.energy} en`;
    case "strip":
      return `${def.damage} dmg · ${def.size! * 2} m wide · ${def.energy} en`;
    case "slick":
      return `${def.size} m patch · ${def.energy} en`;
    case "projectile":
      return `${def.damage} dmg · ${def.range} m · ${def.energy} en`;
    default:
      return `${def.rays > 1 ? def.rays + "×" : ""}${def.damage} dmg · ${def.range} m · ${def.energy} en`;
  }
}

/** In-race HUD (HTML/CSS overlay). Works identically in both camera modes. */
export class Hud {
  private root = $("hud");
  private pos = $("hud-pos");
  private posTotal = $("hud-pos-total");
  private lap = $("hud-lap");
  private lapLabel = $("hud-lap-label");
  private goalRow = $("hud-goal-row");
  private goalLabel = $("hud-goal-label");
  private goalValue = $("hud-goal");
  /** Extra target line: Time Trial target / record. */
  goal: { label: string; text: string } | null = null;
  private lessonEl = $("lesson");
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
  private lights = $("lights");
  private combatPanels = [$("hud-vitals"), $("hud-loadout")];
  private healthFill = $("hud-health-fill");
  private healthText = $("hud-health");
  private energyFill = $("hud-energy-fill");
  private energyText = $("hud-energy");
  private status = $("hud-status");
  private slotEls = [$("hud-slot-0"), $("hud-slot-1"), $("hud-slot-2"), $("hud-slot-3")];
  private feedEl = $("hud-feed");
  private feedItems: { text: string; life: number }[] = [];
  private lastSlotHtml = ["", ""];
  private lastStatus = "";
  private shieldRow = $("hud-shield-row");
  private shieldFill = $("hud-shield-fill");
  private shieldText = $("hud-shield");
  private equipEl = $("hud-equip");
  private lastEquipHtml = "";
  private standingsTimer = 0;
  private lastLights = -1;
  private lastCountdown = "";

  show(visible: boolean): void {
    this.root.classList.toggle("hidden", !visible);
  }

  flash(text: string, seconds = 2, tone: "" | "good" | "bad" = ""): void {
    this.banner.textContent = text;
    this.banner.className = "show " + tone;
    this.bannerTimer = seconds;
  }

  /** Small event log (takedowns between other drivers). */
  feed(text: string): void {
    this.feedItems.push({ text, life: 4 });
    if (this.feedItems.length > 4) this.feedItems.shift();
    this.renderFeed();
  }

  private renderFeed(): void {
    this.feedEl.innerHTML = this.feedItems.map((f) => `<div>${f.text}</div>`).join("");
  }

  /** Tutorial panel. `step` = index of the current step; equal to steps.length when the lesson is complete. */
  showLesson(title: string, step: number, total: number, text: string, keys: string | undefined, advanced: boolean): void {
    this.lessonEl.classList.remove("hidden");
    $("lesson-title").textContent = title;
    $("lesson-count").textContent = step >= total ? "complete" : `step ${step + 1} of ${total}`;
    const t = $("lesson-text");
    t.textContent = text;
    $("lesson-keys").textContent = keys ? "KEYS: " + keys : "";
    $("lesson-done").classList.toggle("hidden", step < total);
    if (advanced) {
      t.classList.remove("flash");
      void t.offsetWidth;
      t.classList.add("flash");
    }
  }

  hideLesson(): void {
    this.lessonEl.classList.add("hidden");
  }

  /** Show or hide the combat panels (hidden in plain Race mode). */
  setMode(combat: boolean): void {
    for (const el of this.combatPanels) el.classList.toggle("hidden", !combat);
    this.feedItems.length = 0;
    this.renderFeed();
    this.banner.className = "";
  }

  private updateCombat(race: Race): void {
    const c = race.driven.combat;
    this.healthFill.style.width = ((c.health / c.maxHealth) * 100).toFixed(1) + "%";
    this.healthText.textContent = `${Math.ceil(c.health)} / ${c.maxHealth}`;
    this.energyFill.style.width = ((c.energy / c.maxEnergy) * 100).toFixed(1) + "%";
    this.energyText.textContent = `${Math.floor(c.energy)} / ${c.maxEnergy}`;

    // Shield durability is its own resource: the row only appears while a shield is up.
    this.shieldRow.classList.toggle("hidden", c.shield <= 0);
    if (c.shield > 0) {
      this.shieldFill.style.width = ((c.shield / Math.max(1, c.shieldMax)) * 100).toFixed(1) + "%";
      this.shieldText.textContent = `${Math.ceil(c.shield)} · ${c.shieldTimer.toFixed(1)}s`;
    }

    let status = "";
    if (c.disabled) status = `<b class="bad">DISABLED ${c.disabledTimer.toFixed(1)}s · INTANGIBLE</b>`;
    else if (c.protectedNow) status = `<b class="info">PROTECTED ${c.protectTimer.toFixed(1)}s</b>`;
    else {
      const parts: string[] = [];
      const st = c.status;
      if (st.has("jam")) parts.push(`<span class="chip bad">JAMMED ${st.remaining("jam").toFixed(1)}s</span>`);
      if (c.tractored > 0) parts.push('<span class="chip bad">BEING PULLED</span>');
      if (c.gravity > 0) parts.push('<span class="chip bad">GRAVITY WELL</span>');
      if (st.has("slow")) parts.push(`<span class="chip bad">SLOWED ${st.remaining("slow").toFixed(1)}s</span>`);
      if (st.has("snare")) parts.push(`<span class="chip bad">SNARED ${st.remaining("snare").toFixed(1)}s</span>`);
      if (st.has("tractionLoss")) parts.push('<span class="chip bad">NO GRIP</span>');
      if (c.towedBy) parts.push(`<span class="chip bad">GRAV-TOWED ${c.towedBy.combat.towTimer.toFixed(1)}s · NO WEAPONS</span>`);
      if (c.towing) parts.push(`<span class="chip good">TOWING ${c.towing.driverName.toUpperCase()} ${c.towTimer.toFixed(1)}s</span>`);
      if (st.has("veil")) parts.push(`<span class="chip good">EMBER VEIL ${st.remaining("veil").toFixed(1)}s</span>`);
      if (st.has("reversed")) parts.push(`<span class="chip bad">CONTROLS REVERSED ${st.remaining("reversed").toFixed(1)}s</span>`);
      if (st.has("echo")) parts.push(`<span class="chip good">CLOAKED ${st.remaining("echo").toFixed(1)}s</span>`);
      else if (st.has("phase")) parts.push(`<span class="chip good">PHASED ${st.remaining("phase").toFixed(1)}s</span>`);
      else if (c.ghost) parts.push('<span class="chip good">INTANGIBLE</span>');
      if (st.has("boostSpeed")) parts.push(`<span class="chip good">SPEED +${Math.round(st.strongest("boostSpeed") * 100)}%</span>`);
      if (st.has("boostAccel")) parts.push(`<span class="chip good">ACCEL +${Math.round(st.strongest("boostAccel") * 100)}%</span>`);
      if (st.has("boostHandling")) parts.push(`<span class="chip good">HANDLING +${Math.round(st.strongest("boostHandling") * 100)}%</span>`);
      if (race.driven.def.trait?.id === "thrusters") {
        parts.push(c.thrusterCooldown > 0 ? `<span class="chip">THRUSTERS ${c.thrusterCooldown.toFixed(1)}s</span>` : c.energy < THRUSTER.energy ? '<span class="chip bad">THRUSTERS · LOW ENERGY</span>' : '<span class="chip good">THRUSTERS READY</span>');
      }
      if (c.health < c.maxHealth) parts.push(c.sinceHealthDamage >= 5 ? '<span class="good">REPAIRING +2/s</span>' : `<span>repair in ${(5 - c.sinceHealthDamage).toFixed(0)}s</span>`);
      if (c.energy < c.maxEnergy) parts.push(c.sinceCombat >= 3 ? '<span class="good">CHARGING +9/s</span>' : "<span>in combat +2/s</span>");
      status = parts.join(" ");
    }
    if (status !== this.lastStatus) {
      this.lastStatus = status;
      this.status.innerHTML = status;
    }

    const jammed = c.status.has("jam");
    // The third slot only exists on the Freewheel's cab.
    this.slotEls[2].classList.toggle("hidden", c.slots.length < 3);
    this.slotEls[3].classList.toggle("hidden", c.slots.length < 4);
    // A truck with no equipment (X-52) has no equipment panel.
    c.slots.forEach((slot, i) => {
      const def = slot.def;
      const selected = c.active === i;
      const lockWeapon = needsLock(def);
      let state = "", cls = "";
      if (c.disabled) state = "OFFLINE";
      else if (selected && c.switching) { state = "SWITCHING"; cls = "warn"; }
      else if (c.towedBy) { state = "TOWED"; cls = "bad"; }
      else if (slot.charge) { state = selected ? "RELEASE TO DETONATE" : "ARMED"; cls = "lock"; }
      else if (selected && c.rayCharge > 0) { state = `CHARGING ${Math.round((100 * c.rayCharge) / (def.chargeTime ?? 1))}%`; cls = "warn"; }
      else if (selected && c.stream) { state = "BURNING"; cls = "lock"; }
      else if (c.energy < def.energy) { state = "LOW ENERGY"; cls = "bad"; }
      else if (slot.cooldown > 0.05 && def.interval > 0.5) state = slot.cooldown.toFixed(1) + "s";
      else if (selected && c.flame > 0) { state = "BURNING"; cls = "lock"; }
      else if (!selected || !lockWeapon) state = "READY";
      else if (jammed) { state = "JAMMED"; cls = "bad"; }
      else if (!c.target) state = "NO TARGET";
      else if (!c.locked) { state = "ACQUIRING"; cls = "warn"; }
      else { state = "LOCKED"; cls = "lock"; }
      const cd = def.interval > 0.5 ? Math.max(0, 1 - slot.cooldown / def.interval) * 100 : 100;
      const html =
        `<div class="wname">${def.name}</div><div class="wmeta">${weaponSummary(def)}</div>` +
        `<div class="wbar"><i style="width:${cd.toFixed(0)}%"></i></div><div class="wstate ${cls}">${state}</div>`;
      const key = (selected ? "S" : "-") + html;
      if (key !== this.lastSlotHtml[i]) {
        this.lastSlotHtml[i] = key;
        this.slotEls[i].className = "slot" + (selected ? " sel" : "") + (c.switching && selected ? " switching" : "");
        this.slotEls[i].querySelector(".body")!.innerHTML = html;
      }
    });

    // Equipment slot: independent of the selected weapon.
    const eq = c.equip;
    let html: string, cls = "slot equip";
    if (!eq) {
      html = '<div class="wname">None</div><div class="wmeta">no equipment installed</div>';
      cls += " empty";
    } else {
      const def = eq.def;
      let state = "", scls = "";
      const active = c.towing !== null || (def.kind === "veil" && c.status.has("veil")) || (def.kind === "cloak" && c.status.has("echo")) || eq.engaged || (def.kind === "boost" && c.status.has(def.boosts![0].stat)) || (def.kind === "decoy" && c.decoy !== null) || (def.kind === "phase" && c.status.has("phase")) || eq.hook !== null || (def.kind === "shield" && c.shield > 0);
      if (c.disabled) state = "OFFLINE";
      else if (eq.engaged) { state = "ENGAGED"; scls = "eq"; }
      else if (eq.hook) { state = "HOOK AWAY"; scls = "eq"; }
      else if (active) { state = "ACTIVE"; scls = "eq"; }
      else if (eq.cooldown > 0.05) state = eq.cooldown.toFixed(1) + "s";
      else if (c.energy < def.energy) { state = "LOW ENERGY"; scls = "bad"; }
      else if (isTargeted(def) && jammed) { state = "JAMMED"; scls = "bad"; }
      else if (isTargeted(def) && !eq.target) state = "NO TARGET";
      else { state = "READY · SPACE"; scls = "eq"; }
      if (active) cls += " on";
      const cd = Math.max(0, 1 - eq.cooldown / def.cooldown) * 100;
      const cost = def.energyPerSecond ? `${def.energy} + ${def.energyPerSecond}/s en` : `${def.energy} en`;
      html = `<div class="wname">${def.name}</div><div class="wmeta">${cost} · ${def.cooldown}s</div>` +
        `<div class="wbar"><i style="width:${cd.toFixed(0)}%"></i></div><div class="wstate ${scls}">${state}</div>`;
    }
    if (cls + html !== this.lastEquipHtml) {
      this.lastEquipHtml = cls + html;
      this.equipEl.className = cls + (c.equip ? "" : " hidden"); // the X-52 has no equipment
      this.equipEl.querySelector(".body")!.innerHTML = html;
    }
  }

  update(race: Race, cameraMode: CameraMode, frameDt: number): void {
    const p = race.player;
    this.pos.textContent = ordinal(p.place);
    this.posTotal.textContent = "/ " + race.racers.length;
    if (race.mode === "street") {
      const units = race.vehicles.filter((v) => v.police && !v.eliminated).length;
      this.goalRow.classList.remove("hidden");
      this.goalLabel.textContent = race.boss && !race.boss.eliminated && !race.boss.finished ? "??? · POLICE" : "POLICE";
      this.goalValue.textContent = units ? `${units} in pursuit` : "none yet";
      this.goalValue.classList.toggle("warn", units > 0 || (!!race.boss && !race.boss.eliminated));
      // One run through the city: show how much of the route is done.
      this.lapLabel.textContent = "ROUTE";
      this.lap.textContent = `${Math.round(Math.max(0, Math.min(1, p.finished ? 1 : p.totalDist / race.track.length)) * 100)}%`;
    } else if (race.mode === "elimination") {
      const alive = race.alive.length;
      this.lapLabel.textContent = "LAP";
      this.lap.textContent = `${Math.max(1, p.lap)}`;
      this.goalRow.classList.remove("hidden");
      this.goalLabel.textContent = "STRIKES";
      const strikes = Math.min(race.strikes, p.combat.timesDisabled);
      this.goalValue.textContent = race.teamMode
        ? `${p.eliminated ? "OUT" : `${strikes} / ${race.strikes}`} · ${race.alive.filter((v) => v.team === 0).length} v ${race.alive.filter((v) => v.team === 1).length}`
        : `${strikes} / ${race.strikes} · ${alive} left`;
      this.goalValue.classList.toggle("warn", strikes >= race.strikes - 1);
    } else if (race.mode === "takeover") {
      // Takeover: points come only from cars disabled while driving the truck.
      const goal = race.battleTarget.takedowns;
      const sc = race.teamTakedowns();
      this.lapLabel.textContent = race.teamMode ? "TEAM POINTS" : "POINTS";
      this.lap.textContent = `${race.teamMode ? sc[p.team] : p.points} / ${goal}`;
      this.goalRow.classList.remove("hidden");
      this.goalLabel.textContent = "TRUCK · TIME";
      const d = race.truckDriver;
      const who = !d ? "NEUTRAL" : d.isPlayer ? "YOU" : race.teamMode && d.team === p.team ? `${d.driverName} (ALLY)` : d.driverName;
      this.goalValue.textContent = `${who} · ${formatTime(Math.max(0, race.battleTarget.seconds - race.time)).replace(/\.\d+$/, "")}`;
      this.goalValue.classList.toggle("warn", !!d && !d.isPlayer && !(race.teamMode && d.team === p.team));
    } else if (race.mode === "battle" && race.teamMode) {
      // Team Battle: the race is to the team goal.
      const sc = race.teamTakedowns();
      this.lapLabel.textContent = "TEAM SCORE";
      this.lap.textContent = `${sc[p.team]} / ${race.battleTarget.takedowns}`;
      this.goalRow.classList.remove("hidden");
      this.goalLabel.textContent = `${TEAMS[1 - p.team].name.toUpperCase()} · TIME`;
      this.goalValue.textContent = `${sc[1 - p.team]} · ${formatTime(Math.max(0, race.battleTarget.seconds - race.time)).replace(/\.\d+$/, "")}`;
      this.goalValue.classList.toggle("warn", sc[1 - p.team] > sc[p.team]);
    } else if (race.mode === "battle") {
      this.lapLabel.textContent = "TAKEDOWNS";
      this.lap.textContent = `${p.combat.takedowns} / ${race.battleTarget.takedowns}`;
      this.goalRow.classList.remove("hidden");
      this.goalLabel.textContent = "TIME LEFT";
      this.goalValue.textContent = formatTime(Math.max(0, race.battleTarget.seconds - race.time)).replace(/\.\d+$/, "");
    } else {
      this.lapLabel.textContent = "LAP";
      this.lap.textContent = race.config.laps >= 99 ? String(Math.max(1, p.lap)) : `${Math.max(1, p.lap)} / ${race.config.laps}`;
      this.goalRow.classList.toggle("hidden", !this.goal);
      if (this.goal) {
        this.goalLabel.textContent = this.goal.label;
        this.goalValue.textContent = this.goal.text;
      }
    }
    this.time.textContent = formatTime(p.finished ? p.finishTime : race.time);
    this.last.textContent = formatTime(p.lastLapTime);
    this.best.textContent = formatTime(p.bestLapTime);

    const dv = race.driven; // the supertruck while the player has taken it over
    this.speed.textContent = String(Math.round(msToKmh(dv.speed)));
    this.throttle.textContent = Math.round(dv.throttle * 100) + "%";
    this.speedFill.style.width = Math.min(100, (dv.speed / dv.stats.topSpeed) * 100).toFixed(1) + "%";
    this.throttleMark.style.left = (dv.throttle * 100).toFixed(1) + "%";

    // Standings with live time gaps to the leader (refreshed a few times per second).
    this.standingsTimer -= frameDt;
    if (this.standingsTimer <= 0) {
      this.standingsTimer = 0.2;
      const leader = race.standings[0];
      this.standings.innerHTML = race.standings
        .map((v, i) => {
          let gap = "";
          if (v.eliminated) {
            return (
              `<div class="row out${v.isPlayer ? " me" : ""}"><span class="n">${i + 1}</span>` +
              `<span class="chip" style="background:${v.team >= 0 ? TEAMS[v.team].color : v.def.color}"></span>` +
              `<span class="name">${v.boss ? "???" : v.def.name}<small>${v.isPlayer ? "YOU" : v.boss ? "" : v.driverName}</small></span><span class="gap">OUT</span></div>`
            );
          }
          if (race.mode === "elimination" && race.state !== "countdown" && i === race.alive.length - 1 && i > 0 && !v.finished) {
            // Last of the cars still running: out at the end of this lap unless it moves up.
            return (
              `<div class="row danger${v.isPlayer ? " me" : ""}"><span class="n">${i + 1}</span>` +
              `<span class="chip" style="background:${v.team >= 0 ? TEAMS[v.team].color : v.def.color}"></span>` +
              `<span class="name">${v.boss ? "???" : v.def.name}<small>${v.isPlayer ? "YOU" : v.boss ? "" : v.driverName}</small></span><span class="gap">DANGER</span></div>`
            );
          }
          if (race.mode === "takeover") gap = `${v.points} PT${race.truckDriver === v ? " · TRUCK" : ""}`;
          else if (i === 0) gap = v.finished ? (race.mode === "elimination" ? "WINNER" : "FIN") : "LEADER";
          else if (race.state !== "countdown") {
            const laps = v.finished ? 0 : race.lapsBehind(leader, v);
            const g = race.gapBetween(leader, v);
            gap = laps > 0 ? `+${laps} LAP${laps > 1 ? "S" : ""}` : isFinite(g) ? "+" + g.toFixed(1) : "";
          }
          return (
            `<div class="row${v.isPlayer ? " me" : ""}"><span class="n">${i + 1}</span>` +
            `<span class="chip" style="background:${v.team >= 0 ? TEAMS[v.team].color : v.def.color}"></span>` +
            `<span class="name">${v.boss ? "???" : v.def.name}<small>${v.isPlayer ? "YOU" : v.boss ? "" : v.driverName}</small></span><span class="gap">${gap}</span></div>`
          );
        })
        .join("");
    }

    // Start lights: one more red lamp each second, all green on GO.
    const lit = race.state === "countdown" ? 4 - Math.ceil(race.countdown) : race.time < 0.9 ? 4 : 0;
    if (lit !== this.lastLights) {
      this.lastLights = lit;
      this.lights.className = lit === 0 ? "off" : lit === 4 ? "green" : "";
      this.lights.querySelectorAll("i").forEach((el, i) => el.classList.toggle("on", lit === 4 || i < lit));
    }

    if (race.combat.enabled) this.updateCombat(race);
    if (this.feedItems.length) {
      for (const f of this.feedItems) f.life -= frameDt;
      if (this.feedItems.some((f) => f.life <= 0)) {
        this.feedItems = this.feedItems.filter((f) => f.life > 0);
        this.renderFeed();
      }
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
      if (this.bannerTimer <= 0) this.banner.className = "";
    }
  }
}
