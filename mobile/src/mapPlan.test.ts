import { describe, expect, it } from "vitest";
import { CATCH_RANGE_M, planOf, planSummary } from "./mapPlan";

const centre = { lat: 52.52, lng: 13.405 };
// About 100 m in each direction at Berlin's latitude.
const dLat = 100 / 111_320;
const dLng = 100 / (111_320 * Math.cos((52.52 * Math.PI) / 180));

describe("planOf", () => {
  it("puts the centre in the middle, north up and east right", () => {
    const plan = planOf(centre, [
      { id: "n", label: "North", lat: centre.lat + dLat, lng: centre.lng },
      { id: "e", label: "East", lat: centre.lat, lng: centre.lng + dLng },
    ]);
    const n = plan.points.find((p) => p.id === "n")!;
    const e = plan.points.find((p) => p.id === "e")!;
    expect(n.x).toBeCloseTo(0.5, 2);
    expect(n.y).toBeLessThan(0.5);
    expect(e.x).toBeGreaterThan(0.5);
    expect(e.y).toBeCloseTo(0.5, 2);
  });

  it("scales to the farthest drop, which lands near the edge, not past it", () => {
    const plan = planOf(centre, [
      { id: "far", label: "Far", lat: centre.lat + 3 * dLat, lng: centre.lng },
      { id: "near", label: "Near", lat: centre.lat + dLat, lng: centre.lng },
    ]);
    expect(plan.radiusM).toBeGreaterThanOrEqual(300);
    const far = plan.points.find((p) => p.id === "far")!;
    expect(far.y).toBeGreaterThan(0);
    expect(far.y).toBeLessThan(0.1);
  });

  it("always shows the catch range, even with no drops or only close ones", () => {
    expect(planOf(centre, []).radiusM).toBeGreaterThan(CATCH_RANGE_M);
    const close = planOf(centre, [
      { id: "c", label: "Close", lat: centre.lat + dLat / 10, lng: centre.lng },
    ]);
    expect(close.rangeRatio).toBeGreaterThan(0);
    expect(close.rangeRatio).toBeLessThan(1);
  });

  it("leaves out drops without coordinates", () => {
    const plan = planOf(centre, [
      { id: "x", label: "No place" },
      { id: "y", label: "Null", lat: null, lng: null },
    ]);
    expect(plan.points).toEqual([]);
  });
});

describe("planSummary", () => {
  it("names the place and counts drops, the ones in range too", () => {
    expect(planSummary("Berlin, Alexanderplatz", 9, 1)).toBe(
      "Plan of 9 drops around Berlin, Alexanderplatz, 1 within catch range. Each one is listed below.",
    );
    expect(planSummary("Mitte", 1, 0)).toBe(
      "Plan of 1 drop around Mitte. Each one is listed below.",
    );
  });
});
