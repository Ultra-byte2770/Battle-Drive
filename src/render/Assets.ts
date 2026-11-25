import { CARS } from "../data/cars.js";

/**
 * Image loading. Paths are relative to index.html. The single-file standalone
 * build injects `window.__BD_ASSETS__` (path -> data URI) so the same code runs
 * from a double-clicked HTML file with no server.
 */
export function assetUrl(path: string): string {
  const inlined = (globalThis as { __BD_ASSETS__?: Record<string, string> }).__BD_ASSETS__;
  return inlined?.[path] ?? path;
}

export interface CarSprite {
  image: HTMLImageElement;
  /** Small pre-scaled copy used when the car is tiny on screen (full-track camera). */
  small: HTMLCanvasElement;
}

export class Assets {
  readonly cars = new Map<string, CarSprite>();
  /** Car ids whose artwork failed to load (reported in the UI rather than silently replaced). */
  readonly failed: string[] = [];

  async load(): Promise<void> {
    await Promise.all(
      CARS.flatMap((def) => [
        [def.id, def.sprite],
        // A supertruck's trailer is a sprite of its own ("<id>:trailer").
        ...(def.supertruck ? [[def.id + ":trailer", def.supertruck.trailerSprite]] : []),
      ]).map(async ([key, src]) => {
        try {
          const image = await loadImage(assetUrl(src));
          const small = document.createElement("canvas");
          small.height = 128;
          small.width = Math.max(1, Math.round((128 * image.width) / image.height));
          const c = small.getContext("2d")!;
          c.imageSmoothingQuality = "high";
          c.drawImage(image, 0, 0, small.width, small.height);
          this.cars.set(key, { image, small });
        } catch {
          this.failed.push(key);
        }
      }),
    );
  }
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Failed to load " + src));
    img.src = src;
  });
}
