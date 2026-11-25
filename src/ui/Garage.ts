import { CarDef, CARS, PLAYER_CARS, getCar } from "../data/cars.js";
import type { WeaponDef } from "../data/weapons.js";
import { isCompatible, MANUFACTURER_NAMES } from "../data/equipment.js";
import {
  ALL_ITEMS, CAR_PRICES, CAR_UPGRADES, carUpgradePrice, equipmentAtLevel, getItem, isWeapon, ItemDef, itemUpgrade, itemUpgradePrice, itemValueAt, MAX_LEVEL, PRICES, UpgradeCategory, upgradedStats,
  upgradeMultiplier, weaponAtLevel,
} from "../progression/Economy.js";
import { builtInItems, PRESETS_PER_CAR, Progress } from "../progression/Save.js";
import { assetUrl } from "../render/Assets.js";
import { carCardHtml, itemSummary, num } from "./CarCard.js";
import { escapeHtml } from "./html.js";
import { energyFor } from "../vehicle/Vehicle.js";

const $ = <T extends HTMLElement = HTMLElement>(id: string): T => document.getElementById(id) as T;

type Tab = "vehicles" | "loadouts" | "shop" | "upgrades" | "presets" | "save";
const TABS: { id: Tab; label: string }[] = [
  { id: "vehicles", label: "Vehicles" },
  { id: "loadouts", label: "Loadouts" },
  { id: "shop", label: "Shop" },
  { id: "upgrades", label: "Upgrades" },
  { id: "presets", label: "Presets" },
  { id: "save", label: "Save data" },
];

type ShopFilter = "all" | "weapons" | "equipment" | "fits";

const pips = (level: number): string =>
  `<span class="pips">${Array.from({ length: MAX_LEVEL }, (_, i) => `<i class="${i < level ? "on" : ""}"></i>`).join("")}</span>`;

const RELIC_ITEM_HINT = "Relic · comes with a Relic car";

const makeTag = (item: ItemDef): string =>
  item.manufacturer ? `<i class="excl">${MANUFACTURER_NAMES[item.manufacturer]}</i>` : `<i class="gen">Generic</i>`;

/**
 * Garage: vehicles, loadouts, shop, upgrades, presets and save data. It only ever
 * changes progress through the Progress rules (buy / upgrade / install ...), and
 * redraws itself from the saved state after every action.
 */
export class Garage {
  private tab: Tab = "vehicles";
  private slot: 0 | 1 | 2 = 0;
  private shopFilter: ShopFilter = "all";
  private message = "";
  private messageBad = false;
  private confirmReset = false;
  private root = $("garage-body");

  constructor(
    private readonly progress: Progress,
    private readonly onBack: () => void,
    private readonly storageAvailable: boolean,
  ) {
    $("garage-tabs").innerHTML = TABS.map((t) => `<button data-tab="${t.id}">${t.label}</button>`).join("");
    $("garage-tabs").addEventListener("click", (e) => {
      const b = (e.target as HTMLElement).closest<HTMLElement>("[data-tab]");
      if (!b) return;
      this.tab = b.dataset.tab as Tab;
      this.say("");
      this.render();
    });
    $("garage-cars").addEventListener("click", (e) => {
      const b = (e.target as HTMLElement).closest<HTMLElement>("[data-car]");
      if (!b) return;
      if (!this.progress.ownsCar(b.dataset.car!)) {
        this.showCar(b.dataset.car!);
        this.render();
        return;
      }
      this.progress.selectCar(b.dataset.car!);
      this.say("");
      this.render();
    });
    $("btn-garage-back").addEventListener("click", () => this.onBack());
    this.root.addEventListener("click", (e) => this.onClick(e));
    this.root.addEventListener("change", (e) => this.onChange(e));
  }

  private get carId(): string {
    return this.progress.data.selectedCar;
  }

  private say(text: string, bad = false): void {
    this.message = text;
    this.messageBad = bad;
  }

  /** Run a progress action that returns an error string or null. */
  private act(result: string | null, ok: string): void {
    if (result) this.say(result, true);
    else this.say(ok);
    this.render();
  }

  /** A car is pointed at but not owned yet. Shown in the dealership with its price. */
  private focusCar: string | null = null;

  open(tab?: Tab): void {
    if (tab) this.tab = tab;
    if (!this.focusCar) this.say("");
    this.render();
    if (this.focusCar) {
      this.root.querySelector(`[data-dealer="${this.focusCar}"]`)?.scrollIntoView({ block: "nearest" });
      this.focusCar = null;
    }
  }

  /** Jump to the Vehicles tab with a car for sale highlighted (call before open()). */
  showCar(carId: string): void {
    const def = getCar(carId);
    this.tab = "vehicles";
    this.focusCar = carId;
    this.say(def.special === "relic" ? `${def.name} is a Relic: ${def.unlockHint ?? "locked"}.` : `${def.name} is for sale in the dealership below: ${(CAR_PRICES[carId] ?? 0).toLocaleString("en-US")} credits.`);
  }

  // ------------------------------------------------------------------ events
  private onClick(e: Event): void {
    const el = (e.target as HTMLElement).closest<HTMLElement>("[data-act]");
    if (!el || (el as HTMLButtonElement).disabled) return;
    const pr = this.progress;
    const id = el.dataset.id ?? "";
    const car = pr.car(this.carId);
    if (el.dataset.act !== "reset") this.confirmReset = false;
    switch (el.dataset.act) {
      case "buy-car":
        this.act(pr.buyCar(id), `${getCar(id).name} bought and selected. It has its own upgrades and five presets.`);
        break;
      case "pick-car":
        if (!pr.ownsCar(id)) break;
        pr.selectCar(id);
        this.say(`${getCar(id).name} selected`);
        this.render();
        break;
      case "slot":
        this.slot = Number(el.dataset.slot) as 0 | 1 | 2;
        this.render();
        break;
      case "install":
        this.act(pr.install(this.carId, car.activePreset, this.slot, id || null), id ? `${getItem(id).name} installed. No installation fee.` : "Equipment slot cleared");
        break;
      case "goto-shop":
        this.tab = "shop";
        this.render();
        break;
      case "filter":
        this.shopFilter = el.dataset.f as ShopFilter;
        this.render();
        break;
      case "buy":
        this.act(pr.buy(id), `${getItem(id).name} purchased. It is yours permanently, on every compatible car.`);
        break;
      case "up-car": {
        const cat = id as UpgradeCategory;
        this.act(pr.upgradeCar(this.carId, cat), `${getCar(this.carId).name}: ${CAR_UPGRADES.find((u) => u.id === cat)!.label} upgraded`);
        break;
      }
      case "up-item":
        this.act(pr.upgradeItem(id), `${getItem(id).name} upgraded. The new level applies on every car that carries it.`);
        break;
      case "use-preset":
        pr.selectPreset(this.carId, Number(el.dataset.i));
        this.say(`Preset ${Number(el.dataset.i) + 1} selected`);
        this.render();
        break;
      case "dup-preset": {
        const from = Number(el.dataset.i);
        const to = Number((this.root.querySelector<HTMLSelectElement>(`select[data-dup="${from}"]`))!.value);
        this.act(pr.duplicatePreset(this.carId, from, to), `Preset ${from + 1} copied to slot ${to + 1}`);
        break;
      }
      case "export": {
        const text = pr.exportText();
        this.root.querySelector<HTMLTextAreaElement>("#save-text")!.value = text;
        try {
          const a = document.createElement("a");
          a.href = URL.createObjectURL(new Blob([text], { type: "application/json" }));
          a.download = "battle-drive-save.json";
          a.click();
          URL.revokeObjectURL(a.href);
          this.say("Save exported: downloaded as battle-drive-save.json and shown in the box below.");
        } catch {
          this.say("Save text is in the box below. Copy it somewhere safe.");
        }
        this.renderMessage();
        break;
      }
      case "import": {
        const text = this.root.querySelector<HTMLTextAreaElement>("#save-text")!.value.trim();
        if (!text) {
          this.say("Paste exported save text into the box (or choose a file) first.", true);
          this.renderMessage();
        } else this.act(pr.importText(text), "Save imported.");
        break;
      }
      case "reset":
        if (!this.confirmReset) {
          this.confirmReset = true;
          this.say("Press Reset again to erase all progress. Export first if you want a backup.", true);
        } else {
          this.confirmReset = false;
          pr.reset();
          this.say("Progress reset.");
        }
        this.render();
        break;
    }
  }

  private onChange(e: Event): void {
    const t = e.target as HTMLElement;
    if (t instanceof HTMLInputElement && t.dataset.rename !== undefined) {
      this.progress.renamePreset(this.carId, Number(t.dataset.rename), t.value);
      this.say("Preset renamed");
      this.render();
    } else if (t instanceof HTMLInputElement && t.type === "file" && t.files?.[0]) {
      t.files[0].text().then((text) => this.act(this.progress.importText(text), "Save imported from file."));
    }
  }

  // ------------------------------------------------------------------ rendering
  private renderMessage(): void {
    const m = $("garage-message");
    m.textContent = this.message;
    m.className = this.message ? (this.messageBad ? "bad" : "good") : "";
  }

  render(): void {
    const pr = this.progress;
    $("garage-credits").textContent = pr.data.credits.toLocaleString("en-US");
    document.querySelectorAll<HTMLElement>("#garage-tabs button").forEach((b) => b.classList.toggle("on", b.dataset.tab === this.tab));
    $("garage-cars").innerHTML = [...PLAYER_CARS().filter((c) => pr.ownsCar(c.id)), ...PLAYER_CARS().filter((c) => !pr.ownsCar(c.id))]
      .map((c) => {
        const owned = pr.ownsCar(c.id);
        const sub = owned ? c.manufacturerName : c.special === "relic" ? "Relic · locked" : `For sale · ${(CAR_PRICES[c.id] ?? 0).toLocaleString("en-US")} cr`;
        return `<button data-car="${c.id}" class="${c.id === this.carId ? "on" : ""}${owned ? "" : " locked"}" style="--c:${c.color}"><img src="${assetUrl(c.sprite)}" alt=""><span>${c.name}<small>${sub}</small></span></button>`;
      })
      .join("");
    this.renderMessage();
    const html: Record<Tab, () => string> = {
      vehicles: () => this.vehiclesHtml(),
      loadouts: () => this.loadoutsHtml(),
      shop: () => this.shopHtml(),
      upgrades: () => this.upgradesHtml(),
      presets: () => this.presetsHtml(),
      save: () => this.saveHtml(),
    };
    this.root.className = "tab-" + this.tab;
    this.root.innerHTML = html[this.tab]();
  }

  private vehiclesHtml(): string {
    const pr = this.progress;
    const forSale = PLAYER_CARS().filter((c) => !pr.ownsCar(c.id) && CAR_PRICES[c.id] !== undefined);
    const relics = PLAYER_CARS().filter((c) => !pr.ownsCar(c.id) && c.special === "relic");
    const dealer = forSale.length
      ? `<h3 class="g-dealer-h">Dealership</h3><p class="hint">New models from the same four manufacturers. Each one fits its maker's exclusive weapons and equipment, and comes with its own upgrades and five presets. Bought for good.</p>` +
        `<div class="g-cards">` +
        forSale
          .map((c) => {
            const price = CAR_PRICES[c.id] ?? 0;
            const afford = pr.data.credits >= price;
            const card = carCardHtml(c, c.stats, { price }).replace('class="car-card locked"', `class="car-card locked${this.focusCar === c.id ? " focus" : ""}"`);
            return (
              `<div class="g-dealer" data-dealer="${c.id}">${card}<div class="g-carbuy"><span class="price${afford ? "" : " short"}">${price.toLocaleString("en-US")} cr</span>` +
              `<button class="mini" data-act="buy-car" data-id="${c.id}" ${afford ? "" : "disabled"}>${afford ? `Buy ${c.name}` : `Need ${(price - pr.data.credits).toLocaleString("en-US")} more`}</button></div></div>`
            );
          })
          .join("") +
        `</div>`
      : "";
    const relicHtml = relics.length
      ? `<h3 class="g-dealer-h">Relics</h3><p class="hint">Relics are never for sale. They fit every weapon and item, whoever made it.</p><div class="g-cards">` +
        relics.map((c) => `<div class="g-dealer" data-dealer="${c.id}">${carCardHtml(c, c.stats, { lock: "Relic · locked" })}<div class="g-carbuy"><span class="price">${c.unlockHint ?? "Locked"}</span></div></div>`).join("") +
        `</div>`
      : "";
    return (
      `<p class="hint">Your vehicles. Performance upgrades are separate for each vehicle; brighter bar ends show what upgrades have added.</p>` +
      `<div class="g-cards">` +
      PLAYER_CARS().filter((c) => pr.ownsCar(c.id)).map((c) => {
        const stats = upgradedStats(c.stats, pr.car(c.id).upgrades);
        const p = pr.activePreset(c.id);
        const note = c.fixedLoadout
          ? `Built in · ${builtInItems(c).map((id) => getItem(id).name).join(", ")}`
          : `Preset: ${escapeHtml(p.name)} · ${getItem(p.weapons[0]).name}, ${getItem(p.weapons[1]).name}${p.equipment ? ", " + getItem(p.equipment).name : ""}`;
        return carCardHtml(c, stats, { note }).replace('class="car-card"', `class="car-card${c.id === this.carId ? " sel" : ""}" data-act="pick-car" data-id="${c.id}"`);
      }).join("") +
      `</div>` +
      dealer +
      relicHtml
    );
  }

  /** The item as it performs at the player's current level, on the car being edited (energy cost included). */
  private leveled(item: ItemDef): ItemDef {
    const lvl = this.progress.itemLevel(item.id);
    const car = getCar(this.carId);
    return isWeapon(item) ? energyFor(weaponAtLevel(item, lvl), car, true) : energyFor(equipmentAtLevel(item, lvl), car, false);
  }

  private loadoutsHtml(): string {
    const pr = this.progress;
    const carDef = getCar(this.carId);
    if (carDef.fixedLoadout) return this.fixedLoadoutHtml(carDef);
    const car = pr.car(this.carId);
    const preset = car.presets[car.activePreset];
    const slotIds: (string | null)[] = [preset.weapons[0], preset.weapons[1], preset.equipment];
    const labels = ["Weapon slot 1", "Weapon slot 2", "Equipment slot"];
    const slots = slotIds
      .map((id, i) => {
        const item = id ? this.leveled(getItem(id)) : null;
        return (
          `<button class="g-slot${this.slot === i ? " on" : ""}" data-act="slot" data-slot="${i}"><span class="tag">${labels[i]}</span>` +
          (item
            ? `<span class="nm">${item.name}</span><span class="meta">${pips(pr.itemLevel(item.id))} ${makeTag(item)}</span><span class="sum">${itemSummary(item)}</span><span class="blurb">${item.blurb}</span>`
            : `<span class="nm dim">Empty</span><span class="sum">No equipment installed</span>`) +
          `</button>`
        );
      })
      .join("");

    const wantWeapon = this.slot < 2;
    const pool = ALL_ITEMS.filter((i) => isWeapon(i) === wantWeapon && i.manufacturer !== "supertruck");
    const rows = pool
      .map((base) => {
        const owned = pr.owns(base.id);
        const fits = isCompatible(base, carDef.manufacturer);
        const item = this.leveled(base);
        const installedHere = slotIds[this.slot] === base.id;
        const inOther = wantWeapon && slotIds[1 - this.slot] === base.id;
        let action: string;
        if (!fits) action = `<span class="lock">${MANUFACTURER_NAMES[base.manufacturer!]} cars only</span>`;
        else if (!owned) action = PRICES[base.id] === undefined ? `<span class="lock">${RELIC_ITEM_HINT}</span>` : `<button class="mini ghost" data-act="goto-shop">Shop · ${PRICES[base.id]} cr</button>`;
        else if (installedHere) action = `<span class="here">Installed</span>`;
        else action = `<button class="mini" data-act="install" data-id="${base.id}">${inOther ? "Swap here" : "Install"}</button>`;
        return (
          `<div class="g-row${!fits || !owned ? " off" : ""}${installedHere ? " cur" : ""}"><span class="nm">${item.name} ${makeTag(item)}</span>` +
          `<span class="sum">${owned ? pips(pr.itemLevel(base.id)) + " " : ""}${itemSummary(item)}</span><span class="act">${action}</span></div>`
        );
      })
      .join("");
    const clear = this.slot === 2 && preset.equipment ? `<button class="mini ghost" data-act="install" data-id="">Remove equipment</button>` : "";
    return (
      `<p class="hint">Editing <b>${escapeHtml(preset.name)}</b> (preset ${car.activePreset + 1} of ${PRESETS_PER_CAR}) for <b>${carDef.name}</b>. Changes are saved straight to the preset. ` +
      (carDef.special === "relic"
        ? `The ${carDef.name} is a Relic: it takes every weapon and item, whoever made it. `
        : `Generic items fit every car. <b>${carDef.manufacturerName}</b> exclusive items fit any ${carDef.manufacturerName} vehicle. Relic items fit every car but use double energy on anything that is not a Relic. `) +
      `Energy costs shown are for the ${carDef.name}. Installing is free.</p>` +
      `<div class="g-loadout"><div class="g-slots">${slots}</div>` +
      `<div class="g-list"><div class="g-list-head"><span>${wantWeapon ? "Weapons" : "Equipment"} for ${labels[this.slot].toLowerCase()}</span>${clear}</div>${rows}</div></div>`
    );
  }

  /** A supertruck has no loadout to edit: show its built-in systems instead. */
  private fixedLoadoutHtml(carDef: CarDef): string {
    const pr = this.progress;
    const fx = carDef.fixedLoadout!;
    // Where each system sits: the trailer carries mounted weapons, mines and the equipment.
    const where = (id: string, i: number): string => {
      const it = getItem(id);
      if (i >= fx.weapons.length) return "Trailer system · Space";
      const w = it as WeaponDef;
      return `${w.mount === "trailer" || w.kind === "mine" ? "Trailer" : "Cab"} weapon · key ${i + 1}`;
    };
    const cards = builtInItems(carDef)
      .map((id, i) => {
        const item = this.leveled(getItem(id));
        return (
          `<div class="g-slot fixed"><span class="tag">${where(id, i)}</span><span class="nm">${item.name}</span>` +
          `<span class="meta">${pips(pr.itemLevel(id))} <i class="excl">Built in</i></span><span class="sum">${itemSummary(item)}</span><span class="blurb">${item.blurb}</span></div>`
        );
      })
      .join("");
    return (
      `<p class="hint">The <b>${carDef.name}</b> is a supertruck: its systems are built into the cab and trailer and cannot be swapped. ` +
      `Choose a weapon with the number keys (or cycle with the switch key)${fx.equipment ? "; the trailer system uses the equipment key" : ""}. Upgrade them on the Upgrades tab.</p>` +
      `<div class="g-fixed">${cards}</div>`
    );
  }

  private shopHtml(): string {
    const pr = this.progress;
    const make = getCar(this.carId).manufacturer;
    const filters: { id: ShopFilter; label: string }[] = [
      { id: "all", label: "All" },
      { id: "weapons", label: "Weapons" },
      { id: "equipment", label: "Equipment" },
      { id: "fits", label: `Fits ${getCar(this.carId).name}` },
    ];
    const items = ALL_ITEMS.filter((i) => i.manufacturer !== "supertruck").filter((i) =>
      this.shopFilter === "weapons" ? isWeapon(i) : this.shopFilter === "equipment" ? !isWeapon(i) : this.shopFilter === "fits" ? isCompatible(i, make) : true,
    );
    const cards = items
      .map((item) => {
        const owned = pr.owns(item.id);
        const price = PRICES[item.id];
        const afford = pr.data.credits >= price;
        const fits = isCompatible(item, make);
        const compat = item.manufacturer === "relic" ? "Fits every vehicle · double energy on non-Relic cars" : item.manufacturer ? `Fits any ${MANUFACTURER_NAMES[item.manufacturer]} vehicle` : "Fits every vehicle";
        return (
          `<div class="g-item${owned ? " owned" : ""}"><div class="top"><span class="nm">${item.name}</span>${makeTag(item)}</div>` +
          `<div class="kind">${isWeapon(item) ? "Weapon" : "Equipment"} · ${compat}${fits ? "" : ` <span class="warn">(not ${getCar(this.carId).name})</span>`}</div>` +
          `<div class="sum">${itemSummary(item)}</div><div class="blurb">${item.blurb}</div>` +
          `<div class="buy">${
            owned
              ? `<span class="here">Owned · Level ${pr.itemLevel(item.id)}</span>`
              : price === undefined
              ? `<span class="lock">${RELIC_ITEM_HINT}</span>`
              : `<span class="price${afford ? "" : " short"}">${price} cr</span><button class="mini" data-act="buy" data-id="${item.id}" ${afford ? "" : "disabled"}>${afford ? "Buy" : "Not enough"}</button>`
          }</div></div>`
        );
      })
      .join("");
    return (
      `<p class="hint">Purchases are permanent and cover every compatible car: no duplicate copies, no installation fees, no ammunition, no maintenance.</p>` +
      `<div class="g-filters">${filters.map((f) => `<button data-act="filter" data-f="${f.id}" class="${this.shopFilter === f.id ? "on" : ""}">${f.label}</button>`).join("")}</div>` +
      `<div class="g-shop">${cards}</div>`
    );
  }

  private upgradesHtml(): string {
    const pr = this.progress;
    const carDef = getCar(this.carId);
    const up = pr.car(this.carId).upgrades;
    const row = (label: string, level: number, cur: string, next: string | null, delta: string, price: number, act: string, id: string, sub = ""): string => {
      const max = level >= MAX_LEVEL;
      const afford = pr.data.credits >= price;
      return (
        `<div class="g-up"><span class="nm">${label}${sub}</span>${pips(level)}<span class="lv">L${level}</span>` +
        `<span class="val">${cur}${max ? "" : ` <i>→</i> <b>${next}</b> <em>${delta}</em>`}</span>` +
        `<span class="act">${
          max ? `<span class="here">Maximum</span>` : `<span class="price${afford ? "" : " short"}">${price} cr</span><button class="mini" data-act="${act}" data-id="${id}" ${afford ? "" : "disabled"}>Upgrade to L${level + 1}</button>`
        }</span></div>`
      );
    };
    const carRows = CAR_UPGRADES.map((u) => {
      const lvl = up[u.id];
      const base = carDef.stats[u.stat];
      // Car statistics are whole numbers everywhere they are shown.
      const cur = Math.round(base * upgradeMultiplier(u.maxGain, lvl));
      const next = Math.round(base * upgradeMultiplier(u.maxGain, Math.min(MAX_LEVEL, lvl + 1)));
      const pct = ((u.maxGain * 100) / (MAX_LEVEL - 1)).toFixed(0);
      return row(u.label, lvl, String(cur), String(next), `+${next - cur} (+${pct}%)`, lvl < MAX_LEVEL ? carUpgradePrice(lvl) : 0, "up-car", u.id);
    }).join("");
    const itemRows = pr.data.owned
      .map((id) => {
        const item = getItem(id);
        const lvl = pr.itemLevel(id);
        const u = itemUpgrade(item);
        const cur = itemValueAt(item, lvl), next = itemValueAt(item, Math.min(MAX_LEVEL, lvl + 1));
        return row(item.name, lvl, `${u.label} ${num(cur)}${u.unit}`, `${num(next)}${u.unit}`, `+${num(next - cur)}${u.unit}`, lvl < MAX_LEVEL ? itemUpgradePrice(item, lvl) : 0, "up-item", id, ` ${makeTag(item)}`);
      })
      .join("");
    return (
      `<div class="g-two"><section><h3>${carDef.name} performance</h3><p class="hint">Applies to this vehicle only. Mass and energy capacity are fixed.</p>${carRows}</section>` +
      `<section><h3>Weapons and equipment</h3><p class="hint">An item's level applies on every car it is installed on.</p>${itemRows}</section></div>`
    );
  }

  private presetsHtml(): string {
    const pr = this.progress;
    const car = pr.car(this.carId);
    const rows = car.presets
      .map((p, i) => {
        const active = car.activePreset === i;
        const names = [getItem(p.weapons[0]).name, getItem(p.weapons[1]).name, p.equipment ? getItem(p.equipment).name : "no equipment"];
        const targets = car.presets.map((_, j) => (j === i ? "" : `<option value="${j}">slot ${j + 1}</option>`)).join("");
        return (
          `<div class="g-preset${active ? " cur" : ""}"><span class="n">${i + 1}</span>` +
          `<input type="text" maxlength="24" value="${escapeHtml(p.name)}" data-rename="${i}" aria-label="Preset ${i + 1} name">` +
          `<span class="sum">${names.join(" · ")}</span>` +
          `<span class="act">${active ? `<span class="here">In use</span>` : `<button class="mini" data-act="use-preset" data-i="${i}">Use</button>`}` +
          `<select data-dup="${i}" aria-label="Copy preset ${i + 1} to">${targets}</select><button class="mini ghost" data-act="dup-preset" data-i="${i}">Duplicate</button></span></div>`
        );
      })
      .join("");
    return (
      `<p class="hint">${getCar(this.carId).name} has ${PRESETS_PER_CAR} presets, each storing two weapons and one equipment item. Type to rename (press Enter). ` +
      `Edit the contents of the preset in use on the Loadouts tab. You can also pick a preset on the race preparation screen.</p>${rows}`
    );
  }

  private saveHtml(): string {
    const s = this.progress.data.stats;
    return (
      `<p class="hint">Progress is saved automatically in this browser${this.storageAvailable ? "" : " — <b class=\"warn\">browser storage is not available here, so progress will be lost when the page closes. Use Export.</b>"}. ` +
      `Export gives you a file (and text) you can keep or move to another browser; Import replaces the current progress.</p>` +
      `<div class="g-stats"><span>Races <b>${s.races}</b></span><span>Wins <b>${s.wins}</b></span><span>Takedowns <b>${s.takedowns}</b></span><span>Credits earned <b>${s.creditsEarned}</b></span></div>` +
      `<div class="g-save"><button class="mini" data-act="export">Export save</button><button class="mini" data-act="import">Import from box</button>` +
      `<label class="mini ghost file">Import from file<input type="file" accept=".json,application/json,text/plain"></label>` +
      `<button class="mini ghost danger" data-act="reset">${this.confirmReset ? "Confirm reset" : "Reset progress"}</button></div>` +
      `<textarea id="save-text" spellcheck="false" placeholder="Exported save text appears here. Paste save text here to import."></textarea>`
    );
  }
}
