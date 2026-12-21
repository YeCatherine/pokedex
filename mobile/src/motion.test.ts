import { describe, expect, it, vi } from "vitest";

vi.mock("react-native", () => ({
  AccessibilityInfo: {},
  Animated: {},
  Easing: {},
}));

const { entranceDelay, STAGGER_LIMIT, STAGGER_STEP_MS } =
  await import("./motion");

describe("entranceDelay", () => {
  it("cascades the first screenful of cards", () => {
    expect(entranceDelay(0, false)).toBe(0);
    expect(entranceDelay(3, false)).toBe(3 * STAGGER_STEP_MS);
  });
  it("shows cards scrolled into view later at once", () => {
    expect(entranceDelay(STAGGER_LIMIT, false)).toBe(0);
    expect(entranceDelay(500, false)).toBe(0);
  });
  it("never waits when the system asks for less motion", () => {
    expect(entranceDelay(3, true)).toBe(0);
  });
});
