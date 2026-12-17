/** The stage is an 800 x 500 box; the core sits in its centre. */
export const STAGE_W = 800;
export const STAGE_H = 500;
const CENTER_X = 400;
const CENTER_Y = 245;
const RADIUS_X = 318;
const RADIUS_Y = 205;
/** The pathways start at the edge of the mesh around the sphere. */
const START_RADIUS = 168;

/** More experts than this and the last place becomes the way to the full list. */
export const MAX_SPOTS = 8;

export type Spot = readonly [number, number];

/** Evenly spread places around the core, mirrored left and right, the first one on the left. */
export function spotsFor(count: number): Spot[] {
  return Array.from({ length: count }, (_, i) => {
    const angle = (-90 - ((i + 0.5) * 360) / count) * (Math.PI / 180);
    return [
      Math.round(CENTER_X + RADIUS_X * Math.cos(angle)),
      Math.round(CENTER_Y + RADIUS_Y * Math.sin(angle)),
    ] as const;
  });
}

/** The curved line from the core to a place. */
export function pathTo([x, y]: Spot): string {
  const dx = x - CENTER_X;
  const dy = y - CENTER_Y;
  const k = START_RADIUS / Math.hypot(dx, dy);
  const bendX = CENTER_X + dx * 0.8 - dy * 0.08;
  const bendY = CENTER_Y + dy * 0.8 + dx * 0.08;
  return (
    `M${(CENTER_X + dx * k).toFixed(1)} ${(CENTER_Y + dy * k).toFixed(1)} ` +
    `Q${bendX.toFixed(1)} ${bendY.toFixed(1)} ${x} ${y}`
  );
}
