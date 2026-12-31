import type { Quaternion } from 'three'
import type { DepthMap } from '../tracking/depth'
import { sensorOf, Turn } from './space'
import type { Detection } from '../tracking/objects'
import type { Point } from '../types'
import type { Rect } from '../render/layout'
import {
  atDepth,
  clamp,
  flight,
  fromScene,
  toScreen,
  toSensor,
  type Position,
  type View,
  type solve,
} from './flight'

export type Aim = ReturnType<typeof solve>
/** `estimate`: no measurement yet, assume a wall. `open`: measured, and there
 * is nothing within reach. The throw must not stick to the sky. */
export type Contact = Aim & { normal: Position; surface: 'object' | 'depth' | 'estimate' | 'open' }
/** `up` opposes gravity in the axes of the picture, if a sensor measures it. */
type Lens = {
  view: View
  crop: Rect
  mirror: boolean
  up?: Position
  objectView?: { captured: Quaternion; displayed: Quaternion }
}
const front = { x: 0, y: 0, z: 1 }
export const REACH = 5

// Keep the aim off the holding fingers. Solve for the nearest open gap
// along a fan of upward rays. This also keeps anchor acquisition off skin.
export function clearSight(
  aim: Point,
  hand: Float32Array | undefined,
  lens: Lens,
  held: Position,
  radius: number,
) {
  const { view, crop, mirror } = lens
  const n = Math.min(view.width, view.height)
  const obstacles = [
    {
      ...fromScene(held, view),
      r: (radius * view.focal) / -held.z + 24,
    },
  ]
  if (hand) {
    const joint = (i: number) => toScreen({ x: hand[3 * i], y: hand[3 * i + 1] }, crop, mirror)
    const a = joint(0),
      b = joint(9),
      c = joint(5),
      d = joint(17)
    const size = Math.max(Math.hypot(a.x - b.x, a.y - b.y), Math.hypot(c.x - d.x, c.y - d.y))
    obstacles.push({ x: (a.x + b.x) * 0.5, y: (a.y + b.y) * 0.5, r: 0.61 * size + 12 })
    for (let i = 0; i < 21; i++) obstacles.push({ ...joint(i), r: (i % 4 === 1 ? 0.23 : 0.14) * size + 14 })
  }
  const blocked = (x: number, y: number) => obstacles.some((o) => (x - o.x) ** 2 + (y - o.y) ** 2 < o.r ** 2)
  if (!blocked(aim.x, aim.y)) return aim
  for (let d = 0.04 * n; d < n * 0.55; d += 0.04 * n) {
    for (const lean of [0, -0.5, 0.5, -0.9, 0.9, -1.4, 1.4]) {
      const x = aim.x + d * Math.sin(lean),
        y = aim.y - d * Math.cos(lean)
      if (x < 0.07 * view.width || x > 0.93 * view.width || y < 0.1 * view.height) continue
      if (!blocked(x, y)) return { x, y }
    }
  }
  return aim
}

// Use a small median footprint. A single foreground pixel (including a
// leftover finger edge) must not stop a throw or tilt a whole splat.
export function sampleDepth(map: DepthMap | undefined, p: Point) {
  let k = 1
  if (map?.warp) {
    const old = map.warp.at(p)
    if (!old) return 0
    p = old
    k = old.k
  }
  if (!map || p.x < 0 || p.x > 1 || p.y < 0 || p.y > 1) return 0
  const { width: w, height: h, distance } = map
  const x = clamp(Math.floor(p.x * w), 1, w - 2),
    y = clamp(Math.floor(p.y * h), 1, h - 2)
  const i = y * w + x
  // Drop the extreme neighbours. The median of five is the centre
  // clamped to the inner pair, without a sort at every step of the arc.
  const a = distance[i - 1],
    b = distance[i + 1],
    c = distance[i - w],
    d = distance[i + w]
  const x0 = Math.max(Math.min(a, b), Math.min(c, d))
  const x1 = Math.min(Math.max(a, b), Math.max(c, d))
  return clamp(distance[i], Math.min(x0, x1), Math.max(x0, x1)) / k || 0
}

// Rooms are built from floors, tables and walls. A slope estimated from a
// single image is noisy, so settle it on the nearest of these when gravity
// is known, and leave anything clearly slanted alone.
export function square(normal: Position, up: Position | undefined): Position {
  if (!up) return normal
  const rise = normal.x * up.x + normal.y * up.y + normal.z * up.z
  const shift = rise > 0.8 ? 0.85 : Math.abs(rise) < 0.4 ? -0.85 * rise : 0
  const keep = rise > 0.8 ? 0.15 : 1
  const x = normal.x * keep + up.x * shift,
    y = normal.y * keep + up.y * shift,
    z = normal.z * keep + up.z * shift
  const length = Math.hypot(x, y, z)
  return { x: x / length, y: y / length, z: z / length }
}

// Inverse-project two tangents of a continuous patch. Discontinuities
// (for instance the edge of a shoulder) do not define a surface slope.
function normalAt(map: DepthMap | undefined, p: Point, d: number, lens: Lens) {
  if (!map || !d) return front
  const slope = (horizontal: boolean) => {
    const r = clamp(6 / (horizontal ? map.width : map.height), 0.018, 0.055)
    const a = sampleDepth(map, horizontal ? { x: p.x - r, y: p.y } : { x: p.x, y: p.y - r })
    const b = sampleDepth(map, horizontal ? { x: p.x + r, y: p.y } : { x: p.x, y: p.y + r })
    if (Math.max(Math.abs(a - d), Math.abs(b - d)) > 0.26 * d || Math.abs(a + b - 2 * d) > 0.1 * d) return 0
    return (b - a) / (2 * r)
  }
  const dx = slope(true),
    dy = slope(false)
  const x = ((dx * lens.view.focal) / lens.crop.w) * (lens.mirror ? -1 : 1)
  const y = (-dy * lens.view.focal) / lens.crop.h
  const z = Math.max(0.07 * d, d + dx * (p.x - 0.5) + dy * (p.y - 0.5))
  const len = Math.hypot(x, y, z)
  return { x: x / len, y: y / len, z: z / len }
}

// Approximate scale priors only when a complete object is visible.
// A truncated bounding box cannot determine camera distance.
const heights: Record<string, number> = {
  person: 1.68,
  chair: 0.87,
  bottle: 0.24,
  cup: 0.11,
  cat: 0.34,
  dog: 0.54,
  car: 1.5,
  backpack: 0.46,
}
function subject(aim: Point, objects: readonly Detection[], lens: Lens) {
  if (!objects.length) return
  // Test the current ray in the photo used by the detector. Rotating the
  // rectangle itself would inflate its height and bias the size estimate.
  const view = lens.objectView
  const sensor = sensorOf(lens.view, lens.crop)
  const ray = toSensor(aim, lens.crop, lens.mirror)
  const p = view ? new Turn(view.displayed, view.captured, sensor).at(ray) : ray
  if (!p) return
  let best = Infinity
  let hit: { point: Point; object: Detection; scale: number } | undefined
  for (const b of objects) {
    if (b.score < 0.45 || b.width <= 0 || b.height <= 0) continue
    const dx = (p.x - b.x) / b.width,
      dy = (p.y - b.y) / b.height
    if (dx < -0.05 || dx > 1.05 || dy < -0.035 || dy > 1.035) continue
    const cost = Math.hypot(dx - 0.5, dy - 0.5) + b.width * b.height * 0.6 - b.score * 0.4
    if (cost >= best) continue
    const point = { x: b.x + clamp(dx, 0.13, 0.87) * b.width, y: b.y + clamp(dy, 0.1, 0.9) * b.height }
    const h = heights[b.label]
    const scale =
      h && b.y > 0.012 && b.y + b.height < 0.988 ? (h * lens.view.focal) / (b.height * lens.crop.h) : 0
    hit = { point, object: b, scale }
    best = cost
  }
  if (hit && view) {
    const point = new Turn(view.captured, view.displayed, sensor).at(hit.point)
    if (!point || point.x < 0 || point.y < 0 || point.x > 1 || point.y > 1) return
    hit.point = point
    hit.scale *= point.k
  }
  return hit
}

export function resolveContact(
  shot: Aim,
  from: Position,
  radius: number,
  lens: Lens,
  map?: DepthMap,
  objects: readonly Detection[] = [],
  straight = false,
): Contact {
  const { view, crop, mirror } = lens
  const box = subject(shot.aim, objects, lens)
  const sensor = box?.point ?? toSensor(shot.aim, crop, mirror)
  const aim = box ? toScreen(sensor, crop, mirror) : shot.aim
  const measured = sampleDepth(map, sensor)
  // Blend scene-relative depth and object scale in inverse-depth space.
  const prior = box?.scale
  // A detection describes what is there, not whether it is within reach.
  const open = (measured || prior || 0) > REACH
  let depth = measured || prior || shot.depth
  // A size prior must never put the splat behind its own depth mask.
  if (!open && prior && measured) depth = Math.min(measured * 1.1, 1 / (0.7 / measured + 0.3 / prior))
  depth = clamp(depth, -from.z + (measured ? 0.1 : 0.29), REACH)
  const ratio = depth / shot.depth
  const ceiling = Math.sqrt((8 * Math.max(0.025, ((aim.y * depth) / view.focal) * 0.32)) / 9.81)
  const duration = clamp(Math.min(shot.duration * Math.sqrt(ratio), ceiling), 0.18, 0.62)
  const target = atDepth(aim, depth, view)
  const slope = box?.object.label === 'person' || open ? front : normalAt(map, sensor, measured, lens)
  const normal = square(slope, lens.up)
  const result: Contact = {
    ...shot,
    aim,
    depth,
    normal,
    duration,
    surface: open ? 'open' : box ? 'object' : measured ? 'depth' : 'estimate',
  }
  if (!map) return result

  // Sweep along the actual gravity arc. Project each step into the input
  // sensor, not the cropped screen. Require a contiguous foreground hit.
  let earlier: Contact | undefined
  for (let i = 4; i <= 29; i++) {
    const t = (duration * i) / 32
    const u = i / 32
    const at = straight
      ? {
          x: from.x + (target.x - from.x) * u,
          y: from.y + (target.y - from.y) * u,
          z: from.z + (target.z - from.z) * u,
        }
      : flight(from, target, t, duration, lens.up)
    const screen = fromScene(at, view)
    const pixel = toSensor(screen, crop, mirror)
    const d = sampleDepth(map, pixel)
    if (d && d > -from.z + 0.08 && d + Math.max(0.16, 0.17 * depth) < depth && -at.z + radius >= d) {
      if (earlier) return earlier
      earlier = {
        ...result,
        aim: screen,
        depth: d,
        duration: Math.max(0.1, t),
        normal: square(normalAt(map, pixel, d, lens), lens.up),
        surface: 'depth',
      }
    } else earlier = undefined
  }
  return result
}
