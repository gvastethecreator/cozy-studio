// Vendored from the customUI registry item `geometry` (only the parts Studio uses).
export type Point = { x: number; y: number };
export type Rect = { x: number; y: number; width: number; height: number };

export function rectFromPoints(a: Point, b: Point): Rect {
  return {
    x: Math.min(a.x, b.x),
    y: Math.min(a.y, b.y),
    width: Math.abs(a.x - b.x),
    height: Math.abs(a.y - b.y),
  };
}
