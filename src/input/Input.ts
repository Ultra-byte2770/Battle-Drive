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
  camera: ["KeyC"],
  zoomReset: ["Home"],
  pause: ["Escape"],
};

export class Input {
  bindings: Bindings = { ...DEFAULT_BINDINGS };
  private down = new Set<string>();
  private pressed = new Set<Action>();
  private wheel = 0;
  private codeToActions = new Map<string, Action[]>();

  constructor(private readonly surface: HTMLElement) {
    this.rebuild();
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
