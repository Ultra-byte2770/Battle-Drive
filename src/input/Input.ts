/** Logical game actions. Keys / buttons are mapped to these through a bindings table,
 *  so rebinding later only means editing `bindings` (and saving it). */
export type Action =
  | "throttleUp"
  | "throttleDown"
  | "steerLeft"
  | "steerRight"
  | "fire"
  | "swapWeapon"
  | "equipment"
  | "cycleTarget"
  | "weapon1"
  | "weapon2"
  | "weapon3"
  | "weapon4"
  | "thrustLeft"
  | "thrustRight"
  | "camera"
  | "zoomReset"
  | "pause";

/** Codes are KeyboardEvent.code values, or "Mouse0" / "Mouse2" for mouse buttons. */
export type Bindings = Record<Action, string[]>;

export const DEFAULT_BINDINGS: Bindings = {
  throttleUp: ["KeyW", "ArrowUp"],
  throttleDown: ["KeyS", "ArrowDown"],
  steerLeft: ["KeyA", "ArrowLeft"],
  steerRight: ["KeyD", "ArrowRight"],
  fire: ["Mouse0", "KeyJ"],
  swapWeapon: ["Mouse2", "KeyK"],
  equipment: ["Space"], // reserved: equipment arrives in Milestone 4
  cycleTarget: ["KeyF"],
  weapon1: ["Digit1"],
  weapon2: ["Digit2"],
  weapon3: ["Digit3"],
  weapon4: ["Digit4"],
  thrustLeft: ["KeyQ"],
  thrustRight: ["KeyE"],
  camera: ["KeyC"],
  zoomReset: ["Home"],
  pause: ["Escape"],
};

/** Labels for the settings screen, in display order. */
export const ACTION_LABELS: { action: Action; label: string }[] = [
  { action: "throttleUp", label: "Raise throttle" },
  { action: "throttleDown", label: "Lower throttle" },
  { action: "steerLeft", label: "Move left" },
  { action: "steerRight", label: "Move right" },
  { action: "fire", label: "Fire selected weapon" },
  { action: "swapWeapon", label: "Switch weapon" },
  { action: "equipment", label: "Equipment" },
  { action: "cycleTarget", label: "Next target" },
  { action: "weapon1", label: "Select weapon 1" },
  { action: "weapon2", label: "Select weapon 2" },
  { action: "weapon3", label: "Select weapon 3 (supertrucks)" },
  { action: "weapon4", label: "Select weapon 4 (X-52)" },
  { action: "thrustLeft", label: "Side thruster left (Rev-9)" },
  { action: "thrustRight", label: "Side thruster right (Rev-9)" },
  { action: "camera", label: "Camera mode" },
  { action: "zoomReset", label: "Reset zoom" },
  { action: "pause", label: "Pause" },
];

/** Readable name of a key / button code. */
export function codeLabel(code: string): string {
  if (code === "Mouse0") return "Left mouse";
  if (code === "Mouse1") return "Middle mouse";
  if (code === "Mouse2") return "Right mouse";
  if (code.startsWith("Mouse")) return "Mouse " + code.slice(5);
  if (code.startsWith("Key")) return code.slice(3);
  if (code.startsWith("Digit")) return code.slice(5);
  if (code.startsWith("Arrow")) return code.slice(5) + " arrow";
  if (code === "Escape") return "Esc";
  return code.replace(/([a-z])([A-Z])/g, "$1 $2");
}

/** Short "key: action" hints built from the current bindings (first binding of each action). */
export function keyHints(b: Bindings, html: boolean): string {
  const k = (a: Action): string => (b[a][0] ? codeLabel(b[a][0]).replace(" mouse", " mouse").replace("Left mouse", "LMB").replace("Right mouse", "RMB") : "?");
  const items: [string, string][] = [
    [`${k("throttleUp")} ${k("throttleDown")}`, "throttle"],
    [`${k("steerLeft")} ${k("steerRight")}`, "lane"],
    [k("fire"), "fire"],
    [k("swapWeapon"), "swap"],
    [k("equipment"), "equipment"],
    [k("cycleTarget"), "target"],
    [k("camera"), "camera"],
    [k("pause"), "pause"],
  ];
  return html
    ? items.map(([key, what]) => `${key.split(" ").map((x) => `<kbd>${x}</kbd>`).join("")} ${what}`).join(" ")
    : items.map(([key, what]) => `${key.replace(" ", "/")} ${what}`).join(" · ");
}

export class Input {
  bindings: Bindings = { ...DEFAULT_BINDINGS };
  /** While set, the next key or mouse button is captured for rebinding instead of being played. */
  private capture: ((code: string | null) => void) | null = null;
  private down = new Set<string>();
  private pressed = new Set<Action>();
  private wheel = 0;
  private codeToActions = new Map<string, Action[]>();

  constructor(private readonly surface: HTMLElement) {
    this.rebuild();
    window.addEventListener(
      "keydown",
      (e) => {
        if (!this.capture) return;
        e.preventDefault();
        e.stopImmediatePropagation();
        const cb = this.capture;
        this.capture = null;
        cb(e.code === "Escape" ? null : e.code); // Esc cancels
      },
      { capture: true },
    );
    window.addEventListener(
      "mousedown",
      (e) => {
        if (!this.capture || !(e.target as HTMLElement).closest?.("[data-capture-zone]")) return;
        e.preventDefault();
        e.stopImmediatePropagation();
        const cb = this.capture;
        this.capture = null;
        cb("Mouse" + e.button);
      },
      { capture: true },
    );
    window.addEventListener("keydown", (e) => {
      const actions = this.codeToActions.get(e.code);
      if (!actions) return;
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement || e.target instanceof HTMLTextAreaElement) return;
      e.preventDefault();
      if (!e.repeat) for (const a of actions) this.pressed.add(a);
      this.down.add(e.code);
    });
    window.addEventListener("keyup", (e) => this.down.delete(e.code));
    window.addEventListener("blur", () => this.down.clear());
    surface.addEventListener("mousedown", (e) => {
      const code = "Mouse" + e.button;
      this.down.add(code);
      for (const a of this.codeToActions.get(code) ?? []) this.pressed.add(a);
    });
    window.addEventListener("mouseup", (e) => this.down.delete("Mouse" + e.button));
    // Right mouse button is a game control: never show the browser context menu over the game.
    surface.addEventListener("contextmenu", (e) => e.preventDefault());
    surface.addEventListener(
      "wheel",
      (e) => {
        e.preventDefault();
        this.wheel += e.deltaY;
      },
      { passive: false },
    );
  }

  /** Apply saved overrides on top of the defaults. */
  setBindings(overrides: Record<string, string[]>): void {
    this.bindings = { ...DEFAULT_BINDINGS };
    for (const a of Object.keys(DEFAULT_BINDINGS) as Action[]) {
      const o = overrides[a];
      if (Array.isArray(o) && o.length) this.bindings[a] = [...o];
    }
    this.rebuild();
  }

  /** Capture the next key or mouse button (mouse only inside an element marked data-capture-zone). */
  captureNext(cb: (code: string | null) => void): void {
    this.capture = cb;
  }

  get capturing(): boolean {
    return this.capture !== null;
  }

  rebuild(): void {
    this.codeToActions.clear();
    for (const action of Object.keys(this.bindings) as Action[]) {
      for (const code of this.bindings[action]) {
        const list = this.codeToActions.get(code) ?? [];
        list.push(action);
        this.codeToActions.set(code, list);
      }
    }
  }

  isDown(action: Action): boolean {
    for (const code of this.bindings[action]) if (this.down.has(code)) return true;
    return false;
  }

  /** True once per physical press. */
  consume(action: Action): boolean {
    return this.pressed.delete(action);
  }

  consumeWheel(): number {
    const w = this.wheel;
    this.wheel = 0;
    return w;
  }

  clear(): void {
    this.down.clear();
    this.pressed.clear();
    this.wheel = 0;
  }
}
