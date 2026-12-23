import { describe, expect, it } from "vitest";
import {
  computeAlphaBoundingBox,
  computeCenteredDrawRect,
} from "@/lib/client-ai/canvasProcessor";

describe("Client Alpha Bounding-Box Auto-Crop & 10% Margin Math", () => {
  it("scans alpha > 12 accurately and ignores near-transparent fringes", () => {
    const w = 100;
    const h = 80;
    const rgba = new Uint8ClampedArray(w * h * 4);

    // Noise pixel with alpha=10 (below threshold 12) should be ignored
    rgba[(5 * w + 5) * 4 + 3] = 10;

    // Opaque garment rectangle from x=20..59 (width 40), y=10..49 (height 40)
    for (let y = 10; y <= 49; y++) {
      for (let x = 20; x <= 59; x++) {
        rgba[(y * w + x) * 4 + 3] = 255;
      }
    }

    const bbox = computeAlphaBoundingBox(rgba, w, h, 12);
    expect(bbox).toEqual({
      minX: 20,
      minY: 10,
      maxX: 59,
      maxY: 49,
      width: 40,
      height: 40,
    });
  });

  it("returns null for completely transparent images", () => {
    const rgba = new Uint8ClampedArray(20 * 20 * 4);
    expect(computeAlphaBoundingBox(rgba, 20, 20, 12)).toBeNull();
  });

  it("centers cropped garment on 1024x1024 with ~10% uniform breathing margin", () => {
    // Tall garment 200x400
    const rect = computeCenteredDrawRect(
      { minX: 10, minY: 20, maxX: 209, maxY: 419, width: 200, height: 400 },
      1024,
      0.1
    );

    // Usable span = round(1024 * 0.8) = 819
    expect(rect.canvasSize).toBe(1024);
    expect(rect.dh).toBe(819);
    expect(rect.dw).toBe(410);
    // Vertical margin ~10% on top and bottom
    expect(rect.dy).toBeGreaterThanOrEqual(102);
    expect(1024 - (rect.dy + rect.dh)).toBeGreaterThanOrEqual(102);
    // Horizontally centered
    expect(rect.dx).toBe(Math.round((1024 - rect.dw) / 2));
  });
});
