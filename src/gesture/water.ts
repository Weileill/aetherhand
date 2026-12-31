import type { RawHand, Point } from '../types'
import { clamp } from '../game/flight'
import { coast } from './predict'

interface Palm extends Point {
  time: number
  palm: number
  pitch: number
  facing: number
  extension: number
  raised: number
  grouped: boolean
}
type Scoop = {
  action: 'fill' | 'carry' | 'splash' | 'cancel'
  point: Point
  palm: number
  predicted?: boolean
}

function measure(hand: RawHand, time: number, width: number, height: number): Palm | undefined {
  const { image: q, world: p } = hand
  const x = (j: number) => q[j * 3] * width,
    y = (j: number) => q[j * 3 + 1] * height
  const palm = Math.max(Math.hypot(x(0) - x(9), y(0) - y(9)), 1.17 * Math.hypot(x(5) - x(17), y(5) - y(17)))
  if (palm < Math.min(width, height) * 0.066 || !q.every(Number.isFinite) || !p.every(Number.isFinite)) return
  const axis = (i: number, k: number) => p[i * 3 + k] - p[k]
  const cross = (i: number, j: number) => axis(5, i) * axis(17, j) - axis(5, j) * axis(17, i)
  const ny = cross(2, 0),
    nz = cross(0, 1)
  const norm = Math.hypot(cross(1, 2), ny, nz) * (hand.side === 'left' ? -1 : 1)
  if (Math.abs(norm) < 1e-6) return
  const length = (j: number) => Math.hypot(axis(j, 0), axis(j, 1), axis(j, 2))
  let extension = 0
  for (const i of [5, 9, 13, 17]) extension += length(i + 3) - length(i)
  const span = length(9)
  if (span < 1e-5) return
  extension /= 4 * span
  const index = (length(8) - length(5)) / span
  const others = (extension * 4 - index) / 3
  const grouped = others > 0.08 && others > index - 0.17
  // Aim from the knuckles. The fingertips can travel half the screen
  // during a wrist snap, even if the water is moving straight ahead.
  const center = (get: (i: number) => number) => 0.18 * get(0) + 0.28 * get(9) + 0.27 * (get(5) + get(13))
  return {
    time,
    x: center(x),
    y: center(y),
    palm,
    pitch: ny / norm,
    facing: nz / norm,
    extension,
    grouped,
    raised: (y(0) - 0.5 * (y(8) + y(12))) / palm,
  }
}

export class WaterGesture {
  private samples: Palm[] = []
  private since = Infinity
  private held = false
  private cooldown = 0
  private scooped = false
  private turnedAt = Infinity
  private center?: Point
  reset() {
    this.samples = []
    this.since = Infinity
    this.held = false
    this.cooldown = 0
    this.scooped = false
    this.turnedAt = Infinity
    this.center = undefined
  }
  /** Ignore the hand for a moment, after it used another control. */
  wait(until: number) {
    this.reset()
    this.cooldown = until
  }
  update(
    hand: RawHand | undefined,
    time: number,
    width: number,
    height: number,
    pointing: boolean,
  ): Scoop | undefined {
    const h = hand && (!pointing || this.held) ? measure(hand, time, width, height) : undefined
    const last = this.samples.at(-1)
    if (
      last &&
      (time - last.time > 210 || (h && Math.hypot(h.x - last.x, h.y - last.y) > last.palm * 1.65))
    ) {
      const held = this.held
      this.reset()
      if (held) return { action: 'cancel', point: last, palm: last.palm }
    }
    if (!hand && this.held && last && this.center) {
      const motion = coast(this.samples, (s) => s, this.center, last.palm, time)
      if (!motion) return
      // The hand must have begun tipping forward before it disappeared.
      // Translation alone could be an ordinary scoop or a return stroke.
      const cast =
        motion.missing >= 55 &&
        time - this.since >= 175 &&
        last.pitch > -0.22 &&
        this.samples.some((s) => {
          const age = last.time - s.time
          if (age < 60 || age > 185 || s.raised < 1.15) return false
          const fold = s.raised - last.raised
          const travel = Math.hypot(s.x - last.x, s.y - last.y) / s.palm
          const tip = last.pitch - s.pitch,
            opening = last.extension - s.extension
          const snap = tip > 0.32 && opening > 0.11
          const sweep = travel > 0.34 && opening > 0.31 && motion.speed > 2
          if (last.pitch > -0.08 && fold > 0.3 && (fold * 1000) / age > 2.35 && (snap || sweep)) return true
          if (motion.missing < 85 || fold < 0.25 || (fold * 1000) / age < 1.9) return false
          // An interrupted snap has less rotation. Require a sustained curl
          // together with either a forward tilt or a fast lateral sweep.
          const previous = this.samples.at(-2)!
          const dt = (last.time - previous.time) / 1000
          if (previous.raised - last.raised < 1.35 * dt) return false
          return (
            (tip > 0.29 && opening > 0.13 && last.pitch > previous.pitch + 2.1 * dt) ||
            (travel > 0.29 && motion.speed > 2.45 && opening > 0.14 && last.pitch > 0.12)
          )
        })
      if (cast) this.wait(time + 380)
      return { action: cast ? 'splash' : 'carry', point: motion.point, palm: last.palm, predicted: true }
    }
    if (!h || time < this.cooldown) return
    while (this.samples.length && time - this.samples[0].time > 246) this.samples.shift()
    const a = this.center ? clamp(1 - Math.exp(-(time - (last?.time ?? time)) / 42), 0.28, 1) : 1
    this.center = {
      x: h.x * a + (this.center?.x ?? 0) * (1 - a),
      y: h.y * a + (this.center?.y ?? 0) * (1 - a),
    }
    const point = this.center
    const palm = h.palm
    // The hand can enter either palm up or already cupped in a backswing.
    const cupped = h.pitch < 0.44 && h.extension > -0.04 && h.extension < 0.66 && h.raised > 0.72
    const turned = h.facing < -0.42 && h.pitch < -0.18 && h.extension > 0
    if (!this.held) {
      // A pinch selecting the menu item should not collect water.
      const margin = 0.25 * palm
      const ready =
        h.grouped && h.x > -margin && h.y > -margin && h.x < width + margin && h.y < height + margin
      this.since = ready && (cupped || turned) ? Math.min(this.since, time) : Infinity
      this.scooped = turned && ready
      this.samples.push(h)
      if (time - this.since < 72) return
      this.held = true
      return { action: 'fill', point, palm }
    }
    if (turned) this.scooped = true
    // To release require an actual forward break at the wrist, not just
    // the lift or turn of the scoop. All differences are hand-relative.
    const flick = this.samples.some((s) => {
      const dt = time - s.time
      if (dt < 50 || s.raised < 1.1) return false
      const folded = s.raised - h.raised
      const push = 1 - palm / s.palm
      const snap = h.pitch - s.pitch > 0.43 && folded > 0.38 && s.facing > -0.4 && h.pitch > 0.22
      const cast =
        push > 0.18 && (folded > 0.34 || h.extension - s.extension > 0.31) && h.pitch > s.pitch + 0.14
      return (snap || cast) && ((folded + push * 2) * 1000) / dt > 2.6
    })
    this.samples.push(h)
    if (flick && time - this.since >= 175) {
      this.reset()
      this.cooldown = time + 380
      return { action: 'splash', point, palm }
    }
    // A slow return down for another dip pours nothing.
    this.turnedAt = this.scooped && h.facing > 0.25 ? Math.min(time, this.turnedAt) : Infinity
    if (time - this.turnedAt > 185 && h.pitch > 0.14) {
      this.reset()
      return { action: 'cancel', point, palm }
    }
    return { action: 'carry', point, palm }
  }
}
