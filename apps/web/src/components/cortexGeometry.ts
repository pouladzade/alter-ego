/**
 * Pure Cortex geometry. Produces 96 deterministic points on a unit sphere using
 * the golden angle and evenly spaced z; rotates Y +18° then X +12°; orthographically
 * projects them at radius 136 into the 800x520 viewBox. Each vertex connects to its
 * three nearest neighbours (computed in 3-D, where rotation preserves distance),
 * edges are deduplicated, and edges and points are sorted by depth so the renderer
 * draws rear geometry before front. Three great-circle meridians and two latitude
 * bands are also projected. No DOM, randomness, time or mutable external state.
 */

const CX = 400;
const CY = 260;
const R = 136;
const N = 96;
const AY = (18 * Math.PI) / 180;
const AX = (12 * Math.PI) / 180;
const GOLDEN = Math.PI * (3 - Math.sqrt(5));

/** A screen point after orthographic projection. */
export interface ProjectedPoint {
  x: number;
  y: number;
  z: number;
}

/** One vertex of the sphere mesh, with its pre-rotation world position. */
export interface CortexVertex extends ProjectedPoint {
  id: number;
  world: [number, number, number];
}

/** An undirected edge between two vertices, with its average depth. */
export interface CortexEdge {
  a: CortexVertex;
  b: CortexVertex;
  z: number;
}

/** A projected great circle or latitude band, as a polyline. */
export interface CortexCurve {
  points: ProjectedPoint[];
}

export interface CortexGeometry {
  vertices: CortexVertex[];
  edges: CortexEdge[];
  curves: CortexCurve[];
}

function project(x: number, y: number, z: number): ProjectedPoint {
  const x1 = x * Math.cos(AY) + z * Math.sin(AY);
  const z1 = -x * Math.sin(AY) + z * Math.cos(AY);
  const y2 = y * Math.cos(AX) - z1 * Math.sin(AX);
  const z2 = y * Math.sin(AX) + z1 * Math.cos(AX);
  return { x: CX + R * x1, y: CY - R * y2, z: z2 };
}

function makeVertex(i: number): CortexVertex {
  const z = 1 - (2 * (i + 0.5)) / N;
  const a = i * GOLDEN;
  const s = Math.sqrt(1 - z * z);
  const wx = s * Math.cos(a);
  const wy = s * Math.sin(a);
  return { id: i, ...project(wx, wy, z), world: [wx, wy, z] };
}

/** Squared 3-D distance between two vertices (rotation preserves distance). */
function distanceSq(a: CortexVertex, b: CortexVertex): number {
  const dx = a.world[0] - b.world[0];
  const dy = a.world[1] - b.world[1];
  const dz = a.world[2] - b.world[2];
  return dx * dx + dy * dy + dz * dz;
}

/** Projects a point onto the reference curves (73 samples per circle). */
function curvePoint(
  i: number,
  fx: (a: number) => number,
  fy: (a: number) => number,
  fz: (a: number) => number,
): ProjectedPoint {
  const a = (i * 2 * Math.PI) / 72;
  return project(fx(a), fy(a), fz(a));
}

export function generateCortexGeometry(): CortexGeometry {
  const vertices: CortexVertex[] = [];
  for (let i = 0; i < N; i++) {
    vertices.push(makeVertex(i));
  }

  const seen = new Set<string>();
  const edges: CortexEdge[] = [];
  for (const p of vertices) {
    const neighbors = vertices
      .filter((q) => q.id !== p.id)
      .sort((a, b) => distanceSq(p, a) - distanceSq(p, b) || a.id - b.id)
      .slice(0, 3);
    for (const q of neighbors) {
      const key = [p.id, q.id].sort((x, y) => x - y).join(':');
      if (seen.has(key)) {
        continue;
      }
      seen.add(key);
      edges.push({ a: p, b: q, z: (p.z + q.z) / 2 });
    }
  }

  const curves: CortexCurve[] = [];
  for (const theta of [0, Math.PI / 3, (2 * Math.PI) / 3]) {
    const points: ProjectedPoint[] = [];
    for (let i = 0; i < 73; i++) {
      points.push(
        curvePoint(
          i,
          (a) => Math.cos(a) * Math.cos(theta),
          (a) => Math.sin(a),
          (a) => Math.cos(a) * Math.sin(theta),
        ),
      );
    }
    curves.push({ points });
  }
  for (const sampleY of [-0.42, 0.42]) {
    const radius = Math.sqrt(1 - sampleY * sampleY);
    const points: ProjectedPoint[] = [];
    for (let i = 0; i < 73; i++) {
      points.push(
        curvePoint(
          i,
          (a) => radius * Math.cos(a),
          () => sampleY,
          (a) => radius * Math.sin(a),
        ),
      );
    }
    curves.push({ points });
  }

  return {
    vertices: [...vertices].sort((a, b) => a.z - b.z),
    edges: [...edges].sort((a, b) => a.z - b.z),
    curves,
  };
}
