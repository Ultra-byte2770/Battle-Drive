import { Game } from "./core/Game.js";
import { Assets } from "./render/Assets.js";

async function boot(): Promise<void> {
  const canvas = document.getElementById("game") as HTMLCanvasElement;
  const loading = document.getElementById("loading")!;
  const assets = new Assets();
  await assets.load();
  loading.classList.add("hidden");
  const game = new Game(canvas, assets);
  // Exposed for debugging and automated browser tests.
  (window as unknown as { battleDrive: Game }).battleDrive = game;
}

boot().catch((err) => {
  const loading = document.getElementById("loading");
  if (loading) loading.textContent = "Battle Drive failed to start: " + (err?.message ?? err);
  console.error(err);
});
