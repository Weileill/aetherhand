import type { Point, RawHand } from '../types'

// In a side view the landmark model often puts crossed fingers side by
// side or swaps their tips. Look for convergence from the PIPs to the
// tips, independent of handedness, mirroring and phone rotation.
function pose(hand: RawHand, w: number, h: number) {
  const { image: p, world: v, confidence } = hand
  if (confidence < 0.55 || p.length !== 63 || v.length !== 63) return
  const d = (a: number, b: number) =>
    Math.hypot(v[3 * a] - v[3 * b], v[3 * a + 1] - v[3 * b + 1], v[3 * a + 2] - v[3 * b + 2])
  const pixels = (a: number, b: number) =>
    Math.hypot((p[a * 3] - p[b * 3]) * w, (p[a * 3 + 1] - p[b * 3 + 1]) * h)
  const palm = d(0, 9),
    size = pixels(0, 9)
  if (!(palm > 0.025 && palm < 0.2 && size > 16)) return
  const reach = (j: number) => d(0, j) / palm
  const straight = (j: number) => d(j - 3, j) / (d(j - 3, j - 2) + d(j - 2, j - 1) + d(j - 1, j))
  const gap = pixels(8, 12) / size,
    base = pixels(6, 10) / size
  const near = d(8, 12) / palm
  const tall = Math.min(reach(8), reach(12))
  const tip = { x: 0.5 * (p[24] + p[36]), y: 0.5 * (p[25] + p[37]) }
  const tucked = (reach(16) < 1.26 && reach(20) < 1.21) || (d(4, 16) < palm * 0.58 && reach(20) < 1.32)
  const sealed =
    tall > 1.47 &&
    reach(12) > 1.56 &&
    tucked &&
    straight(8) > 0.81 &&
    straight(12) > 0.81 &&
    d(4, 8) > palm * 0.4 &&
    near < 0.41 &&
    gap < 0.285 &&
    gap < 0.79 * base &&
    base > 0.095 &&
    tip.x > 0 &&
    tip.x < 1 &&
    tip.y > 0 &&
    tip.y < 1
  // Leave a dead band between converging tips and straight, separated
  // fingers. An uncrossed pair needn't open all the way to a V.
  const apart = gap > 0.25 && gap >= 0.92 * base
  const released = apart || gap > 0.42 || near > 0.5 || tall < 1.4 || (reach(16) > 1.42 && reach(20) > 1.33)
  return { tip, sealed, released, close: gap < 0.15 && near < 0.23 }
}

export class DomainGesture {
  private held = false
  private since = -Infinity
  private seen = -Infinity
  private samples = 0
  reset() {
    this.held = false
    this.samples = 0
  }
  // Gaps never count as opening the fingers. A missed frame or a hand
  // leaving the picture while the effect runs must not toggle it again.
  update(hand: RawHand | undefined, t: number, w: number, h: number): { reserved: boolean; toggle?: Point } {
    const sample = hand && pose(hand, w, h)
    // Allow a frame interval as long as 200 ms on slower phones.
    if (t - this.seen > 220 || t <= this.seen) this.samples = 0
    if (!sample) return { reserved: false }
    const wanted = this.held ? sample.released : sample.sealed
    if (!wanted) {
      if (this.held || sample.released || t - this.seen > 80) this.samples = 0
      return { reserved: this.held || this.samples > 0 }
    }
    if (!this.samples) this.since = t
    this.samples++
    this.seen = t
    const elapsed = t - this.since
    // A quick opening or a very tight crossing may span just two images
    // at 5–6 Hz. Require three samples for more ambiguous poses.
    const ready = this.held
      ? elapsed >= 135
      : (elapsed >= 180 && this.samples >= 3) || (elapsed >= 155 && this.samples === 2 && sample.close)
    if (ready && this.samples >= 2) {
      this.held = !this.held
      this.samples = 0
      if (this.held) return { reserved: true, toggle: sample.tip }
    }
    return { reserved: true }
  }
}
