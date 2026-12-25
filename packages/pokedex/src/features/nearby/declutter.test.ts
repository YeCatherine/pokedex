import { declutter, type Point } from './declutter';

const SIZE = 32;

/** Two square targets of SIZE px centred on a and b share some area. */
const overlap = (a: Point, b: Point) => Math.abs(a.x - b.x) < SIZE && Math.abs(a.y - b.y) < SIZE;

const placed = (points: Point[]) =>
  declutter(points, SIZE).map((offset, i) => ({ x: points[i].x + offset.x, y: points[i].y + offset.y }));

const noOverlaps = (points: Point[]) => {
  for (let i = 0; i < points.length; i++)
    for (let j = i + 1; j < points.length; j++) expect(overlap(points[i], points[j]), `${i} and ${j}`).toBe(false);
};

describe('declutter', () => {
  it('leaves markers that do not touch where they are', () => {
    const points = [
      { x: 0, y: 0 },
      { x: 40, y: 0 },
      { x: 0, y: 32 }
    ];
    expect(declutter(points, SIZE)).toEqual([
      { x: 0, y: 0 },
      { x: 0, y: 0 },
      { x: 0, y: 0 }
    ]);
  });

  it('separates two drops 22 px apart, as the Nearby phone view placed them', () => {
    // Measured on the 390 px phone layout: 32 px markers at (85, 866) and (63, 882).
    const result = placed([
      { x: 85, y: 866 },
      { x: 63, y: 882 }
    ]);
    noOverlaps(result);
    // Moved apart only as far as needed: one marker width plus the 0.5 px gap, and no further.
    expect(Math.abs(result[0].x - result[1].x)).toBe(SIZE + 0.5);
  });

  it('spreads drops on the same spot without stacking any of them', () => {
    noOverlaps(placed(Array.from({ length: 4 }, () => ({ x: 100, y: 100 }))));
  });

  it('untangles a crowded group the whole way, not only its first pair', () => {
    const crowd = [
      { x: 0, y: 0 },
      { x: 10, y: 4 },
      { x: 20, y: -6 },
      { x: 6, y: 18 },
      { x: 26, y: 14 },
      { x: 200, y: 200 }
    ];
    const result = placed(crowd);
    noOverlaps(result);
    // The drop far from the crowd stays put.
    expect(result[5]).toEqual({ x: 200, y: 200 });
  });

  it('gives the same answer every time for the same input', () => {
    const points = [
      { x: 5, y: 5 },
      { x: 5, y: 5 },
      { x: 12, y: 9 }
    ];
    expect(declutter(points, SIZE)).toEqual(declutter(points, SIZE));
  });

  it('handles no drops and one drop', () => {
    expect(declutter([], SIZE)).toEqual([]);
    expect(declutter([{ x: 3, y: 4 }], SIZE)).toEqual([{ x: 0, y: 0 }]);
  });
});
