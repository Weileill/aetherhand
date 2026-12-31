import type { Point, RawHand } from '../types'
import { clamp } from '../game/flight'

export interface ShotLine {
  origin: Point
  target: Point
  palm: number
}

function read(hand: RawHand, time: number, w: number, h: number) {
  const { world: v, image: p } = hand
  if (hand.confidence < 0.55 || v.length !== 63 || p.length !== 63) return
  const d = (a: number, b: number) =>
    Math.hypot(v[3 * a] - v[3 * b], v[3 * a + 1] - v[3 * b + 1], v[3 * a + 2] - v[3 * b + 2])
  const palm = d(0, 9)
  if (!(palm > 0.025 && palm < 0.2)) return
  const reach = (i: number) => d(0, i) / palm
  const bend = (i: number) => d(i, i - 3) / (d(i, i - 1) + d(i - 1, i - 2) + d(i - 2, i - 3))
  const pt = (i: number) => ({ x: p[i * 3] * w, y: p[i * 3 + 1] * h })
  const wrist = pt(0),
    knuckle = pt(9)
  const scale = Math.hypot(wrist.x - knuckle.x, wrist.y - knuckle.y)
  if (!(scale >= 12)) return
  const index = reach(8),
    middle = reach(12),
    ring = reach(16),
    little = reach(20)
  const thumb = reach(4),
    contact = d(4, 12) / palm,
    pinch = d(4, 8) / palm
  const web =
    index > 1.21 &&
    little > 1.17 &&
    middle < 1.12 &&
    ring < 1.12 &&
    bend(8) > 0.71 &&
    bend(20) > 0.74 &&
    bend(12) < 0.77 &&
    bend(16) < 0.8 &&
    thumb > 1.06 &&
    pinch > 0.6
  // A side-on thumb can appear separated from the middle finger in
  // world coordinates. Its excursion along the palm is still observable.
  const ready =
    index > 1.32 &&
    middle > 0.97 &&
    middle < 1.39 &&
    ring < 1.14 &&
    little < 1.18 &&
    thumb < 1.3 &&
    contact < 0.55 &&
    pinch > 0.3 &&
    bend(8) > 0.84 &&
    bend(12) > 0.56
  return {
    time,
    web,
    ready,
    index,
    middle,
    ring,
    little,
    thumb,
    contact,
    pinch,
    curl: bend(12),
    wrist,
    scale,
    pt,
  }
}
type Pose = NonNullable<ReturnType<typeof read>>

/** A web is a pose with hysteresis. A snap is a transition, never a pose. */
export class CastGesture {
  private posts: Pose[] = []
  private webSince = Infinity
  private lastWeb = -Infinity
  private fired = false
  private blocked = -Infinity
  reset(until = -Infinity) {
    this.posts.length = 0
    this.webSince = Infinity
    this.lastWeb = -Infinity
    this.blocked = until
    this.fired = false
  }
  update(
    hand: RawHand | undefined,
    time: number,
    w: number,
    h: number,
  ): {
    web?: ShotLine
    fire?: boolean
    snap?: Point
    pending?: boolean
  } {
    if (time < this.blocked) return { pending: true }
    const a = hand && read(hand, time, w, h)
    if (time - this.lastWeb > 150) {
      this.fired = false
      this.webSince = Infinity
    }
    while (this.posts.length && time - this.posts[0].time > 215) this.posts.shift()
    if (!a) return {}
    if (a.web) {
      this.posts.length = 0
      this.webSince = Math.min(time, this.webSince)
      this.lastWeb = time
      const fire = !this.fired && time - this.webSince >= 66
      this.fired ||= fire
      const base = a.pt(9),
        tip = a.pt(8),
        mid = a.pt(6)
      const origin = { x: base.x * 0.66 + a.wrist.x * 0.34, y: base.y * 0.66 + a.wrist.y * 0.34 }
      const dx = tip.x - mid.x,
        dy = tip.y - mid.y
      const k = clamp((0.35 * Math.min(w, h)) / Math.max(Math.hypot(dx, dy), 1), 0.5, 3)
      const target = { x: clamp(tip.x + dx * k, 12, w - 12), y: clamp(tip.y + dy * k, 12, h - 12) }
      return { web: { origin, target, palm: a.scale }, fire, pending: true }
    }
    if (this.fired && time - this.lastWeb < 100) return { pending: true }
    const first = this.posts[0]
    if (
      first &&
      (Math.hypot(a.wrist.x - first.wrist.x, a.wrist.y - first.wrist.y) > a.scale * 1.15 ||
        Math.abs(a.scale / first.scale - 1) > 0.65)
    )
      this.posts.length = 0
    if (this.posts.length >= 2 && time - first.time >= 60) {
      for (let i = 1; i < this.posts.length; i++) {
        const b = this.posts[i],
          dt = time - b.time
        if (dt > 150 || dt < 12 || b.time - first.time < 28) continue
        if (Math.hypot(a.wrist.x - b.wrist.x, a.wrist.y - b.wrist.y) > b.scale * 0.24) continue
        const fold = b.middle - a.middle,
          stretch = a.thumb - b.thumb,
          open = a.contact - b.contact
        const roll = b.curl - a.curl
        const face = fold > 0.24 && open > 0.25 && roll > 0.16 && a.middle < 0.96
        const side =
          stretch > 0.126 &&
          fold > 0.1 &&
          (b.pinch - a.pinch > 0.09 || open > 0.08) &&
          a.middle < 1.1 &&
          a.thumb > 1.24 &&
          roll > 0.025
        const edge =
          b.contact < 0.34 &&
          stretch > 0.25 &&
          a.thumb > 1.44 &&
          a.pinch < 0.5 &&
          (a.curl < 0.75 || (b.contact < 0.2 && a.pinch < 0.18))
        // With a low frame rate the thumb can already cover the index
        // before the middle finger finishes curling in a side view.
        const rolling =
          b.contact > 0.32 &&
          stretch > 0.16 &&
          fold > 0.03 &&
          roll > 0.015 &&
          b.pinch - a.pinch > 0.25 &&
          a.pinch < 0.15 &&
          a.middle < 1.15 &&
          a.index > 1.35
        if (a.index > 1.17 && (face || side || edge || rolling)) {
          this.reset(time + 430)
          return { snap: a.pt(4), pending: true }
        }
      }
    }
    if (a.ready) this.posts.push(a)
    const cocked =
      a.curl > 0.74 &&
      a.index > 1.36 &&
      a.ring < 1.27 &&
      a.little < 1.14 &&
      a.middle > 1 &&
      ((a.contact < 0.35 && a.contact < a.pinch) ||
        (a.pinch > 0.42 && a.contact < 0.64 && a.middle > 1.29 && a.ring > 1.08))
    // A moving wrist during a grab can pass through the preparation pose.
    // Only reserve input while it stays within the snap's small travel range.
    const moving = this.posts.some(
      (b) =>
        time - b.time <= 150 && Math.hypot(a.wrist.x - b.wrist.x, a.wrist.y - b.wrist.y) > b.scale * 0.24,
    )
    return { pending: !moving && (cocked || this.posts.some((b) => b.curl > 0.74 && time - b.time < 118)) }
  }
}
