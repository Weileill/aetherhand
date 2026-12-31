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
      const speed = Math.hypot(this.vx, this.vy)
      const k = alpha(dt, 1.65 + 4.8 * speed)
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
  grip: Point
  size: number
  side: RawHand['side']
  confidence: number
  pointing: boolean
  opposed: boolean
  gap: number
  span: number
  thumbOffset: number
  upright: boolean
}

function candidate(hand: RawHand, width: number, height: number): Candidate | null {
  const { image: p, world, side, confidence } = hand
  if (
    !(confidence >= 0.5 && confidence <= 1) ||
    p.length !== 63 ||
    world.length !== 63 ||
    !p.every(Number.isFinite) ||
    !world.every(Number.isFinite)
  )
    return null

  const wrist = { x: p[0] * width, y: p[1] * height }
  const tip = { x: p[24] * width, y: p[25] * height }
  const thumb = { x: p[12] * width, y: p[13] * height }
  const grip = { x: (thumb.x + tip.x) * 0.5, y: (thumb.y + tip.y) * 0.5 }
  const size = Math.hypot(wrist.x - p[27] * width, wrist.y - p[28] * height)
  // A cover crop can hide the wrist at rest and then the fingertip at
  // release. Keep tracking while the gripping hand intersects the viewport.
  if (
    size < 8 ||
    Math.max(p[0], p[12], p[15], p[24]) < -0.1 ||
    Math.min(p[0], p[12], p[15], p[24]) > 1.1 ||
    Math.max(p[1], p[13], p[16], p[25]) < -0.1 ||
    Math.min(p[1], p[13], p[16], p[25]) > 1.1
  )
    return null
  const pose = measure(world)
  const span = distance(tip, thumb) / size
  const thumbOffset = (thumb.y - tip.y) / size
  const upright = p[16] * height - tip.y > 0.35 * size
  return pose && { wrist, tip, grip, size, side, confidence, span, thumbOffset, upright, ...pose }
}

function distance(a: Point, b: Point) {
  return Math.hypot(a.x - b.x, a.y - b.y)
}

export const opened = ({ gap, span }: Pick<Candidate, 'gap' | 'span'>) => gap >= 0.66 && span >= 0.52

export interface Track extends Candidate {
  id: number
  time: number
}

// Keep ownership tied to the moving wrist, even if detections are reordered
// or a frame's handedness label flips. Only the primary hand controls input.
export class HandTracker {
  private filter = new TipFilter()
  private midpoint = new TipFilter()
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

  update(
    hands: RawHand[],
    time: number,
    width: number,
    height: number,
    graceMs = GRACE_MS,
    holding = false,
  ): Track | null {
    const elapsed = this.primary ? time - this.primary.time : 0
    // Distinguish an actual missing sample from a slow but continuous stream.
    if (elapsed < 0 || elapsed > (this.lost ? graceMs : holding ? 420 : 250)) this.reset()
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
      // MediaPipe's category score quantifies handedness. A side-on hand
      // may swap labels even when its wrist and fingertips remain stable.
      if (hand.confidence < 0.58 && (!prior || distance(hand.wrist, prior.wrist) > prior.size * 0.48))
        continue
      let cost = -hand.confidence - hand.size / Math.min(width, height)
      if (prior && expected) {
        // A render hitch can interrupt delivery without a missing detection.
        // A stable grip can continue. An explicit release must match the wrist
        // more closely, since opening the thumb moves the pinch midpoint.
        if (elapsed > 250) {
          if (hand.side !== prior.side || hand.confidence < 0.7 || Math.abs(hand.size / prior.size - 1) > 0.2)
            continue
          const wrist = distance(hand.wrist, prior.wrist) / prior.size
          const steady = hand.gap <= 0.56 && wrist < 0.4 && distance(hand.grip, prior.grip) < prior.size * 0.45
          if (!steady && !(wrist < 0.22 && opened(hand))) continue
        }
        const gap = distance(hand.wrist, expected) / prior.size
        if (gap > 1.25 + dt * 17) continue
        cost = gap + (prior.side === hand.side ? 0 : 0.23) + 0.25 * Math.abs(hand.size / prior.size - 1)
        const other = this.secondary
        if (other && time - other.time <= graceMs && other.side === hand.side) {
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
      if (elapsed > graceMs) this.reset()
      // Keep the real cursor stationary. Only the throw gestures may
      // extrapolate a held object, and never feed that estimate back here.
      return this.primary
    }
    this.lost = false
    if (prior && dt > 0) {
      this.velocity.x = (selected.wrist.x - prior.wrist.x) / dt
      this.velocity.y = (selected.wrist.y - prior.wrist.y) / dt
    }
    const tip = this.filter.sample(selected.tip, dt, selected.size)
    const grip = this.midpoint.sample(selected.grip, dt, selected.size)
    this.primary = { ...selected, tip, grip, time, id: prior?.id ?? ++this.id }
    return this.primary
  }
}
