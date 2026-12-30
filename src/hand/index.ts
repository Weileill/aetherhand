import type { Point, RawHand } from '../types'
import { classify, type Pose } from './pose'

export type { Pose }

export interface Hand {
  id: number
  points: Point[]
  center: Point
  size: number
  pose: Pose
  facing: boolean
  pinch: boolean
  predicted: boolean
}

const GRACE_MS = 120

function alpha(dt: number, cutoff: number) {
  return 1 / (1 + 1 / (2 * Math.PI * dt * cutoff))
}

// One Euro filter. Derivatives are measured in palm lengths per second,
// keeping the response similar on a phone and a desktop display.
class PointFilter {
  private raw = new Float64Array(42)
  private speed = new Float64Array(42)
  private result = new Float64Array(42)

  private sample(i: number, value: number, dt: number, size: number) {
    if (dt === 0) {
      this.speed[i] = 0
      this.result[i] = value
    } else {
      const slope = (value - this.raw[i]) / (dt * size)
      this.speed[i] += alpha(dt, 3) * (slope - this.speed[i])
      this.result[i] += alpha(dt, 4 + 3 * Math.abs(this.speed[i])) * (value - this.result[i])
    }
    this.raw[i] = value
    return this.result[i]
  }

  run(image: Float32Array, width: number, height: number, dt: number, size: number) {
    const points: Point[] = []
    for (let i = 0; i < 21; i++) {
      points.push({
        x: this.sample(i * 2, image[3 * i] * width, dt, size),
        y: this.sample(i * 2 + 1, image[3 * i + 1] * height, dt, size),
      })
    }
    return points
  }
}

export function distance(a: Point, b: Point) {
  return Math.hypot(a.x - b.x, a.y - b.y)
}

function palmCenter(points: Point[]) {
  let x = 0,
    y = 0
  for (const i of [0, 5, 9, 13, 17]) {
    x += points[i].x
    y += points[i].y
  }
  return { x: x / 5, y: y / 5 }
}

// Only one hand owns the spell context. Other candidates can take over
// after a real loss, never just because the model changed detection order.
export class HandTracker {
  private filter = new PointFilter()
  private tracked: Hand | null = null
  private time = -Infinity
  private side?: RawHand['side']
  private secondary?: { x: number; y: number; time: number; side: RawHand['side'] }
  private lost = false
  private vx = 0
  private vy = 0
  private id = 0

  reset() {
    this.tracked = null
    this.secondary = undefined
    this.lost = false
    this.time = -Infinity
    this.vx = this.vy = 0
  }

  update(hands: RawHand[], time: number, width: number, height: number): Hand | null {
    const gapMs = time - this.time
    // A genuinely slow camera can deliver consecutive detections over
    // 120 ms apart. Only extrapolate across missing detections for 120 ms.
    if (gapMs > (this.lost || hands.length === 0 ? GRACE_MS : 250) || gapMs < 0) this.reset()
    const prior = this.tracked
    const dt = prior ? (time - this.time) / 1000 : 0
    // Taper extrapolation to avoid flinging a hand across the scene on loss.
    const dx = this.vx * Math.min(dt, 0.065),
      dy = this.vy * Math.min(dt, 0.065)
    let best = Infinity
    let selected: RawHand | undefined
    let size = 0
    for (const hand of hands) {
      const p = hand.image
      if (
        !(hand.confidence >= 0.58) ||
        p.length !== 63 ||
        hand.world.length !== 63 ||
        !p.every(Number.isFinite) ||
        !hand.world.every(Number.isFinite)
      )
        continue
      const world = hand.world
      if (Math.hypot(world[0] - world[27], world[1] - world[28], world[2] - world[29]) < 1e-5) continue

      const length = Math.hypot((p[0] - p[27]) * width, (p[1] - p[28]) * height)
      const cx = (p[0] + p[27]) / 2,
        cy = (p[1] + p[28]) / 2
      if (length < 8 || cx < 0 || cx > 1 || cy < 0 || cy > 1) continue
      let cost = -hand.confidence - length / Math.min(width, height)
      if (prior) {
        const wrist = prior.points[0]
        const gap = Math.hypot(p[0] * width - wrist.x - dx, p[1] * height - wrist.y - dy) / prior.size
        if (gap > 1.25 + dt * 17) continue
        cost = gap + (this.side === hand.side ? 0 : 0.23) + 0.25 * Math.abs(length / prior.size - 1)
        const other = this.secondary
        if (hands.length === 1 && other && time - other.time <= GRACE_MS && other.side === hand.side) {
          const alternative = Math.hypot(p[0] * width - other.x, p[1] * height - other.y) / prior.size
          if (alternative + 0.25 < cost) continue
        }
      }
      if (cost < best) {
        best = cost
        selected = hand
        size = length
      }
    }

    if (!selected) {
      this.lost = true
      if (!prior || gapMs > GRACE_MS) return null
      const shift = ({ x, y }: Point) => ({ x: x + dx, y: y + dy })
      return { ...prior, center: shift(prior.center), points: prior.points.map(shift), predicted: true }
    }
    this.lost = false
    const spare = hands.find((candidate) => candidate !== selected && candidate.confidence >= 0.58)
    if (spare) {
      this.secondary = { x: spare.image[0] * width, y: spare.image[1] * height, time, side: spare.side }
    }

    const points = this.filter.run(selected.image, width, height, dt, size)
    const center = palmCenter(points)
    size = distance(points[0], points[9])
    if (prior && dt > 0) {
      this.vx = (center.x - prior.center.x) / dt
      this.vy = (center.y - prior.center.y) / dt
    }
    const pose = classify(selected, points, size, prior?.pose ?? 'none')
    this.tracked = { ...pose, id: prior?.id ?? ++this.id, points, center, size, predicted: false }
    this.time = time
    this.side = selected.side
    return this.tracked
  }
}
