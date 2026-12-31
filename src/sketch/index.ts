import { BufferGeometry, Float32BufferAttribute, ShapeUtils, SphereGeometry, Vector2 } from 'three'
import type { Point } from '../types'
import { bounds, crossings, nearlyRound, outline, roundCorners } from './outline'

export interface Solid {
  geometry: BufferGeometry
  hull: Point[]
  profile?: Point[]
  depth: number
  ball: boolean
}

function convexHull(points: Vector2[]) {
  const sorted = [...points].sort((a, b) => a.x - b.x || a.y - b.y)
  function half(points: Vector2[]) {
    const result: Point[] = []
    for (const { x, y } of points) {
      while (result.length >= 2) {
        const a = result[result.length - 2],
          b = result[result.length - 1]
        if ((b.x - a.x) * (y - a.y) - (b.y - a.y) * (x - a.x) > 1e-9) break
        result.pop()
      }
      result.push({ x, y })
    }
    result.pop()
    return result
  }
  return [...half(sorted), ...half(sorted.reverse())]
}

// Push the side wall out from the cap instead of shrinking the cap, which
// can invert the tips of a star. Limit offsets where two edges converge.
function roundedRim(cap: Vector2[]) {
  const n = cap.length
  const edges = cap.map((p, i) => cap[(i + 1) % n].clone().sub(p))
  const directions = edges.map((e) => e.clone().normalize())
  const normals = directions.map((next, i) => {
    const prev = directions[(i + n - 1) % n]
    return new Vector2(prev.y + next.y, -prev.x - next.x).normalize()
  })
  const radius = normals.map((normal, i) => {
    const j = (i + n - 1) % n
    const limit = Math.max(0.001, normal.dot(directions[i]), -normal.dot(directions[j]))
    return Math.min(0.061, (0.4 * Math.min(edges[i].length(), edges[j].length())) / limit)
  })
  // Taper the rounding locally around narrow notches. A tight cleft in
  // a heart should not sharpen the bevel everywhere else.
  for (let retry = 0; retry < 9; retry++) {
    for (let k = 0; k < n * 2; k++) {
      const i = k % n,
        j = (i + 1) % n
      radius[j] = Math.min(radius[j], radius[i] + edges[i].length() * 0.45)
      const a = n - 1 - i,
        b = (a + 1) % n
      radius[a] = Math.min(radius[a], radius[b] + edges[a].length() * 0.45)
    }
    const rim = cap.map((p, i) => p.clone().addScaledVector(normals[i], radius[i]))
    const hits: Vector2[][] = rim.map(() => [])
    if (!crossings(rim, hits)) return rim
    for (let i = 0; i < n; i++) {
      if (hits[i].length || hits[(i + n - 1) % n].length) radius[i] *= 0.5
    }
  }
}

function extrude(cap: Vector2[], rim: Vector2[], depth: number) {
  const triangles = ShapeUtils.triangulateShape(cap, [])
  const n = cap.length
  if (triangles.length !== n - 2) return null
  const positions: number[] = [],
    normals: number[] = [],
    uv: number[] = [],
    indices: number[] = []
  const steps = 7
  const bevel = depth * 0.39

  // Two quarter ellipses and a short straight wall. Analytic normals keep
  // the cap smooth independently of how its triangles happen to be laid out.
  for (let layer = 0; layer <= 2 * steps + 1; layer++) {
    const top = layer > steps
    const angle = ((layer - steps - Number(top)) * Math.PI) / (2 * steps)
    const c = Math.cos(angle),
      s = Math.sin(angle)
    const z = (top ? 1 : -1) * (depth / 2 - bevel) + bevel * s
    const ring = cap.map((p, i) => p.clone().lerp(rim[i], c))
    for (let i = 0; i < n; i++) {
      const p = ring[i]
      const left = p
        .clone()
        .sub(ring[(i + n - 1) % n])
        .normalize()
      const right = ring[(i + 1) % n].clone().sub(p).normalize()
      const out = new Vector2(left.y + right.y, -left.x - right.x).normalize()
      const radius = Math.max(0.001, out.dot(rim[i].clone().sub(cap[i])))
      const nz = radius * s,
        nr = bevel * c
      const length = Math.hypot(nz, nr)
      positions.push(p.x, p.y, z)
      normals.push((out.x * nr) / length, (out.y * nr) / length, nz / length)
      uv.push(p.x + 0.5, p.y + 0.5)
      if (layer === 0) continue
      const a = (layer - 1) * n + i,
        b = (layer - 1) * n + ((i + 1) % n)
      indices.push(a, b, a + n, b, b + n, a + n)
    }
  }
  const last = (2 * steps + 1) * n
  for (const [a, b, c] of triangles) indices.push(c, b, a, a + last, b + last, c + last)
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3))
  geometry.setAttribute('normal', new Float32BufferAttribute(normals, 3))
  geometry.setAttribute('uv', new Float32BufferAttribute(uv, 2))
  geometry.setIndex(indices)
  return geometry
}

/** Input uses top-left screen pixels. Output uses centred, Y-up world units. */
export function solidFromStroke(points: readonly Point[], finish = false): Solid | null {
  const polygon = outline(points, finish)
  if (polygon.length < 3) return null
  if (nearlyRound(polygon)) {
    const hull = Array.from({ length: 32 }, (_, i) => ({
      x: Math.cos((i * Math.PI) / 16) / 2,
      y: Math.sin((i * Math.PI) / 16) / 2,
    }))
    return { geometry: new SphereGeometry(0.5, 48, 32), hull, depth: 1, ball: true }
  }
  const cap = roundCorners(polygon)
  if (cap.length < 3 || crossings(cap)) return null
  const rim = roundedRim(cap)
  if (!rim) return null
  const { center, span, aspect } = bounds(rim)
  for (const p of [...cap, ...rim]) p.sub(center).divideScalar(span)
  const depth = 0.31 + 0.145 * aspect
  const geometry = extrude(cap, rim, depth)
  if (!geometry) return null
  return { geometry, hull: convexHull(rim), profile: cap, depth, ball: false }
}
