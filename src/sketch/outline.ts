import { ShapeUtils, Vector2 } from 'three'
import type { Point } from '../types'

export function bounds(points: readonly Point[]) {
  let left = Infinity,
    right = -Infinity,
    bottom = Infinity,
    top = -Infinity
  for (const { x, y } of points) {
    left = Math.min(left, x)
    right = Math.max(right, x)
    bottom = Math.min(bottom, y)
    top = Math.max(top, y)
  }
  const span = Math.max(right - left, top - bottom)
  return {
    center: new Vector2((left + right) / 2, (top + bottom) / 2),
    span,
    aspect: Math.min(right - left, top - bottom) / span,
  }
}

function distanceToSegment(p: Vector2, a: Vector2, b: Vector2) {
  const dx = b.x - a.x,
    dy = b.y - a.y
  const t = ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1)
  if (t <= 0) return p.distanceToSquared(a)
  if (t >= 1) return p.distanceToSquared(b)
  return (p.x - a.x - t * dx) ** 2 + (p.y - a.y - t * dy) ** 2
}

// Bounded Ramer–Douglas–Peucker. Work in units of the drawing's longer side.
function simplify(path: Vector2[]) {
  const keep = new Set([0])
  const stack = [[0, path.length - 1]]
  while (stack.length) {
    const [a, b] = stack.pop()!
    let peak = 0.009 ** 2,
      split = -1
    for (let i = a + 1; i < b; i++) {
      const d = distanceToSegment(path[i], path[a], path[b])
      if (d > peak) {
        peak = d
        split = i
      }
    }
    if (split >= 0) {
      keep.add(split)
      if (keep.size > 96) return []
      stack.push([a, split], [split, b])
    }
  }
  return path.filter((_, i) => keep.has(i))
}

function intersection(a: Vector2, b: Vector2, c: Vector2, d: Vector2) {
  const dx = b.x - a.x,
    dy = b.y - a.y
  const ex = d.x - c.x,
    ey = d.y - c.y
  const det = dx * ey - dy * ex
  if (Math.abs(det) < 1e-10) return
  const u = ((c.x - a.x) * ey - (c.y - a.y) * ex) / det
  const v = ((c.x - a.x) * dy - (c.y - a.y) * dx) / det
  if (u < -1e-7 || u > 1.0000001 || v < -1e-7 || v > 1.0000001) return
  return new Vector2(a.x + u * dx, a.y + u * dy)
}

export function crossings(path: Vector2[], split?: Vector2[][]) {
  let count = 0
  for (let i = 0; i < path.length; i++) {
    for (let j = i + 2; j < path.length; j++) {
      if (!i && j === path.length - 1) continue
      const hit = intersection(path[i], path[i + 1], path[j], path[(j + 1) % path.length])
      if (!hit) continue
      count++
      if (!split || count > 32) return count
      split[i].push(hit)
      split[j].push(hit)
    }
  }
  return count
}

// A one-stroke pentagram needs the outside of the planar graph, including
// the centre. A convex hull would turn it into a pentagon.
function exterior(path: Vector2[]) {
  const split = path.map((p, i) => [p, path[(i + 1) % path.length]])
  const count = crossings(path, split)
  if (!count) return ShapeUtils.isClockWise(path) ? path.reverse() : path
  if (count > 32) return []

  interface Vertex {
    p: Vector2
    links: Vertex[]
  }
  const graph: Vertex[] = []
  function vertex(p: Vector2) {
    const found = graph.find((node) => node.p.distanceToSquared(p) < 1e-8)
    if (found) return found
    const node: Vertex = { p, links: [] }
    graph.push(node)
    return node
  }
  for (const line of split) {
    const origin = line[0]
    line.sort((a, b) => a.distanceToSquared(origin) - b.distanceToSquared(origin))
    let a = vertex(origin)
    for (let i = 1; i < line.length; i++) {
      const b = vertex(line[i])
      if (a !== b && !a.links.includes(b)) {
        a.links.push(b)
        b.links.push(a)
      }
      a = b
    }
  }
  for (const node of graph) {
    const angle = ({ p }: Vertex) => Math.atan2(p.y - node.p.y, p.x - node.p.x)
    node.links.sort((a, b) => angle(a) - angle(b))
  }
  const start = graph.reduce((a, b) => (a.p.x <= b.p.x ? a : b))
  const walk: Vertex[] = [start]
  const loops: Vector2[][] = []
  let a = start,
    b = start.links[0]
  // At a crossing take the next edge counterclockwise from the reverse
  // direction. A repeated vertex closes a lobe or removes a dangling tail.
  do {
    const index = walk.indexOf(b)
    if (index < 0) walk.push(b)
    else {
      const loop = walk.slice(index).map((node) => node.p)
      if (loop.length >= 3) loops.push(loop)
      walk.length = index + 1
    }
    const next = b.links[(b.links.indexOf(a) + 1) % b.links.length]
    a = b
    b = next
  } while (a !== start || b !== start.links[0])

  loops.sort((a, b) => ShapeUtils.area(b) - ShapeUtils.area(a))
  if (loops[1] && ShapeUtils.area(loops[1]) > 0.2 * ShapeUtils.area(loops[0])) return []
  return loops[0] ?? []
}

export function outline(points: readonly Point[], finish = false) {
  if (points.length < (finish ? 3 : 4) || points.some((p) => !Number.isFinite(p.x) || !Number.isFinite(p.y)))
    return []
  const { center, span } = bounds(points)
  if (!Number.isFinite(span) || span < 18) return []
  let path: Vector2[] = []
  for (const p of points) {
    const v = new Vector2((p.x - center.x) / span, (center.y - p.y) / span)
    if (!path.length || v.distanceToSquared(path.at(-1)!) > 0.006 ** 2) path.push(v)
  }
  if (path.length < (finish ? 3 : 4)) return []
  // Find the seam by distance travelled, not sample count. This also
  // handles retracing past the start and the tail from letting go.
  const lengthAt = [0]
  for (let i = 1; i < path.length; i++) lengthAt.push(lengthAt[i - 1] + path[i].distanceTo(path[i - 1]))
  const total = lengthAt.at(-1)!
  let lo = 0,
    hi = path.length - 1,
    score = path[0].distanceTo(path[hi])
  for (let i = 0; i < Math.min(96, path.length - 3) && lengthAt[i] < 0.34; i++) {
    for (let j = path.length - 1; j > i + 2 && j > path.length - 98 && total - lengthAt[j] < 0.48; j--) {
      const gap = path[i].distanceTo(path[j])
      const cost = gap + 0.22 * (lengthAt[i] + total - lengthAt[j])
      if (cost < score && gap < 0.17) {
        lo = i
        hi = j
        score = cost
      }
    }
  }
  path = path.slice(lo, hi + 1)
  const gap = path[0].distanceTo(path.at(-1)!)
  if (!finish && gap > Math.min(0.46, (lengthAt[hi] - lengthAt[lo]) * 0.2)) return []
  if (gap < 0.02) path.pop()
  if (path.length < 3) return []
  if (path.length > 8)
    path = path.filter((p, i, list) => {
      const a = list[(i + list.length - 1) % list.length],
        b = list[(i + 1) % list.length]
      return a.distanceTo(b) > 0.035 || Math.min(p.distanceTo(a), p.distanceTo(b)) < 0.11
    })
  if (path.length < 3) return []
  if (path.length > 12) {
    for (let pass = 0; pass < 2; pass++) {
      path = path.map((p, i) => {
        const a = path[(i + path.length - 1) % path.length],
          b = path[(i + 1) % path.length]
        if (Math.max(p.distanceToSquared(a), p.distanceToSquared(b)) > 0.1 ** 2) return p
        return p.clone().multiplyScalar(0.5).addScaledVector(a, 0.25).addScaledVector(b, 0.25)
      })
    }
  }
  path.push(path[0])
  const polygon = exterior(simplify(path))
  if (polygon.length < 3 || ShapeUtils.area(polygon) < 0.042) return []
  const length = polygon.reduce((sum, v, i) => sum + v.distanceTo(polygon[(i + 1) % polygon.length]), 0)
  return length <= 8 ? polygon : []
}

export function nearlyRound(polygon: Vector2[]) {
  if (polygon.length < 10) return false
  const { center, aspect } = bounds(polygon)
  if (aspect < 0.84) return false
  let length = 0,
    near = Infinity,
    far = 0
  for (let i = 0; i < polygon.length; i++) {
    const a = polygon[i],
      b = polygon[(i + 1) % polygon.length]
    near = Math.min(near, distanceToSegment(center, a, b))
    far = Math.max(far, center.distanceToSquared(a))
    length += a.distanceTo(b)
  }
  return near > 0.64 * far && (4 * Math.PI * ShapeUtils.area(polygon)) / length ** 2 > 0.89
}

// Smooth local corners without pulling long, straight sides into a spline.
export function roundCorners(polygon: Vector2[]) {
  let path = polygon
  for (const width of [0.065, 0.033, 0.016]) {
    const rounded: Vector2[] = []
    for (let i = 0; i < path.length; i++) {
      const a = path[i],
        b = path[(i + 1) % path.length]
      const t = Math.min(0.25, width / a.distanceTo(b))
      rounded.push(a.clone().lerp(b, t), b.clone().lerp(a, t))
    }
    path = rounded
  }
  // Remove redundant points along straight spans before triangulation.
  for (let i = path.length - 1; i >= 0; i--) {
    const a = path[(i + path.length - 1) % path.length],
      b = path[(i + 1) % path.length]
    if (distanceToSegment(path[i], a, b) < 0.00065 ** 2) path.splice(i, 1)
  }
  return path
}
