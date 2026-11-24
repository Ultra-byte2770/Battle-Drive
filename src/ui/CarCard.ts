import { CarDef, CarStats, STAT_BAR_MAX } from "../data/cars.js";
import { isWeapon, ItemDef } from "../progression/Economy.js";
import { assetUrl } from "../render/Assets.js";
import { weaponSummary } from "./Hud.js";

export const STAT_ROWS: { key: keyof CarStats; label: string }[] = [
  { key: "topSpeed", label: "Top speed" },
  { key: "acceleration", label: "Acceleration" },
  { key: "braking", label: "Braking" },
  { key: "handling", label: "Handling" },
  { key: "stability", label: "Stability" },
  { key: "mass", label: "Mass (kg)" },
  { key: "health", label: "Health" },
  { key: "energy", label: "Energy" },
];

/** Show a number without trailing noise: 170, 3.8, 43.68 -> 43.7, 3.952 -> 3.95. */
export function num(v: number): string {
  if (Math.abs(v - Math.round(v)) < 1e-9) return String(Math.round(v));
  return v < 10 ? String(Math.round(v * 100) / 100) : String(Math.round(v * 10) / 10);
}

/**
 * Vehicle card built from the supplied artwork (concept render + top-down sprite).
 * `stats` are the car's current statistics; anything above the Level 1 base is drawn
 * as a brighter extension of the bar.
 */
export function carCardHtml(c: CarDef, stats: CarStats, opts: { artFailed?: boolean; note?: string; price?: number; lock?: string } = {}): string {
  const bars = STAT_ROWS.map((r) => {
    const base = c.stats[r.key], now = stats[r.key];
    const pctBase = Math.min(100, (base / STAT_BAR_MAX[r.key]) * 100);
    const pctNow = Math.min(100, (now / STAT_BAR_MAX[r.key]) * 100);
    const up = now > base + 1e-9;
    return (
      `<div class="stat"><span class="k">${r.label}</span><span class="bar"><i style="width:${pctBase.toFixed(1)}%"></i>` +
      (up ? `<i class="up" style="left:${pctBase.toFixed(1)}%;width:${(pctNow - pctBase).toFixed(1)}%"></i>` : "") +
      `</span><span class="v${up ? " upv" : ""}">${Math.round(now)}</span></div>`
    );
  }).join("");
  return `
    <button class="car-card${opts.price !== undefined || opts.lock ? " locked" : ""}" data-car="${c.id}" style="--c:${c.color};--a:${c.accent}">
      <div class="head"><span class="nm">${c.name}</span><span class="slashes">//</span></div>
      <div class="tag">${c.tagline}</div>
      <div class="art" style="background-image:url('${assetUrl(c.cardArt)}')">
        ${opts.lock ? `<div class="lockbar">${opts.lock}</div>` : opts.price !== undefined ? `<div class="lockbar">Not owned · ${opts.price.toLocaleString("en-US")} cr</div>` : ""}
        ${opts.artFailed ? '<div class="missing">sprite missing</div>' : `<img class="topdown" src="${assetUrl(c.sprite)}" alt="${c.name} top-down sprite">`}
      </div>
      <div class="mfr">${c.manufacturerName}</div>
      <div class="role">${opts.note ?? c.role}</div>
      ${c.trait ? `<div class="trait"><b>${c.trait.name}</b> ${c.trait.text}</div>` : ""}
      <div class="stats">${bars}</div>
    </button>`;
}

/** One-line numbers for any item (weapon or equipment). */
export function itemSummary(item: ItemDef): string {
  if (isWeapon(item)) return weaponSummary(item) + (item.interval ? ` · ${item.interval}s` : "");
  return `${item.energy}${item.energyPerSecond ? " + " + item.energyPerSecond + "/s" : ""} en · ${item.cooldown}s cooldown`;
}
