import { describe, expect, it } from 'vitest';
import { generateCortexGeometry } from './cortexGeometry';

describe('generateCortexGeometry', () => {
  const geometry = generateCortexGeometry();

  it('produces exactly 96 vertices', () => {
    expect(geometry.vertices).toHaveLength(96);
  });

  it('keeps every vertex within the projected sphere', () => {
    for (const vertex of geometry.vertices) {
      expect(Math.hypot(vertex.x - 400, vertex.y - 260)).toBeLessThanOrEqual(136.000001);
      expect(Math.abs(vertex.z)).toBeLessThanOrEqual(1.000001);
    }
  });

  it('is deterministic', () => {
    expect(generateCortexGeometry()).toEqual(geometry);
  });

  it('gives every vertex its three nearest-neighbour edges without duplicates', () => {
    const degree = new Map<number, number>();
    const keys = new Set<string>();
    for (const edge of geometry.edges) {
      const key = [edge.a.id, edge.b.id].sort((a, b) => a - b).join(':');
      expect(keys.has(key)).toBe(false);
      keys.add(key);
      degree.set(edge.a.id, (degree.get(edge.a.id) ?? 0) + 1);
      degree.set(edge.b.id, (degree.get(edge.b.id) ?? 0) + 1);
    }
    for (const vertex of geometry.vertices) {
      expect(degree.get(vertex.id) ?? 0).toBeGreaterThanOrEqual(3);
    }
  });

  it('projects five reference curves of 73 points each', () => {
    expect(geometry.curves).toHaveLength(5);
    for (const curve of geometry.curves) {
      expect(curve.points).toHaveLength(73);
    }
  });
});
