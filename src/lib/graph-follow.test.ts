import { describe, expect, it } from "vitest";
import { EDGE_MARGIN, READABLE_ZOOM, revealViewport } from "./graph-follow";

const size = { width: 800, height: 500 };
const node = { x: 400, y: 200, width: 210, height: 64 };

describe("revealViewport", () => {
  it("leaves the view alone when the node is comfortably in it", () => {
    expect(revealViewport({ x: 0, y: 0, zoom: 1 }, size, node)).toBeNull();
  });

  it("centres a node that is off screen, keeping the zoom", () => {
    const v = revealViewport({ x: 0, y: 0, zoom: 1 }, size, { ...node, x: 2000 })!;
    expect(v.zoom).toBe(1);
    expect(2105 * v.zoom + v.x).toBeCloseTo(400);
    expect(232 * v.zoom + v.y).toBeCloseTo(250);
  });

  it("moves for a node too near the edge", () => {
    const rect = { ...node, x: 800 - 210 - (EDGE_MARGIN - 10) };
    expect(revealViewport({ x: 0, y: 0, zoom: 1 }, size, rect)).not.toBeNull();
  });

  it("zooms to a readable level when the node would be too small", () => {
    const v = revealViewport({ x: 0, y: 0, zoom: 0.3 }, size, node)!;
    expect(v.zoom).toBe(READABLE_ZOOM);
    expect((400 + 105) * v.zoom + v.x).toBeCloseTo(400);
  });

  it("does not zoom in beyond readable, nor out", () => {
    expect(revealViewport({ x: 0, y: 0, zoom: 1.5 }, size, { ...node, x: 5000 })!.zoom).toBe(1.5);
  });

  it("does nothing while the graph has no size", () => {
    expect(revealViewport({ x: 0, y: 0, zoom: 1 }, { width: 0, height: 0 }, node)).toBeNull();
  });

  it("frames a group that is out of view", () => {
    const g = { x: 3000, y: 100, width: 1000, height: 400 };
    const v = revealViewport({ x: 0, y: 0, zoom: 1 }, size, g, { frame: true })!;
    expect(v.zoom).toBeCloseTo(Math.min((800 - 2 * EDGE_MARGIN) / 1000, (500 - 2 * EDGE_MARGIN) / 400));
    expect(3500 * v.zoom + v.x).toBeCloseTo(400);
  });

  it("leaves a group already in view", () => {
    expect(revealViewport({ x: 0, y: 0, zoom: 1 }, size, { x: 60, y: 60, width: 600, height: 300 }, { frame: true })).toBeNull();
  });
});
