import type { Point, RawHand } from '../types'
import { measure } from './pose'

const GRACE_MS = 120

function alpha(dt: number, cutoff: number) {
  return 1 / (1 + 1 / (2 * Math.PI * dt * cutoff))
}

// One Euro filter. A common cutoff for both axes preserves diagonal lines.
// Speed in palm lengths per second keeps smoothing independent of scale.
class TipFilter {
  private raw: Point = { x: 0, y: 0 }
  private point = this.raw
  private vx = 0
  private vy = 0

  sample(tip: Point, dt: number, size: number) {
    if (dt <= 0) {
      this.vx = this.vy = 0
      this.point = tip
    } else {
      const a = alpha(dt, 3)
      this.vx += a * ((tip.x - this.raw.x) / (dt * size) - this.vx)
      this.vy += a * ((tip.y - this.raw.y) / (dt * size) - this.vy)
      const k = alpha(dt, 2.7 + 4.5 * Math.hypot(this.vx, this.vy))
      this.point = {
        x: this.point.x + k * (tip.x - this.point.x),
        y: this.point.y + k * (tip.y - this.point.y),
      }
    }
    this.raw = tip
    return this.point
  }
}

interface Candidate {
  wrist: Point
  tip: Point
  size: number
  side: RawHand['side']
  confidence: number
  pointing: boolean
  gap: number
}

function candidate(hand: RawHand, width: number, height: number): Candidate | null {
  const { image: p, world, side, confidence } = hand
  if (
    !(confidence >= 0.58 && confidence <= 1) ||
    p.length !== 63 ||
    world.length !== 63 ||
    !p.every(Number.isFinite) ||
    !world.every(Number.isFinite)
  )
    return null

  const wrist = { x: p[0] * width, y: p[1] * height }
  const tip = { x: p[24] * width, y: p[25] * height }
  const size = Math.hypot(wrist.x - p[27] * width, wrist.y - p[28] * height)
  // The wrist may be outside a portrait crop while the tip is still usable.
  if (size < 8 || p[24] < -0.1 || p[24] > 1.1 || p[25] < -0.1 || p[25] > 1.1) return null
  const pose = measure(world)
  return pose && { wrist, tip, size, side, confidence, ...pose }
}

function distance(a: Point, b: Point) {
  return Math.hypot(a.x - b.x, a.y - b.y)
}

interface Track extends Candidate {
  id: number
  time: number
}

// Keep ownership tied to the moving wrist, even if detections are reordered
// or a frame's handedness label flips. Only the primary hand controls input.
export class HandTracker {
  private filter = new TipFilter()
  private primary: Track | null = null
  private secondary?: { wrist: Point; side: RawHand['side']; time: number }
  private velocity = { x: 0, y: 0 }
  private lost = false
  private id = 0

  reset() {
    this.primary = null
    this.secondary = undefined
    this.lost = false
    this.velocity = { x: 0, y: 0 }
  }

  update(hands: RawHand[], time: number, width: number, height: number): Track | null {
    const elapsed = this.primary ? time - this.primary.time : 0
    // Distinguish an actual missing sample from a slow but continuous stream.
    if (elapsed < 0 || elapsed > (this.lost ? GRACE_MS : 250)) this.reset()
    const prior = this.primary
    const dt = prior ? elapsed / 1000 : 0
    const expected = prior && {
      x: prior.wrist.x + this.velocity.x * Math.min(dt, 0.065),
      y: prior.wrist.y + this.velocity.y * Math.min(dt, 0.065),
    }
    let best = Infinity
    let selected: Candidate | undefined
    let spare: Candidate | undefined
    for (const raw of hands) {
      const hand = candidate(raw, width, height)
      if (!hand) continue
      let cost = -hand.confidence - hand.size / Math.min(width, height)
      if (prior && expected) {
        const gap = distance(hand.wrist, expected) / prior.size
        if (gap > 1.25 + dt * 17) continue
        cost = gap + (prior.side === hand.side ? 0 : 0.23) + 0.25 * Math.abs(hand.size / prior.size - 1)
        const other = this.secondary
        if (other && time - other.time <= GRACE_MS && other.side === hand.side) {
          const alternative = distance(hand.wrist, other.wrist) / prior.size
          if (alternative + 0.25 < cost) {
            spare = hand
            continue
          }
        }
      }
      if (cost < best) {
        if (selected) spare = selected
        selected = hand
        best = cost
      } else spare = hand
    }

    if (spare) this.secondary = { wrist: spare.wrist, side: spare.side, time }
    if (!selected) {
      this.lost = true
      if (elapsed > GRACE_MS) this.reset()
      // Never extrapolate the cursor. Invented positions leave stray ink and
      // add velocity to grabbed objects when a hand exits the frame.
      return this.primary
    }
    this.lost = false
    if (prior && dt > 0) {
      this.velocity.x = (selected.wrist.x - prior.wrist.x) / dt
      this.velocity.y = (selected.wrist.y - prior.wrist.y) / dt
    }
    const tip = this.filter.sample(selected.tip, dt, selected.size)
    this.primary = { ...selected, tip, time, id: prior?.id ?? ++this.id }
    return this.primary
  }
}
