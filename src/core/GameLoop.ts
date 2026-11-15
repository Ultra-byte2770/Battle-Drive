import { SIM_DT } from "./units.js";

/**
 * Fixed-timestep loop. Simulation always advances in SIM_DT steps (60 Hz);
 * rendering runs once per animation frame and receives an interpolation
 * alpha, so physics never depends on the display frame rate.
 */
export class GameLoop {
  private accumulator = 0;
  private last = 0;
  private running = false;
  private rafId = 0;

  constructor(
    private readonly step: (dt: number) => void,
    private readonly render: (alpha: number, frameDt: number) => void,
    private readonly isSimPaused: () => boolean,
  ) {}

  start(): void {
    if (this.running) return;
    this.running = true;
    this.last = performance.now();
    const tick = (now: number) => {
      if (!this.running) return;
      this.rafId = requestAnimationFrame(tick);
      let frameDt = (now - this.last) / 1000;
      this.last = now;
      if (frameDt > 0.25) frameDt = 0.25; // tab was hidden / long hitch: do not spiral
      if (this.isSimPaused()) {
        this.accumulator = 0;
        this.render(1, frameDt);
        return;
      }
      this.accumulator += frameDt;
      let steps = 0;
      while (this.accumulator >= SIM_DT && steps < 8) {
        this.step(SIM_DT);
        this.accumulator -= SIM_DT;
        steps++;
      }
      if (steps === 8) this.accumulator = 0;
      this.render(this.accumulator / SIM_DT, frameDt);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  stop(): void {
    this.running = false;
    cancelAnimationFrame(this.rafId);
  }
}
